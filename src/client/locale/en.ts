import { enErrors } from './errors.ts'
import { enReader } from './en-reader.ts'
import { enWorkspace } from './en-workspace.ts'
import { enCompanion } from './en-companion.ts'

export const en = { ...enReader, ...enWorkspace, ...enCompanion, ...enErrors }
