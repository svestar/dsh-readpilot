import { randomBytes } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { readingPrompt } from '../prompt/catalog.ts'
import { findManagedBlock } from './managed-block.ts'

const BEGIN = '<!-- dsh-readpilot:prompt:begin -->'
const END = '<!-- dsh-readpilot:prompt:end -->'
const LANGUAGE_MARKER = /<!--\s*dsh-readpilot:workspace-language:\s*(zh|en)(?:\s*;\s*version:\s*\d+)?\s*-->/

function normalizeLanguage(value: unknown): WorkspaceLanguage {
  return value === 'en' ? 'en' : 'zh'
}

function markedLanguage(content: string): WorkspaceLanguage | null {
  const match = LANGUAGE_MARKER.exec(content)
  return match ? normalizeLanguage(match[1]) : null
}

/** Read the language embedded in an existing workspace prompt, if any. */
export async function readWorkspacePromptLanguage(libraryDir: string): Promise<WorkspaceLanguage | null> {
  if (typeof libraryDir !== 'string' || !libraryDir) return null
  let existing = ''
  try {
    existing = await readFile(join(libraryDir, 'AGENTS.md'), 'utf8')
  } catch {
    return null
  }
  const block = findManagedBlock(existing, BEGIN, END)
  if (block.kind !== 'valid') return null
  return markedLanguage(existing.slice(block.start, block.end)) ?? 'zh'
}

function managedBlock(language: WorkspaceLanguage) {
  const heading = language === 'en' ? '## Reading assistant' : '## 阅读助手'
  const marker = `<!-- dsh-readpilot:workspace-language:${language} -->`
  return [BEGIN, marker, heading, '', readingPrompt(language), '', END].join('\n')
}

/** 同一书库的 AGENTS.md 与技能同步共用队列，避免并发状态加载交错写入。 */
export function workspaceSyncKey(libraryDir: string): string {
  return `workspace-sync:${libraryDir}`
}

/** 测试专用钩子：在串行任务真正开始前同步调用；生产调用不传。 */
export interface WorkspaceSyncHooks {
  beforeSync?(): void
}

export async function writeWorkspacePromptFile(filePath: string, content: string): Promise<void> {
  const temporary = `${filePath}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  try {
    await writeFile(temporary, content, 'utf8')
    await rename(temporary, filePath)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

export async function ensureWorkspacePrompt(
  libraryDir: string,
  requestedLanguage: WorkspaceLanguage = 'zh',
  hooks?: WorkspaceSyncHooks,
): Promise<boolean> {
  if (typeof libraryDir !== 'string' || !libraryDir) return false
  return enqueueWrite(workspaceSyncKey(libraryDir), async () => {
    hooks?.beforeSync?.()
    const filePath = join(libraryDir, 'AGENTS.md')
    let existing = ''
    try {
      existing = await readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw error
    }

    const found = findManagedBlock(existing, BEGIN, END)
    if (found.kind === 'malformed') {
      throw new Error('AGENTS.md 中的阅读助手受管标记不完整或重复，未修改该文件')
    }
    const language = normalizeLanguage(requestedLanguage)
    const block = managedBlock(language)
    let next
    if (found.kind === 'valid') {
      next = `${existing.slice(0, found.start)}${block}${existing.slice(found.end)}`
    } else {
      const separator = existing.length > 0 && !existing.endsWith('\n') ? '\n\n' : existing.length > 0 ? '\n' : ''
      next = `${existing}${separator}${block}\n`
    }
    if (next === existing) return false

    await writeWorkspacePromptFile(filePath, next)
    return true
  })
}
