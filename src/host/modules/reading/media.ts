import type { MediaFailure, MediaRoute } from '../../types.ts'
import { INTERNAL_ERROR_MESSAGE, PluginError, errorCode, errorRetryable } from '../../lib/errors.ts'
import type { ReadingService } from './service.ts'

const IMMUTABLE = 31536000
const COVER_MISSING_CODES = new Set(['no-cover', 'book-not-found'])

function jsonFailure(error: unknown, code: string): MediaFailure {
  const business = error instanceof PluginError
  return {
    status: business ? 400 : 500,
    body: JSON.stringify({
      ok: false,
      error: {
        code: business ? errorCode(error, code) : code,
        message: business ? error.message : INTERNAL_ERROR_MESSAGE,
        retryable: errorRetryable(error),
        details: {},
      },
    }),
    contentType: 'application/json; charset=utf-8',
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char] ?? char)
}

function htmlFailure(error: unknown): MediaFailure {
  if (!(error instanceof PluginError)) {
    return {
      status: 500,
      body: `<pre>${escapeHtml(INTERNAL_ERROR_MESSAGE)}</pre>`,
      contentType: 'text/html; charset=utf-8',
    }
  }
  const code = escapeHtml(errorCode(error, 'media-error'))
  const message = escapeHtml(error.message)
  const retryable = errorRetryable(error) ? 'true' : 'false'
  return {
    status: 400,
    body: `<!DOCTYPE html><html><body><div data-dsh-readpilot-media-error="true" data-code="${code}" data-message="${message}" data-retryable="${retryable}"><pre>${message}</pre></div></body></html>`,
    contentType: 'text/html; charset=utf-8',
  }
}

function coverFailure(error: unknown): MediaFailure {
  if (error instanceof PluginError && COVER_MISSING_CODES.has(errorCode(error, ''))) {
    return { status: 404, body: null }
  }
  return jsonFailure(error, 'media-error')
}

export function createReadingMediaRoutes(service: ReadingService): MediaRoute[] {
  return [
    {
      path: '/api/dsh-readpilot/cover',
      maxAge: IMMUTABLE,
      async load(url) {
        const result = await service.cover({
          bookId: url.searchParams.get('bookId'),
          version: url.searchParams.get('v') ?? undefined,
        })
        return {
          body: result.bytes,
          contentType: result.contentType,
          ...(result.cacheControl ? { cacheControl: result.cacheControl } : {}),
        }
      },
      errorResponse: coverFailure,
    },
    {
      path: '/api/dsh-readpilot/pdf-page',
      maxAge: IMMUTABLE,
      async load(url) {
        const result = await service.pdfPage({
          bookId: url.searchParams.get('bookId'),
          page: Number(url.searchParams.get('page')),
          scale: Number(url.searchParams.get('scale')),
          version: url.searchParams.get('v') ?? undefined,
        })
        return {
          body: result.png,
          contentType: result.contentType,
          ...(result.cacheControl ? { cacheControl: result.cacheControl } : {}),
        }
      },
      errorResponse: error => jsonFailure(error, 'pdf-page-error'),
    },
    {
      path: '/api/dsh-readpilot/epub-doc',
      maxAge: IMMUTABLE,
      async load(url) {
        const result = await service.epubDocument({
          bookId: url.searchParams.get('bookId'),
          href: url.searchParams.get('href'),
          version: url.searchParams.get('v') ?? undefined,
        })
        return {
          body: result.html,
          contentType: result.contentType,
          ...(result.cacheControl ? { cacheControl: result.cacheControl } : {}),
        }
      },
      errorResponse: htmlFailure,
    },
    {
      path: '/api/dsh-readpilot/epub-asset',
      maxAge: IMMUTABLE,
      async load(url) {
        const result = await service.epubAsset({
          bookId: url.searchParams.get('bookId'),
          path: url.searchParams.get('path'),
          version: url.searchParams.get('v') ?? undefined,
        })
        return {
          body: result.bytes,
          contentType: result.contentType,
          ...(result.cacheControl ? { cacheControl: result.cacheControl } : {}),
        }
      },
      errorResponse: error => jsonFailure(error, 'epub-asset-error'),
    },
    {
      path: '/api/dsh-readpilot/book-asset',
      maxAge: IMMUTABLE,
      async load(url) {
        const result = await service.bookAsset({
          bookId: url.searchParams.get('bookId'),
          path: url.searchParams.get('path'),
        })
        return { body: result.bytes, contentType: result.contentType }
      },
      errorResponse: error => jsonFailure(error, 'book-asset-error'),
    },
  ]
}
