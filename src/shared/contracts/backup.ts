export const BACKUP_ENDPOINTS = {
  backupExport: 'backupExport',
  backupRestore: 'backupRestore',
} as const

export interface BackupBook {
  bookId: string
  contentKey: string
  title: string
  format: string
}

export interface BackupManifest {
  version: number
  createdAt: number
  appVersion: string
  books: BackupBook[]
}

export interface BackupExportResult {
  path: string
  manifest: BackupManifest
}

export interface BackupRestoreResult {
  matched: number
  skipped: number
  /** 旧采样键回退匹配到多个候选而跳过的备份书 ID；可选字段，旧客户端可忽略。 */
  ambiguous?: string[]
  notes: number
  longNotes: number
  snapshotPath: string
}
