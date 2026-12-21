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

export interface BackupRestoreFailure {
  /** 备份 zip 内损坏的条目路径。 */
  entry: string
  /** 失败的数据类别。 */
  scope: 'notes' | 'longNotes'
  /** 结构化错误码，例如 `data-corrupt`。 */
  code: string
}

export interface BackupRestoreResult {
  matched: number
  skipped: number
  /** 旧采样键回退匹配到多个候选而跳过的备份书 ID；可选字段，旧客户端可忽略。 */
  ambiguous?: string[]
  /** 备份中损坏而被跳过、未恢复的条目；可选字段，旧客户端可忽略。 */
  failed?: BackupRestoreFailure[]
  notes: number
  longNotes: number
  snapshotPath: string
}
