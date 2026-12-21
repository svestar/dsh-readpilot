import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { formatOf } from '../../../shared/book-format.ts'
import { NOTES_MARKER } from '../../lib/notes-paths.ts'
import { BOOK_META_FILE } from '../notes/files/paths.ts'

/**
 * `notes/` 目录的归属：
 * `plugin` 带标记且顶层没有受支持的书籍文件（插件只在带 `.book.json` 的子目录写笔记）；
 * `user` 带标记但顶层直接存放书籍文件（旧版误写标记的用户目录，必须继续参与扫描）；
 * `plain` 没有标记（普通目录，按常规规则扫描）。
 */
export type NotesDirState = 'plugin' | 'user' | 'plain'

async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false)
}

export async function notesDirState(dir: string): Promise<NotesDirState> {
  if (!await exists(join(dir, NOTES_MARKER))) return 'plain'
  let entries
  try {
    entries = await readdir(dir)
  } catch {
    // 读不到目录内容时按插件自有处理：保持旧行为整目录排除，不冒险把笔记当书。
    return 'plugin'
  }
  return entries.some(name => formatOf(name) !== undefined) ? 'user' : 'plugin'
}

/** 插件为每本书建的笔记子目录（带 `.book.json`）；误写标记的用户目录里这些子目录仍需跳过。 */
export function isOwnedNotesDir(dir: string): Promise<boolean> {
  return exists(join(dir, BOOK_META_FILE))
}
