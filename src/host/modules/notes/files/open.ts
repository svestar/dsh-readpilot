import { spawn } from 'node:child_process'
import { resolve, sep } from 'node:path'
import { NOTES_DIR_NAME } from '../../../lib/notes-paths.ts'
import { ReaderError } from '../../../lib/errors.ts'

export interface ExternalOpenCommand {
  command: string
  args: string[]
}

/**
 * Windows 的 `explorer.exe <文件>` 只会打开资源管理器定位该文件，不会用默认应用打开；
 * `rundll32 url.dll,FileProtocolHandler` 走 ShellExecute，才会按文件关联启动默认应用。
 */
export function externalOpenCommand(path: string, platform: string = process.platform): ExternalOpenCommand {
  if (platform === 'win32') return { command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', path] }
  return { command: platform === 'darwin' ? 'open' : 'xdg-open', args: [path] }
}

export function openWithExternalEditor(path: string): Promise<void> {
  const { command, args } = externalOpenCommand(path)
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolvePromise()
    })
  })
}

export function noteFilePath(libraryDir: string, notePath: string): string {
  const notesRoot = resolve(libraryDir, NOTES_DIR_NAME)
  const target = resolve(libraryDir, notePath)
  if (target !== notesRoot && !target.startsWith(`${notesRoot}${sep}`)) {
    throw new ReaderError('invalid-note', '笔记路径越界')
  }
  return target
}
