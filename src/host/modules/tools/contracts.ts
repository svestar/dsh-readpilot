import type { ToolDefinition, ToolPromptMeta } from '../../types.ts'
import type { ToolError } from '../../../shared/contracts/tool-error.ts'

/** Runtime marker used to keep new tools on the shared adapter. */
export const READER_TOOL = Symbol('dsh-readpilot.reader-tool')

export interface ReaderToolContext {
  sessionId?: string
}

export interface ReaderToolSpec<TInput = any, TOutput = unknown> {
  name: string
  description: string
  prompt?: ToolPromptMeta
  parameters: Record<string, unknown>
  outputSchema: Record<string, unknown>
  render?: (args: unknown, value: TOutput) => Array<{ type: string; text: string }>
  mapError?: (error: unknown) => ToolError
  execute(args: TInput, context: ReaderToolContext): Promise<TOutput>
}

export type ReaderToolDefinition = ToolDefinition & { [READER_TOOL]: true }

export function isReaderTool(tool: ToolDefinition): tool is ReaderToolDefinition {
  return (tool as Partial<ReaderToolDefinition>)[READER_TOOL] === true
}
