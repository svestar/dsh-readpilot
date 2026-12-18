/** Replace the four documented placeholders in one pass; unknown placeholders stay literal. */
export function renderPrompt(template: string, values: {
  selection: string
  book: string
  chapter: string
  notes: string
}): string {
  return String(template ?? '').replace(
    /\{\{(selection|book|chapter|notes)\}\}/g,
    (_match: string, key: string) => values[key as keyof typeof values],
  )
}
