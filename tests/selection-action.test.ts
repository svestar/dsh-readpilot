import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import {
  documentQuoteRange,
  pdfQuoteRange,
  requireSelectionBook,
  selectionFromRange,
  SelectionActionError,
  textQuoteRange,
} from '../src/client/modules/reader/selection-action.ts'

class FakeRange {
  doc: Document
  startContainer: any = null
  startOffset = 0
  endContainer: any = null
  endOffset = 0
  scope: any = null

  constructor(doc: Document) {
    this.doc = doc
  }

  setStart(node: any, offset: number) {
    this.startContainer = node
    this.startOffset = offset
    return this
  }

  setEnd(node: any, offset: number) {
    this.endContainer = node
    this.endOffset = offset
    return this
  }

  selectNodeContents(element: any) {
    this.scope = element
    this.startContainer = element
    this.startOffset = 0
    this.endContainer = element
    this.endOffset = 0
    return this
  }

  cloneRange() {
    const clone = new FakeRange(this.doc)
    clone.startContainer = this.startContainer
    clone.startOffset = this.startOffset
    clone.endContainer = this.endContainer
    clone.endOffset = this.endOffset
    clone.scope = this.scope
    return clone
  }

  toString() {
    if (!this.scope) return ''
    const walker = this.doc.createTreeWalker(this.scope, 4)
    let value = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node as Text).nodeValue ?? ''
      if (node === this.endContainer) {
        value += text.slice(0, this.endOffset)
        break
      }
      value += text
    }
    return value
  }

  getBoundingClientRect() {
    return { left: 100, top: 200, width: 40, height: 10, right: 140, bottom: 210, x: 100, y: 200 }
  }
}

function setup(html: string) {
  const { document } = parseHTML(`<html><body><div id="root">${html}</div></body></html>`)
  ;(document.defaultView as any).NodeFilter = { SHOW_TEXT: 4 }
  ;(document as any).createRange = () => new FakeRange(document)
  return { document, root: document.getElementById('root') as unknown as Element }
}

test('selection_action_builds_text_block_range', () => {
  const { root } = setup('<p data-block-index="0">alpha <strong>program</strong> and more</p>')
  const found = textQuoteRange(root, 'program and', 0, 6, 6)
  assert.ok(found)
  assert.equal(found.text, 'program and')
  assert.equal(found.blockIndex, 0)
  assert.equal(found.blockOffset, 6)
  assert.equal(found.range.startContainer.nodeValue, 'program')
  assert.equal(found.range.startOffset, 0)
  assert.equal(found.range.endContainer.nodeValue, ' and more')
  assert.equal(found.range.endOffset, 4)
})

test('selection_action_falls_back_across_blocks', () => {
  const { root } = setup(
    '<p data-block-index="0">other</p>'
    + '<p data-block-index="1"><em>cross</em> node</p>',
  )
  const found = textQuoteRange(root, 'cross node', 0, 0, 0)
  assert.ok(found)
  assert.equal(found.blockIndex, 1)
  assert.equal(found.text, 'cross node')
  assert.equal(found.range.startContainer.nodeValue, 'cross')
})

test('selection_action_builds_pdf_span_range', () => {
  const { root } = setup(
    '<div class="dsh-readpilot-pdf-page" data-page="3">'
    + '<div class="dsh-readpilot-pdf-text">'
    + '<span class="dsh-readpilot-pdf-text-item" data-offset="0">alpha </span>'
    + '<span class="dsh-readpilot-pdf-text-item" data-offset="6">program</span>'
    + '</div></div>',
  )
  const found = pdfQuoteRange(root, 'program', 0)
  assert.ok(found)
  assert.equal(found.text, 'program')
  assert.equal(found.blockIndex, 0)
  assert.equal(found.blockOffset, 6)
  assert.equal(found.page, 3)
  assert.equal(found.range.startContainer.nodeValue, 'program')
})

test('selection_action_builds_iframe_document_range', () => {
  const { document } = parseHTML('<html><body><p>text <strong>program</strong> and more</p></body></html>')
  ;(document.defaultView as any).NodeFilter = { SHOW_TEXT: 4 }
  ;(document as any).createRange = () => new FakeRange(document)
  const found = documentQuoteRange(document as unknown as Document, 'program and', 0)
  assert.ok(found)
  assert.equal(found.text, 'program and')
  assert.equal(found.range.startContainer.nodeValue, 'program')
  assert.equal(found.range.endContainer.nodeValue, ' and more')
  assert.equal(found.range.endOffset, 4)
})

test('selection_action_rejects_other_book_without_fallback', () => {
  assert.throws(
    () => requireSelectionBook('b1', 'b2', 'book not open'),
    (error: unknown) => error instanceof SelectionActionError && error.retryable === false,
  )
  assert.throws(
    () => requireSelectionBook(undefined, 'b2', 'book not open'),
    (error: unknown) => error instanceof SelectionActionError && error.retryable === false,
  )
  assert.equal(requireSelectionBook('b1', 'b1', 'book not open'), 'b1')
})

test('selection_action_positions_toolbar_from_range', () => {
  const { document } = parseHTML('<html><body><p>text</p></body></html>')
  const range = new FakeRange(document)
  const selection = selectionFromRange(range as unknown as Range, {
    text: 'text',
    blockIndex: 0,
    blockOffset: 0,
    viewportWidth: 800,
  })
  assert.equal(selection.x, 120)
  assert.equal(selection.y, 200)
  assert.equal(selection.blockIndex, 0)
  assert.equal(selection.translated, false)
})
