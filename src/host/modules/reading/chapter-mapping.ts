import { chapterText, type Chapter } from './formats.ts'
const MIN_CONTENT_ANCHOR = 4
function squash(value: string): string { return value.replace(/\s+/g, '') }

interface Entry {
  chapter: Chapter
  title: string
  content: string
}

export function normalizedTitle(chapter: Chapter): string {
  return chapter.title.trim().replace(/\s+/g, ' ')
}

/** 跳过章没有自己的目录项，引用应落到吸收其正文的后续可见章。 */
function redirectSkip(entries: readonly Entry[], entry: Entry, content: string): Entry | undefined {
  const index = entries.indexOf(entry)
  const target = entries.slice(index + 1).find(candidate => !candidate.chapter.skip)
  if (!target) return undefined
  return !content || target.content.includes(content) ? target : undefined
}

/**
 * 解析版本升级重解析后按标题与内容锚点把旧章节 id 映射到新章节：
 * 唯一标题优先；重名时用整章内容消歧并按新旧顺序配对；没有标题候选时用旧章节内容（精确或唯一包含）定位。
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
  const paired = new Set<string>()
  for (const old of oldChapters) {
    const title = normalizedTitle(old)
    const content = squash(chapterText(old))
    let matches = title ? entries.filter(entry => entry.title === title) : []
    let candidate: Entry | undefined
    if (matches.length > 1 && content) {
      const exact = matches.filter(entry => entry.content === content)
      if (exact.length === 1) matches = exact
      else if (exact.length > 1) {
        candidate = exact.find(entry => !paired.has(entry.chapter.id))
        if (!candidate) continue
        matches = [candidate]
      }
    }
    if (matches.length === 1) {
      const hit = matches[0]
      const target = hit.chapter.skip ? redirectSkip(entries, hit, content) : hit
      if (target) {
        mapping.set(old.id, target.chapter.id)
        if (candidate) paired.add(candidate.chapter.id)
        continue
      }
      if (hit.chapter.skip) continue
    }
    if (matches.length > 1 || content.length < MIN_CONTENT_ANCHOR) continue
    const exact = entries.filter(entry => entry.content && entry.content === content)
    if (exact.length > 0) {
      const preferred = exact.find(entry => !paired.has(entry.chapter.id))
      if (!preferred) continue
      const target = preferred.chapter.skip ? redirectSkip(entries, preferred, content) : preferred
      if (target) {
        mapping.set(old.id, target.chapter.id)
        paired.add(preferred.chapter.id)
        continue
      }
      if (preferred.chapter.skip) continue
    }
    const contained = visible.filter(entry => entry.content && entry.content.includes(content))
    if (contained.length === 1) mapping.set(old.id, contained[0].chapter.id)
  }
  return mapping
}
