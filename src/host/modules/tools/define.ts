import type { ReaderToolContext, ReaderToolSpec, ReaderToolDefinition } from './contracts.ts'
import { READER_TOOL } from './contracts.ts'
import { outputOf } from './shared.ts'

/** Build one Agent tool with the shared output, prompt and execution shape. */
export function defineReaderTool<TInput = any, TOutput = unknown>(
  spec: ReaderToolSpec<TInput, TOutput>,
): ReaderToolDefinition {
  return {
    name: spec.name,
    description: spec.description,
    ...(spec.prompt ? { prompt: spec.prompt } : {}),
    parameters: spec.parameters,
    [READER_TOOL]: true,
    output: {
      schema: spec.outputSchema,
      render: (args, value) => spec.render
        ? spec.render(args, value as TOutput)
        : outputOf(value),
    },
    execute: (args, exec) => {
      const context: ReaderToolContext = { sessionId: exec?.agent?.session?.id }
      return spec.execute(args as TInput, context)
    },
  }
}
