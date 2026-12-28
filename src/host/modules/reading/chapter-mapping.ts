import { chapterText, type Chapter } from './formats.ts'
const MIN_CONTENT_ANCHOR = 4
function squash(value: string): string { return value.replace(/\s+/g, '') }

export function normalizedTitle(chapter: Chapter): string {
  return chapter.title.trim().replace(/\s+/g, ' ')
}

/**
 * 解析版本升级重解析后按标题与内容锚点把旧章节 id 映射到新章节：
 * 唯一标题优先；重名时用整章内容消歧；没有标题候选时用旧章节内容（精确或唯一包含）定位。
 * 无法唯一确定时不在映射中给出结果。
 */
export function buildChapterMapping(oldChapters: readonly Chapter[], newChapters: readonly Chapter[]): Map<string, string> {
  const entries = newChapters.map(chapter => ({
    chapter,
    title: normalizedTitle(chapter),
    content: squash(chapterText(chapter)),
  }))
  const visible = entries.filter(entry => !entry.chapter.skip)
  const mapping = new Map<string, string>()
  const used = new Set<string>()
  for (const old of oldChapters) {
    const title = normalizedTitle(old)
    const content = squash(chapterText(old))
    let matches = title ? entries.filter(entry => entry.title === title) : []
    if (matches.length > 1 && content) {
      const exact = matches.filter(entry => entry.content === content)
      const same = exact.find(entry => entry.chapter.id === old.id)
      if (same) matches = [same]
      else if (exact.length === 1) matches = exact
    }
    if (matches.length === 1) {
      const target = matches[0].chapter.skip ? visible.find(entry => entry.content.includes(content) && !used.has(entry.chapter.id)) : matches[0]
      if (target) {
        mapping.set(old.id, target.chapter.id)
        used.add(target.chapter.id)
        continue
      }
    }
    if (matches.length > 1 || content.length < MIN_CONTENT_ANCHOR) continue
    const exact = entries.filter(entry => entry.content && entry.content === content)
    const preferred = exact.find(entry => entry.chapter.id === old.id) ?? exact.find(entry => !entry.chapter.skip) ?? exact[0]
    if (preferred) {
      mapping.set(old.id, preferred.chapter.id)
      used.add(preferred.chapter.id)
      continue
    }
    const contained = visible.filter(entry => entry.content && entry.content.includes(content))
    if (contained.length === 1) mapping.set(old.id, contained[0].chapter.id)
  }
  return mapping
}
