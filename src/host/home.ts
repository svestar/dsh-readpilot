import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

export { resolveDshHome }

export function pluginDataDir(dshHome: string): string {
  return join(dshHome, 'dsh-readpilot')
}