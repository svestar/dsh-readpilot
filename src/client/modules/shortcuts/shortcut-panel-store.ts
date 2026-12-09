import type { ShortcutAvailability } from './shortcut-catalog.ts'

export interface ShortcutPanelSnapshot {
  open: boolean
  availability: ShortcutAvailability | null
  /** Opens the reading settings drawer; null when no reader panel is mounted. */
  openReaderSettings: (() => void) | null
}

let snapshot: ShortcutPanelSnapshot = { open: false, availability: null, openReaderSettings: null }
const listeners = new Set<() => void>()

function publish(): void {
  for (const listener of [...listeners]) listener()
}

/**
 * The reader publishes what its commands can do right now. Publishing `null`
 * (leaving a book or unmounting) closes the panel.
 */
export function publishShortcutPanel(
  availability: ShortcutAvailability | null,
  openReaderSettings: (() => void) | null,
): void {
  snapshot = { open: availability ? snapshot.open : false, availability, openReaderSettings }
  publish()
}

export function openShortcutPanel(): void {
  if (!snapshot.availability || snapshot.open) return
  snapshot = { ...snapshot, open: true }
  publish()
}

export function closeShortcutPanel(): void {
  if (!snapshot.open) return
  snapshot = { ...snapshot, open: false }
  publish()
}

export function getShortcutPanel(): ShortcutPanelSnapshot {
  return snapshot
}

export function subscribeShortcutPanel(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
