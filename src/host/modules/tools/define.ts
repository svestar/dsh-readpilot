import type { ToolDefinition, ToolPromptMeta } from '../../types.ts'
import { OUTPUT_SCHEMA, outputOf } from './shared.ts'

export interface ReaderToolSpec<TInput = any, TOutput = unknown> {
  name: string
  description: string
  prompt?: ToolPromptMeta
  parameters: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  render?: (args: unknown, value: TOutput) => Array<{ type: string; text: string }>
  execute(args: TInput, exec?: any): Promise<TOutput>
}

/** Build one Agent tool with the shared output, prompt and execution shape. */
export function defineReaderTool<TInput = any, TOutput = unknown>(
  spec: ReaderToolSpec<TInput, TOutput>,
): ToolDefinition {
  return {
    name: spec.name,
    description: spec.description,
    ...(spec.prompt ? { prompt: spec.prompt } : {}),
    parameters: spec.parameters,
    output: {
      schema: spec.outputSchema ?? OUTPUT_SCHEMA,
      render: (args, value) => spec.render
        ? spec.render(args, value as TOutput)
        : outputOf(value),
    },
    execute: (args, exec) => spec.execute(args as TInput, exec),
  }
}
