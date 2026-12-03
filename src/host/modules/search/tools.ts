import type { ToolDefinition } from '../../types.ts'
import { SEARCH_OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { ReaderToolApi } from '../tools/facade.ts'

export function createSearchTools(api: Pick<ReaderToolApi, 'toolSearch'>): ToolDefinition[] {
  return [defineReaderTool({
    name: 'reader_search',
    description:
      'Search the library or one book for a literal phrase and return snippets with stable locators. Use it to find a passage before reader_read; do not use it to dump whole chapters. The tool result card has a jump button that opens the sidebar reader at the match.',
    prompt: {
      core: true,
      summary: { zh: '书内或全库检索', en: 'search inside a book or across the library' },
    },
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Literal phrase, at least 2 characters.' },
        book: { type: 'string', description: 'Optional book id or title. Omit to search supported books in the library.' },
        limit: { type: 'number', description: 'Maximum matches, default 20, capped at 50.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    outputSchema: SEARCH_OUTPUT_SCHEMA,
    async execute(args) {
      return await api.toolSearch(args ?? {})
    },
  })]
}
