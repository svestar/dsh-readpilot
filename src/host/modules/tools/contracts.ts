import type {
  ParameterSchemaSpec,
  ToolDefinition as HostToolDefinition,
  ValueSchemaSpec,
} from '@deepseek-ai/dsh-tools'
import type { ToolPromptMeta } from '../../types.ts'

/** Runtime marker used to keep new tools on the shared adapter. */
export const READER_TOOL = Symbol('dsh-readpilot.reader-tool')

export interface ReaderToolContext {
  sessionId?: string
}

/** One model-facing text block rendered from a canonical tool value. */
export interface TextBlock {
  type: 'text'
  text: string
}

export interface ReaderToolSpec<TInput = any, TOutput = unknown> {
  name: string
  description: string
  prompt?: ToolPromptMeta
  /** Author-facing parameter schema; the host compiles it to JSON Schema. */
  parameters: ParameterSchemaSpec
  /** Author-facing canonical output schema; the host compiles it to JSON Schema. */
  outputSchema: ValueSchemaSpec
  render?: (args: unknown, value: TOutput) => TextBlock[]
  execute(args: TInput, context: ReaderToolContext): Promise<TOutput>
}

export type ReaderToolDefinition = HostToolDefinition & {
  prompt?: ToolPromptMeta
  [READER_TOOL]: true
}

export function isReaderTool(tool: HostToolDefinition): tool is ReaderToolDefinition {
  return (tool as Partial<ReaderToolDefinition>)[READER_TOOL] === true
}