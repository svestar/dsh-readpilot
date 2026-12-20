import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { LibraryMeta, RatingMap, ReadStatus, StatusMap, TagMap } from '../../../shared/contracts/library.ts'
import { parseJsonStrict } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

const MAX_TAGS = 20
const MAX_TAG_LENGTH = 24

/** 输入校验失败；服务层据此映射为 invalid-*，存储 I/O 错误不受影响。 */
export class MetaValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MetaValidationError'
  }
}

export interface LibraryMetaStore {
  list(): Promise<LibraryMeta>
  setTags(bookId: string, tags: unknown): Promise<string[]>
  setStatus(bookId: string, status: unknown): Promise<ReadStatus | null>
  setRating(bookId: string, rating: unknown): Promise<number | null>
}

export interface LibraryMetaStoreOptions {
  readText?(path: string): Promise<string>
}

function normalizeBookId(bookId: unknown): string {
  if (typeof bookId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(bookId)) {
    throw new MetaValidationError('bookId must match [A-Za-z0-9_-]{1,64}')
  }
  return bookId
}

function normalizeTag(value: unknown): string {
  if (typeof value !== 'string') throw new MetaValidationError('标签必须是字符串')
  const tag = value.replace(/\s+/g, ' ').trim()
  if (!tag) throw new MetaValidationError('标签不能为空')
  if (tag.length > MAX_TAG_LENGTH) throw new MetaValidationError(`标签不能超过 ${MAX_TAG_LENGTH} 个字符`)
  return tag
}

export function normalizeTags(values: unknown): string[] {
  if (!Array.isArray(values)) throw new MetaValidationError('标签必须是数组')
  const tags: string[] = []
  for (const value of values) {
    const tag = normalizeTag(value)
    if (!tags.includes(tag)) tags.push(tag)
  }
  if (tags.length > MAX_TAGS) throw new MetaValidationError(`每本书最多 ${MAX_TAGS} 个标签`)
  return tags
}

/** Only `null` clears the status; anything else must be one of the three states. */
export function normalizeReadStatus(value: unknown): ReadStatus | null {
  if (value === null) return null
  if (value === 'want' || value === 'reading' || value === 'done') return value
  throw new MetaValidationError('阅读状态必须是 want、reading、done 或 null')
}

/** Only `null` clears the rating; otherwise it must be an integer from 1 to 5. */
export function normalizeRating(value: unknown): number | null {
  if (value === null) return null
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5) return value
  throw new MetaValidationError('评分必须是 1–5 的整数或 null')
}

function readTags(value: unknown): TagMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const tags: TagMap = {}
  for (const [bookId, list] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(bookId) || !Array.isArray(list)) continue
    try {
      const normalized = normalizeTags(list)
      if (normalized.length > 0) tags[bookId] = normalized
    } catch {
      // Ignore invalid entries; the rest of the library stays usable.
    }
  }
  return tags
}

function readStatus(value: unknown): StatusMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const status: StatusMap = {}
  for (const [bookId, raw] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(bookId)) continue
    try {
      const normalized = normalizeReadStatus(raw)
      if (normalized) status[bookId] = normalized
    } catch {
      // Ignore invalid entries; the rest of the library stays usable.
    }
  }
  return status
}

function readRating(value: unknown): RatingMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const rating: RatingMap = {}
  for (const [bookId, raw] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(bookId)) continue
    try {
      const normalized = normalizeRating(raw)
      if (normalized !== null) rating[bookId] = normalized
    } catch {
      // Ignore invalid entries; the rest of the library stays usable.
    }
  }
  return rating
}

function emptyMeta(): LibraryMeta {
  return { tags: {}, status: {}, rating: {} }
}

export function createLibraryMetaStore(dataDir: string, options: LibraryMetaStoreOptions = {}): LibraryMetaStore {
  const filePath = join(dataDir, 'library-meta.json')
  const readText = options.readText ?? (path => readFile(path, 'utf8'))

  async function read(): Promise<LibraryMeta> {
    let text: string
    try {
      text = await readText(filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return emptyMeta()
      throw error
    }
    const parsed: any = parseJsonStrict(text, filePath)
    return {
      tags: readTags(parsed?.tags),
      status: readStatus(parsed?.status),
      rating: readRating(parsed?.rating),
    }
  }

  async function write(meta: LibraryMeta): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true })
    const temporary = `${filePath}.${process.pid}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
      await rename(temporary, filePath)
    } finally {
      await unlink(temporary).catch(() => {})
    }
  }

  return {
    list: read,
    async setTags(bookId, tags) {
      const id = normalizeBookId(bookId)
      const normalized = normalizeTags(tags)
      return enqueueWrite(filePath, async () => {
        const meta = await read()
        if (normalized.length > 0) meta.tags[id] = normalized
        else delete meta.tags[id]
        await write(meta)
        return normalized
      })
    },
    async setStatus(bookId, status) {
      const id = normalizeBookId(bookId)
      const normalized = normalizeReadStatus(status)
      return enqueueWrite(filePath, async () => {
        const meta = await read()
        if (normalized) meta.status[id] = normalized
        else delete meta.status[id]
        await write(meta)
        return normalized
      })
    },
    async setRating(bookId, rating) {
      const id = normalizeBookId(bookId)
      const normalized = normalizeRating(rating)
      return enqueueWrite(filePath, async () => {
        const meta = await read()
        if (normalized !== null) meta.rating[id] = normalized
        else delete meta.rating[id]
        await write(meta)
        return normalized
      })
    },
  }
}
