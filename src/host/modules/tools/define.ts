import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ReaderToolContext, ReaderToolDefinition, ReaderToolSpec, TextBlock } from './contracts.ts'
import { READER_TOOL } from './contracts.ts'
import { outputOf } from './shared.ts'

/** Build one Agent tool with the shared output, prompt and execution shape. */
export function defineReaderTool<TInput = any, TOutput = unknown>(
  spec: ReaderToolSpec<TInput, TOutput>,
): ReaderToolDefinition {
  const tool = defineTool<any, any>({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    output: {
      schema: spec.outputSchema,
      render: (args, value) => (spec.render
        ? spec.render(args, value as TOutput)
        : outputOf(value)) as TextBlock[],
    },
    async execute(args, exec) {
      const context: ReaderToolContext = { sessionId: (exec as any)?.agent?.session?.id }
      return await spec.execute(args as TInput, context) as any
    },
  })
  return Object.assign(tool, spec.prompt ? { prompt: spec.prompt } : {}, { [READER_TOOL]: true as const }) as ReaderToolDefinition
}