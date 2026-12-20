import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { parseHTML } from 'linkedom'
import type { EpubDocumentResult } from '../../../../../shared/contracts/reading.ts'
import type { EpubArchive } from './archive.ts'
import { rewriteCss } from './css.ts'
import { ASSET_ROOT, versionQuery, type EpubPrepared, type EpubReadOutcome, type EpubVersion } from './types.ts'
import {
  normalizeZipPath,
  resolveZipPath,
  splitReference,
} from './xml.ts'

const MAX_SANITIZE_PASSES = 5
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'

/** RCDATA 文本在序列化时按原样输出；转义 `<`/`&` 防止实体解码后的标签在二次解析中生效。 */
function escapeRawText(document: any): void {
  for (const node of document.querySelectorAll('title, textarea')) {
    if (node.namespaceURI && node.namespaceURI !== HTML_NAMESPACE) continue
    const text = String(node.textContent ?? '')
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    if (escaped !== text) node.textContent = escaped
  }
}

export function createEpubDocument(
  archive: EpubArchive,
  readText: (path: string) => Promise<string> = path => readFile(path, 'utf8'),
) {
  function assetUrl(bookId: string, path: string, base: string | undefined, version: EpubVersion): string {
    return `${base}?bookId=${encodeURIComponent(bookId)}&path=${encodeURIComponent(path)}${versionQuery(version)}`
  }

  function rewriteUrl(
    value: string,
    currentPath: string,
    bookId: string,
    assetBase: string | undefined,
    version: EpubVersion,
  ): string {
    const raw = String(value ?? '').trim()
    if (!raw || raw.startsWith('#')) return value
    if (/^data:/i.test(raw)) return raw
    if (raw.startsWith(`${assetBase}?bookId=${encodeURIComponent(bookId)}&path=`)) return value
    if (/^(?:https?:)?\/\//i.test(raw) || /^javascript:/i.test(raw)) return ''
    const { suffix } = splitReference(raw)
    const target = resolveZipPath(currentPath, raw)
    if (!target) return suffix
    return `${assetUrl(bookId, target, assetBase, version)}${suffix}`
  }

  function rewriteDocLink(
    value: string,
    currentPath: string,
    bookId: string,
    docBase: string | undefined,
    opfDir: string,
    version: EpubVersion,
  ): string {
    const raw = String(value ?? '').trim()
    if (!raw) return value
    if (raw.startsWith('#')) return raw
    if (raw.startsWith(`${docBase}?bookId=${encodeURIComponent(bookId)}&href=`)) return value
    if (/^(?:https?:)?\/\//i.test(raw) || /^javascript:/i.test(raw)) return ''
    const { suffix } = splitReference(raw)
    const target = resolveZipPath(currentPath, raw)
    if (!target) return suffix
    const href = posix.relative(opfDir, target)
    return `${docBase}?bookId=${encodeURIComponent(bookId)}&href=${encodeURIComponent(href)}${versionQuery(version)}${suffix}`
  }

  // 按 srcset 语法逐候选清洗：data URI 自带逗号，读到空白为止；其余 URL 读到空白或逗号为止。
  function rewriteSrcset(
    value: string,
    currentPath: string,
    bookId: string,
    assetBase: string | undefined,
    version: EpubVersion,
  ): string {
    const text = String(value ?? '')
    const result: string[] = []
    let index = 0
    while (index < text.length) {
      while (index < text.length && /[\s,]/.test(text[index])) index++
      if (index >= text.length) break
      const sourceStart = index
      if (/^data:/i.test(text.slice(sourceStart))) {
        while (index < text.length && !/\s/.test(text[index])) index++
      } else {
        while (index < text.length && !/[\s,]/.test(text[index])) index++
      }
      const source = text.slice(sourceStart, index)
      while (index < text.length && /\s/.test(text[index])) index++
      const descriptorStart = index
      while (index < text.length && text[index] !== ',') index++
      const descriptor = text.slice(descriptorStart, index).trim()
      if (index < text.length && text[index] === ',') index++
      const rewritten = rewriteUrl(source, currentPath, bookId, assetBase, version)
      if (!rewritten) continue
      result.push(descriptor ? `${rewritten} ${descriptor}` : rewritten)
    }
    return result.join(', ')
  }

  return async function readDocument(request: {
    bookId?: string
    filePath?: string
    href?: string
    assetBase?: string
    docBase?: string
    version?: EpubVersion
    expectedVersion?: string
  } = {}): Promise<EpubDocumentResult & EpubReadOutcome> {
    const { bookId, filePath, href, assetBase, docBase, version, expectedVersion } = request
    const id = String(bookId ?? '')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('bookId must match [A-Za-z0-9_-]{1,64}')
    const meta = await archive.prepare({ bookId: id, filePath, version: expectedVersion, hold: true })
    try {
      const result = await renderDocument(meta)
      return meta.fallback ? { ...result, fallbackVersion: true } : result
    } finally {
      meta.release?.()
    }

    async function renderDocument(meta: EpubPrepared): Promise<EpubDocumentResult> {
      if (typeof href !== 'string' || !href) throw new Error('href is required')
      const zipPath = normalizeZipPath(posix.join(meta.opfDir, href))
      const file = join(meta.root, ASSET_ROOT, zipPath)
      const htmlText = await readText(file)
      const outputVersion = version ?? (expectedVersion !== undefined ? meta.sourceKey : undefined)
      const sanitize = (document: any): boolean => {
        let changed = false
        // template 内容不进 querySelectorAll 遍历，且声明式 shadow DOM 会在宿主之外渲染；SMIL 动画可在运行期改写已重写的 URL。
        for (const node of document.querySelectorAll('script, iframe, object, embed, form, input, button, textarea, select, base, link[rel="preload"], template, set, animate, animateTransform, animateMotion, discard')) {
          node.remove()
          changed = true
        }
        for (const node of document.querySelectorAll('meta[http-equiv]')) {
          if ((node.getAttribute('http-equiv') ?? '').toLowerCase() === 'refresh') {
            node.remove()
            changed = true
          }
        }
        for (const element of document.querySelectorAll('*')) {
          for (const attribute of [...element.attributes]) {
            const name: string = attribute.name.toLowerCase()
            if (name.startsWith('on') || name.startsWith('data-dsh-readpilot') || ['srcdoc', 'formaction', 'action', 'ping'].includes(name)) {
              element.removeAttribute(attribute.name)
              changed = true
              continue
            }
            if (name === 'style') {
              const next = rewriteCss(attribute.value, { currentPath: zipPath, bookId: id, assetBase, version: outputVersion })
              if (next !== attribute.value) {
                element.setAttribute('style', next)
                changed = true
              }
              continue
            }
            if (name === 'srcset') {
              const next = rewriteSrcset(attribute.value, zipPath, id, assetBase, outputVersion)
              if (next !== attribute.value) {
                element.setAttribute('srcset', next)
                changed = true
              }
              continue
            }
            if (['href', 'src', 'poster', 'xlink:href'].includes(name)) {
              const value: string = element.getAttribute(attribute.name) ?? ''
              const tag = String(element.localName ?? element.tagName ?? '').toLowerCase()
              let next = value
              if (name === 'href' && tag === 'a') {
                next = rewriteDocLink(value, zipPath, id, docBase, meta.opfDir, outputVersion)
              } else if (name === 'href' && tag === 'link') {
                const rel = (element.getAttribute('rel') ?? '').toLowerCase()
                if (!rel.split(/\s+/).includes('stylesheet')) {
                  element.remove()
                  changed = true
                  break
                }
                next = rewriteUrl(value, zipPath, id, assetBase, outputVersion)
              } else {
                next = rewriteUrl(value, zipPath, id, assetBase, outputVersion)
              }
              if (next !== value) {
                element.setAttribute(name, next)
                changed = true
              }
            }
          }
        }
        for (const style of document.querySelectorAll('style')) {
          const current = style.textContent ?? ''
          const next = rewriteCss(current, { currentPath: zipPath, bookId: id, assetBase, version: outputVersion })
          if (next !== current) {
            style.textContent = next
            changed = true
          }
        }
        return changed
      }
      let document: any = parseHTML(htmlText).document
      let converged = false
      for (let pass = 0; pass < MAX_SANITIZE_PASSES; pass += 1) {
        sanitize(document)
        escapeRawText(document)
        const reparsed: any = parseHTML(`<!DOCTYPE html>${document.documentElement.outerHTML}`).document
        if (!sanitize(reparsed)) {
          document = reparsed
          converged = true
          break
        }
        document = reparsed
      }
      if (!converged) throw new Error('EPUB 章节清洗未收敛')
      const head: any = document.head ?? document.querySelector('head')
      if (head) {
        const style: any = document.createElement('style')
        style.setAttribute('data-readpilot-base-style', '')
        style.textContent = 'html,body{margin:0;padding:0}*{user-select:text}img{max-width:100%;height:auto}mark.dsh-readpilot-highlight{background:var(--dsw-alias-state-warn-primary,#f5c542);color:inherit}'
        head.appendChild(style)
      }
      escapeRawText(document)
      // 标记只能在清洗后注入：sanitize 会剥离书内容自带的 data-dsh-readpilot* 属性，书内容因此无法伪造正常章节标记。
      document.documentElement.setAttribute('data-dsh-readpilot-document', '')
      return {
        html: `<!DOCTYPE html>${document.documentElement.outerHTML}`,
        contentType: 'text/html; charset=utf-8',
      }
    }
  }
}
