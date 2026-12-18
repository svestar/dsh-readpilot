import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

const MAX_ENTRIES = 3000

export interface TranslationCacheEntry {
  text: string
  provider: string
  targetLanguage: string
  sourceLanguage: string
  createdAt: number
}

interface CacheFile {
  version: 1
  entries: Record<string, TranslationCacheEntry>
}

export function translationCacheKey(input: {
  provider: string
  sourceLanguage: string
  targetLanguage: string
  text: string
}): string {
  return createHash('sha256')
    .update(`${input.provider}\u0000${input.sourceLanguage}\u0000${input.targetLanguage}\u0000${input.text}`)
    .digest('hex')
}

function pruneEntries(entries: Record<string, TranslationCacheEntry>): Record<string, TranslationCacheEntry> {
  const keys = Object.keys(entries)
  if (keys.length <= MAX_ENTRIES) return entries
  const sorted = keys.sort((left, right) => (entries[left]?.createdAt ?? 0) - (entries[right]?.createdAt ?? 0))
  const next = { ...entries }
  for (const key of sorted.slice(0, keys.length - MAX_ENTRIES)) delete next[key]
  return next
}

/** Persistent raw-text cache; it never touches notes or the companion session. */
export function createTranslationCache(dataDir: string) {
  const path = join(dataDir, 'translations.json')
  const key = `translations:${dataDir}`
  let entries: Record<string, TranslationCacheEntry> | null = null
  let epoch = 0

  // 缓存状态的读写都在同一队列内完成，clear 之后旧的 set 不会把旧对象写回。
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    return enqueueWrite(key, task)
  }

  async function load(): Promise<Record<string, TranslationCacheEntry>> {
    if (entries) return entries
    const value = await readJson<CacheFile>(path, { version: 1, entries: {} })
    entries = value?.version === 1 && value.entries && typeof value.entries === 'object'
      ? value.entries
      : {}
    return entries
  }

  async function save(next: Record<string, TranslationCacheEntry>): Promise<void> {
    await writeJson(path, { version: 1, entries: next } satisfies CacheFile)
  }

  async function get(input: Parameters<typeof translationCacheKey>[0]): Promise<TranslationCacheEntry | undefined> {
    return await serialized(async () => {
      const current = await load()
      const entry = current[translationCacheKey(input)]
      return entry ? { ...entry } : undefined
    })
  }

  async function set(
    input: Parameters<typeof translationCacheKey>[0] & { sourceText: string; text: string },
    expectedEpoch?: number,
  ): Promise<void> {
    await serialized(async () => {
      if (expectedEpoch !== undefined && expectedEpoch !== epoch) return
      const current = await load()
      const next = pruneEntries({
        ...current,
        [translationCacheKey({ ...input, text: input.sourceText })]: {
          text: input.text,
          provider: input.provider,
          targetLanguage: input.targetLanguage,
          sourceLanguage: input.sourceLanguage,
          createdAt: Date.now(),
        },
      })
      await save(next)
      entries = next
    })
  }

  async function clear(): Promise<number> {
    return await serialized(async () => {
      const current = await load()
      const removed = Object.keys(current).length
      await save({})
      entries = {}
      epoch += 1
      return removed
    })
  }

  async function stats(): Promise<{ entries: number }> {
    return await serialized(async () => ({ entries: Object.keys(await load()).length }))
  }

  return { get, set, clear, stats, epoch: () => epoch }
}
