import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

/**
 * Read JSON, falling back on a missing file or a corrupt body.
 *
 * Other I/O failures (permissions, a directory in place of the file) still
 * throw: silently resetting state on those would hide a real problem.
 */
export async function readJson<T>(path: string, fallback: T): Promise<T> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return fallback
    throw error
  }
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

/**
 * Read JSON that must not be lost: a missing file still falls back, but a
 * corrupt body throws instead of returning the fallback, so callers never
 * overwrite user data that was merely unreadable for a moment.
 */
export async function readJsonStrict<T>(path: string, fallback: T): Promise<T> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return fallback
    throw error
  }
  try {
    return JSON.parse(text) as T
  } catch (cause) {
    throw new Error(`JSON 文件损坏：${path}`, { cause })
  }
}

/** Write JSON atomically: temp file in the same directory, then rename. */
export async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    // Windows 上并发替换同一目标可能瞬时返回 EPERM/EACCES/EBUSY，稍等后重试。
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(temporary, path)
        return
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (attempt >= 5 || !code || !RENAME_RETRY_CODES.has(code)) throw error
        await delay(10 * (attempt + 1))
      }
    }
  } finally {
    await unlink(temporary).catch(() => {})
  }
}
