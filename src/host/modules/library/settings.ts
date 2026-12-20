import { readFileSync } from 'node:fs'
import type { Settings, WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { pathsFor } from '../../lib/data-paths.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'
import { readWorkspacePromptLanguage } from './workspace-prompt.ts'

const EMPTY_SETTINGS: Settings = { libraryDir: null, workspaceId: null, workspaceLanguage: 'zh' }

/** Read the persisted language synchronously so the first prompt assembly uses it. */
export function readWorkspaceLanguageSync(dataDir: string): WorkspaceLanguage {
  try {
    const parsed = JSON.parse(readFileSync(pathsFor(dataDir).settings, 'utf8')) as { workspaceLanguage?: unknown }
    return parsed?.workspaceLanguage === 'en' ? 'en' : 'zh'
  } catch {
    return 'zh'
  }
}

/** 同步读取书库工作区 ID，供每次提示词注入判定会话归属。 */
export function readWorkspaceIdSync(dataDir: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(pathsFor(dataDir).settings, 'utf8')) as { workspaceId?: unknown }
    return typeof parsed?.workspaceId === 'string' && parsed.workspaceId ? parsed.workspaceId : null
  } catch {
    return null
  }
}

/** 设置损坏时报错且不覆盖：默认值写回会丢掉书库路径与工作区绑定。 */
export async function loadSettings(dataDir: string): Promise<Settings> {
  const stored = await readJsonStrict<Partial<Settings>>(pathsFor(dataDir).settings, {})
  if (stored.workspaceLanguage == null && stored.libraryDir) {
    // Settings is the authority; the prompt marker only supplies the language
    // for workspaces created before settings stored one.
    stored.workspaceLanguage = (await readWorkspacePromptLanguage(stored.libraryDir)) ?? 'zh'
  }
  return { ...EMPTY_SETTINGS, ...stored }
}

export async function saveSettings(dataDir: string, settings: Settings): Promise<void> {
  await writeJson(pathsFor(dataDir).settings, settings)
}
