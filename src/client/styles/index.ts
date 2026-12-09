import { SHELL_STYLES } from './shell.ts'
import { SHELL_CHAT_STYLES } from './shell-chat.ts'
import { READER_STYLES } from './reader.ts'
import { PANEL_STYLES } from './panel.ts'
import { ORGANIZE_STYLES } from './organize.ts'
import { SETTINGS_STYLES } from './settings.ts'
import { TOKEN_STYLES } from './tokens.ts'

/**
 * Every stylesheet the reader panel, sidebar reader and dialogs depend on.
 * Tokens come last so the shared interaction layer wins over per-domain rules
 * of equal specificity.
 */
export const CSS = [SHELL_STYLES, SHELL_CHAT_STYLES, READER_STYLES, PANEL_STYLES, ORGANIZE_STYLES, SETTINGS_STYLES, TOKEN_STYLES].join('\n')
