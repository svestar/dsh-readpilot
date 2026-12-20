import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../../src/host/app.ts'
import { scanLibrary } from '../../src/host/modules/library/book.ts'
import { createDuplicateService, type DuplicateDependencies } from '../../src/host/modules/library/duplicate.ts'
import type { ReaderState } from '../../src/shared/contracts/library.ts'

export function fakeContext(options: { fs?: any; sessionQuery?: any; translator?: any } = {}) {
  const workspaces: any[] = []
  const archivedSessionIds: string[] = []
  return {
    workspaces,
    archivedSessionIds,
    get(name: string) {
      if (name === 'fs') return options.fs
      if (name === 'sessionQuery') return options.sessionQuery
      if (name === 'translator') return options.translator
      if (name !== 'workspaceRegistry') return undefined
      return {
        archivedSessionIds,
        get(id: string) {
          return workspaces.find(workspace => workspace.id === id)
        },
        async resolveByPath(path: string) {
          return workspaces.find(workspace => workspace.path === path)
        },
        async archiveSession(sessionId: string) {
          if (!archivedSessionIds.includes(sessionId)) archivedSessionIds.push(sessionId)
        },
        async create(path: string, title: string) {
          const workspace: any = {
            id: `ws-${workspaces.length + 1}`,
            path,
            title,
            sessionIds: [] as string[],
            async attachSession(sessionId: string) {
              if (!workspace.sessionIds.includes(sessionId)) workspace.sessionIds.push(sessionId)
            },
            async detachSession(sessionId: string) {
              workspace.sessionIds = workspace.sessionIds.filter((id: string) => id !== sessionId)
            },
          }
          workspaces.push(workspace)
          return workspace
        },
      }
    },
  }
}

export async function makeLibrary(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(
    join(library, 'demo.txt'),
    `第一章 开始\n\n${'这是第一章的测试文字。'.repeat(40)}\n\n第二章 继续\n\n再见。`,
    'utf8',
  )
  t.after(() => rm(root, { recursive: true, force: true }))
  return { root, library, data }
}

/** 已扫描的主记录与同内容副本，供删除与内容身份用例复用。 */
export async function duplicateLibrary(t: any) {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  t.after(() => api.dispose())
  await api.configureLibrary({ path: library })
  const primaryPath = join(library, 'demo.txt')
  const copyPath = join(library, 'copy.txt')
  await copyFile(primaryPath, copyPath)
  const copy = (await api.rescan()).books.find(book => book.duplicateOf)!
  return { library, data, api, primaryPath, copyPath, copy, primaryId: copy.duplicateOf! }
}

/** 删除服务注入长笔记读取结果：用于校验按书数据读取失败时仍按有数据处理。 */
export function duplicateServiceWithNoteFiles(
  dataDir: string,
  libraryDir: string,
  noteFiles: DuplicateDependencies['noteFiles'],
) {
  return createDuplicateService({
    dataDir,
    books: () => scanLibrary(libraryDir),
    currentSettings: async () => ({ libraryDir, workspaceId: null, workspaceLanguage: 'zh' }),
    notes: async () => [],
    noteFiles,
    progress: async () => ({}),
    sessions: async () => ({}),
    meta: async () => ({ tags: {}, status: {}, rating: {} }),
    invalidate: () => {},
    state: async () => ({} as ReaderState),
  })
}

export function buildBlankPdf(): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
  ]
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
  for (const start of offsets) write(`${String(start).padStart(10, '0')} 00000 n \n`)
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)
  return Buffer.concat(chunks)
}

export function makePdf(text: string): Buffer {
  const stream = `BT /F1 24 Tf 100 700 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'binary')
}
