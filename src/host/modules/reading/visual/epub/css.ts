import { versionQuery, type EpubVersion } from './types.ts'
import { resolveZipPath } from './xml.ts'

export interface CssRewriteContext {
  currentPath: string
  bookId: string
  assetBase?: string
  version?: EpubVersion
}

function assetUrl(context: CssRewriteContext, target: string): string {
  const base = context.assetBase ?? '/api/dsh-readpilot/epub-asset'
  return `${base}?bookId=${encodeURIComponent(context.bookId)}&path=${encodeURIComponent(target)}${versionQuery(context.version)}`
}

function rewriteTarget(value: string, context: CssRewriteContext): string {
  const raw = value.trim()
  if (!raw || raw.startsWith('#') || /^data:/i.test(raw)) return raw
  const base = context.assetBase ?? '/api/dsh-readpilot/epub-asset'
  if (raw.startsWith(`${base}?`)) return raw
  if (/^(?:https?:)?\/\//i.test(raw) || /^javascript:/i.test(raw)) return ''
  const target = resolveZipPath(context.currentPath, raw)
  return target ? assetUrl(context, target) : ''
}

/**
 * Rewrite local CSS references and drop remote imports/URLs.
 * Handles both `url(...)` and string forms used by `@import` and `image-set`.
 */
export function rewriteCss(css: string, context: CssRewriteContext): string {
  let text = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_match: string, _quote: string, value: string) => {
    const resolved = rewriteTarget(value, context)
    return resolved ? `url("${resolved}")` : 'url("")'
  })
  text = text.replace(/@import\s+(?:url\(\s*)?(["'])([^"')]+)\1\s*\)?/gi, (_match: string, _quote: string, value: string) => {
    const resolved = rewriteTarget(value, context)
    return resolved ? `@import url("${resolved}")` : ''
  })
  return text.replace(/(["'])(?:https?:)?\/\/[^"']+\1/gi, '""')
}
