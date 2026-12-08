export const SEARCH_SEMANTIC_ASSIST_KEY = 'dsh-readpilot.search-semantic-assist'

/** Experimental semantic supplement is off unless the user opts in per UI. */
export function readSemanticAssist(): boolean {
  try {
    return window.localStorage.getItem(SEARCH_SEMANTIC_ASSIST_KEY) === 'on'
  } catch {
    return false
  }
}

export function saveSemanticAssist(value: boolean): void {
  try {
    window.localStorage.setItem(SEARCH_SEMANTIC_ASSIST_KEY, value ? 'on' : '')
  } catch {
    // Search preference persistence is best effort.
  }
}