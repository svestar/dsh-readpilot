import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { WORKSPACE_SKILLS, workspaceSkillBody } from '../prompt/skills.ts'
import { workspaceSyncKey, type WorkspaceSyncHooks } from './workspace-prompt.ts'
import { findManagedBlock } from './managed-block.ts'

const BEGIN = '<!-- dsh-readpilot:skill:begin -->'
const END = '<!-- dsh-readpilot:skill:end -->'

function skillFile(libraryDir: string, name: string): string {
  return join(libraryDir, '.dsh', 'skills', name, 'SKILL.md')
}

function frontmatter(name: string, description: string): string {
  return ['---', `name: ${name}`, `description: ${description}`, '---'].join('\n')
}

function managedBlock(body: string): string {
  return [BEGIN, body, END].join('\n')
}

function replaceBlock(existing: string, block: string): string | null {
  const found = findManagedBlock(existing, BEGIN, END)
  if (found.kind !== 'valid') return null
  return `${existing.slice(0, found.start)}${block}${existing.slice(found.end)}`
}

function repairFrontmatter(existing: string, name: string, description: string): string {
  const lines = existing.split(/\r?\n/)
  if (lines[0]?.replace(/^\uFEFF/, '') !== '---') return `${frontmatter(name, description)}\n\n${existing}`
  const close = lines.findIndex((line, index) => index > 0 && (line === '---' || line === '...'))
  if (close === -1) return `${frontmatter(name, description)}\n\n${existing}`

  let hasName = false
  let hasDescription = false
  const fields: string[] = []
  for (const line of lines.slice(1, close)) {
    if (/^\s*name\s*:/.test(line)) {
      if (!hasName) fields.push(`name: ${name}`)
      hasName = true
      continue
    }
    if (/^\s*description\s*:/.test(line)) {
      if (!hasDescription) fields.push(`description: ${description}`)
      hasDescription = true
      continue
    }
    fields.push(line)
  }
  if (!hasName) fields.unshift(`name: ${name}`)
  if (!hasDescription) fields.push(`description: ${description}`)
  return ['---', ...fields, '---', ...lines.slice(close + 1)].join('\n')
}

export async function writeAtomicFile(filePath: string, content: string): Promise<void> {
  const temporary = `${filePath}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  try {
    await writeFile(temporary, content, 'utf8')
    await rename(temporary, filePath)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

/** Create or refresh the plugin's on-demand skills under the library workspace. */
export async function ensureWorkspaceSkills(
  libraryDir: string,
  language: WorkspaceLanguage,
  hooks?: WorkspaceSyncHooks,
): Promise<boolean> {
  if (typeof libraryDir !== 'string' || !libraryDir) return false
  return enqueueWrite(workspaceSyncKey(libraryDir), async () => {
    hooks?.beforeSync?.()
    let changed = false
    for (const skill of WORKSPACE_SKILLS) {
      const file = skillFile(libraryDir, skill.name)
      const block = managedBlock(workspaceSkillBody(skill, language))
      let existing = ''
      try {
        existing = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw error
      }
      if (existing) {
        const replaced = replaceBlock(existing, block)
        // A same-named skill without markers belongs to the user.
        if (replaced === null) continue
        const next = repairFrontmatter(replaced, skill.name, skill.description)
        if (next === existing) continue
        await writeAtomicFile(file, next)
        changed = true
        continue
      }
      await mkdir(dirname(file), { recursive: true })
      await writeAtomicFile(file, `${frontmatter(skill.name, skill.description)}\n\n${block}\n`)
      changed = true
    }
    return changed
  })
}
