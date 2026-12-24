export type ManagedBlockMatch =
  | { kind: 'none' }
  | { kind: 'malformed' }
  | { kind: 'valid'; start: number; end: number }

/** Only one complete, non-nested marker pair identifies a plugin-owned block. */
export function findManagedBlock(content: string, beginMarker: string, endMarker: string): ManagedBlockMatch {
  const begins: number[] = []
  let cursor = content.indexOf(beginMarker)
  while (cursor !== -1) {
    begins.push(cursor)
    cursor = content.indexOf(beginMarker, cursor + beginMarker.length)
  }
  const ends: number[] = []
  cursor = content.indexOf(endMarker)
  while (cursor !== -1) {
    ends.push(cursor)
    cursor = content.indexOf(endMarker, cursor + endMarker.length)
  }
  if (begins.length === 0 && ends.length === 0) return { kind: 'none' }
  if (begins.length === 1 && ends.length === 1 && begins[0] < ends[0]) {
    return { kind: 'valid', start: begins[0], end: ends[0] + endMarker.length }
  }
  return { kind: 'malformed' }
}
