import type { ToolDefinition } from '../../types.ts'
import { SEARCH_OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { SearchPort } from '../tools/ports.ts'

export function createSearchTools(api: SearchPort): ToolDefinition[] {
  return [defineReaderTool({
    name: 'reader_search',
    description:
      'Search passages, annotations, long notes or book metadata and return stable locators or note ids. Text is the default target; add targets to include annotations, notes and metadata in the same result list. Text matching uses literal search unless the user enabled optional semantic retrieval in the library privacy settings; set normalized=true to ignore whitespace and punctuation in literal mode. Use it to find a passage before reader_read, to locate an existing annotation, or to find a book by title, author or tag; do not use it to dump whole chapters.',
    prompt: {
      core: true,
      summary: { zh: '书内或全库检索', en: 'search inside a book or across the library' },
    },
    parameters: {
        query: { type: 'string', required: true, description: 'Search phrase, at least 2 characters.' },
        book: { type: 'string', description: 'Optional book id or title. Omit to search supported books in the library.' },
        chapter: { type: 'string', description: 'Chapter id or exact title; requires book.' },
        scope: { type: 'string', enum: ['book', 'library'], description: 'Search one book or the whole library; inferred from book.' },
        targets: {
          type: 'array',
          items: { type: 'string', enum: ['text', 'annotations', 'notes', 'metadata'] },
          description: 'What to search: text (default), annotations, long notes, metadata (title/author/tag). Results are grouped in this order.',
        },
        offset: { type: 'number', description: '0-based result offset for paging, default 0.' },
        contextChars: { type: 'number', description: 'Total snippet context characters, default 180, capped at 2000.' },
        normalized: { type: 'boolean', description: 'Ignore whitespace and punctuation while matching; offsets stay in source text.' },
        limit: { type: 'number', description: 'Maximum matches, default 20, capped at 50; 0 returns all available results.' },
      },
    outputSchema: SEARCH_OUTPUT_SCHEMA,
    async execute(args) {
      return await api.search(args ?? {})
    },
  })]
}
