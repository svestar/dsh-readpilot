import type { ValueSchemaSpec } from '@deepseek-ai/dsh-tools'
import type { TextBlock } from './contracts.ts'

export const OUTPUT_SCHEMA: ValueSchemaSpec = { type: 'object', properties: {}, additionalProperties: true }

export const BOOKS_OUTPUT_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  properties: {
    libraryDir: { type: 'string' },
    books: { type: 'array' },
  },
  additionalProperties: true,
}

export const SEARCH_OUTPUT_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  properties: {
    matches: { type: 'array' },
    truncated: { type: 'boolean' },
    query: { type: 'string' },
    scope: { type: 'string' },
    normalized: { type: 'boolean' },
    provider: { type: 'string' },
    chapterId: { type: 'string' },
    booksScanned: { type: 'number' },
    booksTotal: { type: 'number' },
    unreadable: { type: 'boolean' },
    unreadableBooks: { type: 'array' },
  },
  additionalProperties: true,
}

export function outputOf(value: unknown): TextBlock[] {
  return [{ type: 'text', text: JSON.stringify(value) }]
}