export interface NormalizedSearchText {
  text: string
  /** Original start index for each normalized character. */
  starts: number[]
  /** Original end index (exclusive) for each normalized character. */
  ends: number[]
}

const IGNORED = /[\s\p{P}]/u

/**
 * Drop whitespace and punctuation and lowercase the rest, keeping a map back
 * to the original chapter text so offsets and quotes stay in source coordinates.
 */
export function normalizeSearchText(value: string): NormalizedSearchText {
  let text = ''
  const starts: number[] = []
  const ends: number[] = []
  for (let index = 0; index < value.length;) {
    const codePoint = value.codePointAt(index)
    if (codePoint === undefined) break
    const char = String.fromCodePoint(codePoint)
    if (!IGNORED.test(char)) {
      for (const unit of char.toLowerCase()) {
        text += unit
        starts.push(index)
        ends.push(index + char.length)
      }
    }
    index += char.length
  }
  return { text, starts, ends }
}
