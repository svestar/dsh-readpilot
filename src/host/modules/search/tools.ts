import type { ToolDefinition } from '../../types.ts'
import { SEARCH_OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { SearchPort } from '../tools/ports.ts'

export function createSearchTools(api: SearchPort): ToolDefinition[] {
  return [defineReaderTool({
    name: 'reader_search',
    description:
      'Search the library, one book or one chapter and return snippets with stable locators. Matching is literal by default; set normalized=true to ignore whitespace and punctuation. Use it to find a passage before reader_read; do not use it to dump whole chapters. The tool result card has a jump button that opens the sidebar reader at the match.',
    prompt: {
      core: true,
      summary: { zh: '书内或全库检索', en: 'search inside a book or across the library' },
    },
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Literal phrase, at least 2 characters.' },
        book: { type: 'string', description: 'Optional book id or title. Omit to search supported books in the library.' },
        chapter: { type: 'string', description: 'Chapter id or exact title; requires book.' },
        scope: { type: 'string', enum: ['book', 'library'], description: 'Search one book or the whole library; inferred from book.' },
        contextChars: { type: 'number', description: 'Total snippet context characters, default 180, capped at 2000.' },
        normalized: { type: 'boolean', description: 'Ignore whitespace and punctuation while matching; offsets stay in source text.' },
        limit: { type: 'number', description: 'Maximum matches, default 20, capped at 50.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    outputSchema: SEARCH_OUTPUT_SCHEMA,
    async execute(args) {
      return await api.search(args ?? {})
    },
  })]
}
