import { zhErrors } from './errors.ts'
import { zhReader } from './zh-reader.ts'
import { zhWorkspace } from './zh-workspace.ts'
import { zhCompanion } from './zh-companion.ts'

export const zh = { ...zhReader, ...zhWorkspace, ...zhCompanion, ...zhErrors }
