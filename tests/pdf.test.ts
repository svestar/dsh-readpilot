import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { parsePdf, wrapPdfParseError } from '../src/host/modules/reading/formats/pdf/index.ts'
import { ReaderError } from '../src/host/lib/errors.ts'

type EncodeText = (text: string) => string

function escapePdfString(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function textAt(text: string, y: number, size: number, encode?: EncodeText) {
  const shown = encode ? `<${encode(text)}>` : `(${escapePdfString(text)})`
  return `BT\n/F1 ${size} Tf\n72 ${y} Td\n${shown} Tj\nET`
}

function cellsAt(cells: Array<{ text: string; x: number }>, y: number, size: number) {
  const parts = cells
    .map(cell => `1 0 0 1 ${cell.x} ${y} Tm\n(${escapePdfString(cell.text)}) Tj`)
    .join('\n')
  return `BT\n/F1 ${size} Tf\n${parts}\nET\n`
}

function textContent(page: any, encode?: EncodeText) {
  if (Array.isArray(page)) {
    return page.map(line => line.cells
      ? cellsAt(line.cells, line.y, line.size ?? 12)
      : textAt(line.text, line.y, line.size ?? 12, encode)).join('\n')
  }
  return textAt(page, 720, 24, encode)
}

function buildUnicodeFont(chars: string) {
  const unique = [...new Set([...chars])]
  assert.ok(unique.length <= 255, 'Unicode 字体映射超过 255 个字符')
  const mappings = unique.map((char, index) => {
    const code = (index + 1).toString(16).padStart(2, '0')
    const unicode = char.codePointAt(0)!.toString(16).padStart(4, '0')
    return `<${code}> <${unicode}>`
  })
  const blocks: string[] = []
  for (let index = 0; index < mappings.length; index += 100) {
    const chunk = mappings.slice(index, index + 100)
    blocks.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`)
  }
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n')
  const encode: EncodeText = text => [...text].map(char => {
    const index = unique.indexOf(char)
    assert.ok(index >= 0, `字符未映射：${char}`)
    return (index + 1).toString(16).padStart(2, '0')
  }).join('')
  return { cmap, encode }
}

function buildPdf({ pages, info, unicode, encrypted }: {
  pages: any[]
  info?: { title: string; author: string }
  unicode?: string
  encrypted?: boolean
}) {
  const objects: string[] = []
  const add = (body: string) => {
    objects.push(body)
    return objects.length
  }

  add('<< /Type /Catalog /Pages 2 0 R >>')
  const pagesNumber = add('')
  const font = unicode === undefined ? null : buildUnicodeFont(unicode)
  const cmapNumber = font ? add(`<< /Length ${Buffer.byteLength(font.cmap, 'latin1')} >>\nstream\n${font.cmap}\nendstream`) : 0
  const fontNumber = add(font
    ? `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode ${cmapNumber} 0 R >>`
    : '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

  const kids: number[] = []
  for (const page of pages) {
    const pageNumber = add('')
    kids.push(pageNumber)
    let contents: number | null = null
    if (page !== null) {
      const content = textContent(page, font?.encode)
      contents = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`)
    }
    objects[pageNumber - 1] = [
      '<< /Type /Page',
      '/Parent 2 0 R',
      '/MediaBox [0 0 612 792]',
      `/Resources << /Font << /F1 ${fontNumber} 0 R >> >>`,
      contents === null ? '' : `/Contents ${contents} 0 R`,
      '>>',
    ].filter(Boolean).join(' ')
  }
  objects[pagesNumber - 1] = `<< /Type /Pages /Kids [${kids.map(number => `${number} 0 R`).join(' ')}] /Count ${kids.length} >>`

  let infoNumber = 0
  if (info) {
    infoNumber = add(`<< /Title (${escapePdfString(info.title)}) /Author (${escapePdfString(info.author)}) >>`)
  }
  const encryptNumber = encrypted
    ? add(`<< /Filter /Standard /V 1 /R 2 /O <${'AB'.repeat(32)}> /U <${'CD'.repeat(32)}> /P -4 >>`)
    : 0

  const chunks: Buffer[] = []
  let offset = 0
  const write = (value: string) => {
    const bytes = Buffer.from(value, 'latin1')
    chunks.push(bytes)
    offset += bytes.length
  }

  write('%PDF-1.4\n')
  const offsets = objects.map((body, index) => {
    const start = offset
    write(`${index + 1} 0 obj\n${body}\nendobj\n`)
    return start
  })
  const xrefOffset = offset
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  for (const start of offsets) {
    write(`${String(start).padStart(10, '0')} 00000 n \n`)
  }
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoNumber ? ` /Info ${infoNumber} 0 R` : ''}${encryptNumber ? ` /Encrypt ${encryptNumber} 0 R /ID [<${'12'.repeat(16)}> <${'12'.repeat(16)}>]` : ''} >>\nstartxref\n${xrefOffset}\n%%EOF\n`)
  return Buffer.concat(chunks)
}

test('parse_pdf_extracts_page_text', async () => {
  const buffer = buildPdf({
    pages: ['Hello PDF'],
    info: { title: 'Demo PDF', author: 'Jane Doe' },
  })
  const book = await parsePdf(buffer, 'E:\\Books\\demo.pdf')
  assert.equal(book.title, 'Demo PDF')
  assert.equal(book.author, 'Jane Doe')
  assert.equal(book.chapters.length, 1)
  const chapter = book.chapters[0]
  assert.equal(chapter.id, 'c001')
  assert.equal(chapter.title, '第 1 页')
  assert.equal(chapter.page, 1)
  assert.equal(chapter.blocks.length, 1)
  assert.equal(chapter.blocks[0].type, 'p')
  assert.match(chapter.blocks[0].text, /Hello PDF/)
  assert.equal(chapter.chars, chapter.blocks.map(block => block.text).join('\n\n').length)
  assert.equal(book.chars, chapter.chars)
})

test('parse_pdf_without_text_returns_no_chapters', async () => {
  const buffer = buildPdf({ pages: [null] })
  const book = await parsePdf(buffer, join('Books', 'scanned.pdf'))
  assert.deepEqual(book.chapters, [])
  assert.equal(book.chars, 0)
  assert.equal(book.scanOnly, true)
  assert.equal(book.pageCount, 1)
  assert.equal(book.title, 'scanned')
  assert.equal(book.author, '')
})

test('parse_pdf_splits_lines_and_paragraphs', async () => {
  const buffer = buildPdf({
    pages: [[
      { text: 'First line', y: 720 },
      { text: 'Second line', y: 706 },
      { text: 'Next paragraph', y: 678 },
    ]],
  })
  const book = await parsePdf(buffer, 'lines.pdf')
  assert.equal(book.chapters.length, 1)
  const blocks = book.chapters[0].blocks
  assert.deepEqual(blocks, [
    { type: 'p', text: 'First line\nSecond line' },
    { type: 'p', text: 'Next paragraph' },
  ])
  assert.equal(book.chapters[0].chars, 'First line\nSecond line\n\nNext paragraph'.length)
})

test('parse_pdf_numbers_pages_in_reading_order', async () => {
  const buffer = buildPdf({ pages: ['Page One', 'Page Two'] })
  const book = await parsePdf(buffer, 'two-pages.pdf')
  assert.deepEqual(book.chapters.map(chapter => chapter.id), ['c001', 'c002'])
  assert.deepEqual(book.chapters.map(chapter => chapter.page), [1, 2])
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第 1 页', '第 2 页'])
  assert.match(book.chapters[0].blocks[0].text, /Page One/)
  assert.match(book.chapters[1].blocks[0].text, /Page Two/)
})

test('parse_pdf_rejects_corrupt_pdf_files', async () => {
  await assert.rejects(() => parsePdf(Buffer.from('%PDF-1.4\nnot a valid pdf'), 'broken.pdf'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'corrupt-pdf')
    assert.match(error.message, /PDF/)
    assert.match(error.message, /损坏/)
    assert.ok(error.cause instanceof Error)
    assert.equal(error.cause.name, 'InvalidPDFException')
    return true
  })
})

test('parse_pdf_rejects_password_protected_pdf', async () => {
  const buffer = buildPdf({ pages: ['Secret'], encrypted: true })
  await assert.rejects(() => parsePdf(buffer, 'locked.pdf'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'encrypted-pdf')
    assert.match(error.message, /加密/)
    assert.ok(error.cause instanceof Error)
    assert.equal(error.cause.name, 'PasswordException')
    return true
  })
})

test('parse_pdf_wraps_only_known_format_errors', () => {
  const internal = new TypeError('internal failure')
  assert.equal(wrapPdfParseError(internal), null)
  assert.equal(wrapPdfParseError(new ReaderError('invalid-pdf', 'page invalid')), null)

  const password = Object.assign(new Error('No password given'), { name: 'PasswordException' })
  const encrypted = wrapPdfParseError(password)
  assert.equal(encrypted?.code, 'encrypted-pdf')
  assert.equal(encrypted?.cause, password)

  const invalid = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })
  const corrupt = wrapPdfParseError(invalid)
  assert.equal(corrupt?.code, 'corrupt-pdf')
  assert.equal(corrupt?.cause, invalid)

  const formatted = Object.assign(new Error('bad format'), { name: 'FormatError' })
  assert.equal(wrapPdfParseError(formatted)?.code, 'corrupt-pdf')

  const wrappedFormat = Object.assign(new Error('Page dictionary kids object is not an array.'), {
    name: 'UnknownErrorException',
    details: 'FormatError: Page dictionary kids object is not an array.',
  })
  const wrappedCorrupt = wrapPdfParseError(wrappedFormat)
  assert.equal(wrappedCorrupt?.code, 'corrupt-pdf')
  assert.equal(wrappedCorrupt?.cause, wrappedFormat)

  const nested = Object.assign(new Error('bad format'), {
    name: 'UnknownErrorException',
    details: { name: 'FormatError' },
  })
  assert.equal(wrapPdfParseError(nested)?.code, 'corrupt-pdf')

  const internalWrapped = Object.assign(new Error('internal failure'), {
    name: 'UnknownErrorException',
    details: 'TypeError: internal failure',
  })
  assert.equal(wrapPdfParseError(internalWrapped), null)
})

function buildRawPdf(objects: string[]): Buffer {
  const parts: string[] = ['%PDF-1.4\n']
  const offsets: number[] = []
  let offset = 9
  for (const [index, body] of objects.entries()) {
    offsets.push(offset)
    const chunk = `${index + 1} 0 obj\n${body}\nendobj\n`
    parts.push(chunk)
    offset += Buffer.byteLength(chunk, 'latin1')
  }
  parts.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map(start => `${String(start).padStart(10, '0')} 00000 n \n`), `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`)
  return Buffer.from(parts.join(''), 'latin1')
}

test('parse_pdf_maps_pdfjs_wrapped_format_errors', async () => {
  const catalog = '<< /Type /Catalog /Pages 2 0 R >>'
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'
  const trees = [[catalog, '<< /Type /Pages /Kids 5 /Count 1 >>', page], [catalog, '<< /Type /Pages /Kids [3 0 R 8] /Count 2 >>', page]]
  for (const objects of trees) {
    await assert.rejects(() => parsePdf(buildRawPdf(objects), 'broken-tree.pdf'), (error: unknown) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'corrupt-pdf')
      const cause = error.cause as Error & { details?: unknown }
      assert.equal(cause.name, 'UnknownErrorException')
      assert.match(String(cause.details), /FormatError/)
      return true
    })
  }
})

test('parse_pdf_rejects_documents_over_page_limit', async () => {
  const buffer = buildPdf({ pages: Array.from({ length: 2001 }, () => null) })
  await assert.rejects(() => parsePdf(buffer, 'too-many-pages.pdf'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'pdf-too-many-pages')
    assert.match(error.message, /超过 2000 页上限/)
    return true
  })
})
test('parse_pdf_drops_page_numbers_and_running_headers', async () => {
  const buffer = buildPdf({
    pages: [
      [{ text: 'Body one', y: 600 }],
      [{ text: 'My Book', y: 750 }, { text: '2', y: 770 }, { text: 'Body two', y: 600 }],
      [{ text: 'My Book', y: 750 }, { text: '3', y: 770 }, { text: 'Body three', y: 600 }],
      [{ text: 'My Book', y: 750 }, { text: '4', y: 770 }, { text: 'Body four', y: 600 }],
    ],
  })
  const book = await parsePdf(buffer, 'furniture.pdf')
  const texts = book.chapters.map(chapter => chapter.blocks.map(block => block.text).join('\n'))
  assert.match(texts[0], /Body one/)
  for (const text of texts.slice(1)) {
    assert.doesNotMatch(text, /My Book/)
    assert.doesNotMatch(text, /^(?:[234])$/m)
  }
})
test('parse_pdf_reports_reflow_confidence', async () => {
  const clean = await parsePdf(buildPdf({ pages: ['Hello PDF'] }), 'clean.pdf')
  assert.equal(typeof clean.reflowConfidence, 'number')
  assert.ok(clean.reflowConfidence! >= 0.6)
  assert.deepEqual(clean.reflowNotes, ['每页正文偏少，可能是扫描或图片为主'])

  const empty = await parsePdf(buildPdf({ pages: [null] }), 'empty.pdf')
  assert.ok(empty.reflowConfidence! < 0.6)
  assert.ok(empty.reflowNotes!.some(note => note.includes('没有文本')))
})
test('parse_pdf_skips_numbered_toc_pages', async () => {
  const buffer = buildPdf({
    pages: [
      [
        { text: '1 Introduction 1', y: 600 },
        { text: '1.1 Background 2', y: 570 },
        { text: '1.2 Methods 3', y: 540 },
        { text: '2 Results 4', y: 510 },
        { text: '2.1 Discussion 5', y: 480 },
      ],
      'Body page',
    ],
  })
  const book = await parsePdf(buffer, 'toc.pdf')
  assert.deepEqual(book.chapters.map(chapter => chapter.page), [2])
  assert.match(book.chapters[0].blocks[0].text, /Body page/)
})
test('parse_pdf_skips_multilingual_numbered_toc_pages', async () => {
  const tocPages = [
    ['1 Введение 1', '1.1 Обзор 2', '2 Методы 3', '3 Результаты 4', '4 Выводы 5'],
    ['1 Εισαγωγή 1', '1.1 Ιστορικό 2', '2 Μέθοδοι 3', '3 Αποτελέσματα 4', '4 Συμπέρασμα 5'],
    ['1 서론 1', '1.1 배경 2', '2 방법 3', '3 결과 4', '4 결론 5'],
    ['1 はじめに 1', '1.1 背景 2', '2 方法 3', '3 結果 4', '4 まとめ 5'],
    ['1 绪论 1', '1.1 背景 2', '2 方法 3', '3 结果 4', '4 结论 5'],
  ]
  const pages: any[] = []
  tocPages.forEach((titles, index) => {
    pages.push(titles.map((text, line) => ({ text, y: 620 - line * 30 })))
    pages.push([{ text: `Body ${index + 1}`, y: 600 }])
  })
  const buffer = buildPdf({ pages, unicode: JSON.stringify(pages) })
  const book = await parsePdf(buffer, 'multilingual-toc.pdf')
  assert.deepEqual(book.chapters.map(chapter => chapter.page), [2, 4, 6, 8, 10])
  assert.deepEqual(
    book.chapters.map(chapter => chapter.blocks[0].text),
    ['Body 1', 'Body 2', 'Body 3', 'Body 4', 'Body 5'],
  )
})
test('parse_pdf_keeps_numeric_table_pages', async () => {
  const buffer = buildPdf({
    pages: [[
      { text: '2024 12 3456', y: 600 },
      { text: '2025 11 2345', y: 570 },
      { text: '2026 10 1234', y: 540 },
      { text: '2027 09 4321', y: 510 },
      { text: '2028 08 5432', y: 480 },
    ]],
  })
  const book = await parsePdf(buffer, 'numeric-table.pdf')
  assert.equal(book.chapters.length, 1)
  assert.equal(book.chapters[0].page, 1)
  assert.match(book.chapters[0].blocks.map(block => block.text).join('\n'), /2024 12 3456/)
})
test('parse_pdf_detects_simple_tables', async () => {
  const buffer = buildPdf({
    pages: [[
      { cells: [{ text: 'Name', x: 72 }, { text: 'Value', x: 320 }], y: 600 },
      { cells: [{ text: 'Alpha', x: 72 }, { text: '1', x: 320 }], y: 580 },
      { text: 'After table', y: 540 },
    ]],
  })
  const book = await parsePdf(buffer, 'table.pdf')
  const blocks = book.chapters[0].blocks
  assert.deepEqual(blocks[0], {
    type: 'table',
    text: 'Name | Value\nAlpha | 1',
    rows: [['Name', 'Value'], ['Alpha', '1']],
  })
  assert.equal(blocks[1].type, 'p')
  assert.match(blocks[1].text, /After table/)
})
