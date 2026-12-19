# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`（`listHistory`、`readHistory`、`restoreHistory`、`removeHistory`、`clearHistory`）；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`、`handleNoteFiles`）；`src/client/modules/notes/use-long-notes.ts`（`useLongNotes`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/note-history.test.ts`；`tests/note-files-regressions.test.ts`；`tests/note-files-recovery.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

覆盖前存入 `<bookDir>/.history/<noteId>/<timestamp>-<random>.md`，最多10份；目录用 `.doc` 原子绑定 `docId`，新笔记随机生成。缺 `docId` 仅 `.doc` 与快照身份相符才恢复代次，否则拒绝或清 orphan；无 `.doc` legacy 须快照 `id/kind/bookId/createdAt` 与笔记一致，无身份不绑定。`.doc`/快照非法或非 ENOENT 读取报 `invalid-note`；legacy 扫描遇 ENOENT 快照按消失跳过；绑定失败不缓存，恢复后重解析。绑定不符或残留旧代次快照不列出/不可读/不可恢复/不可删/不可清空；新文档首次写入将旧历史原子暂存 `.stale-*`，写新 `.doc` 与快照后清暂存，失败回滚，清理错误同样包装为 `invalid-note`。只读预览“历史”切列表，显时间/字符数，支持恢复/删单条/清空；恢复前先快照当前再原子写回，刷新正文/标题/`baseHash` 并重载；删除/清空只删快照不改正文，恢复可再撤销。

只覆盖长笔记，不含短笔记/划线/书签/草稿/记忆；删除回收，重建整书不继承；不参与扫描、不导出。

## 接口与代码映射

`src/host/modules/notes/files/store.ts:listHistory`；`src/host/modules/notes/files/store.ts:readHistory`；`src/host/modules/notes/files/store.ts:restoreHistory`；`src/host/modules/notes/files/store.ts:removeHistory`；`src/host/modules/notes/files/store.ts:clearHistory`；`src/host/modules/notes/note-file-handlers.ts:handleNoteFiles`；`src/client/modules/notes/use-long-notes.ts:useLongNotes`；`src/client/modules/notes/LongNotesView.ts:LongNotes`。

## 约束与失败行为

历史 id 只接受 `<数字>-<十六进制>.md`，路径限对应目录。笔记不存在 `note-not-found`，快照不存在 `history-not-found`，非法 id `invalid-history`；`.doc`/快照非法或非 ENOENT 读取报 `invalid-note`，不删历史。恢复/删除/清空仅用户触发且只处理当前笔记，不改正文。`maxHistory` 默认10；快照时间戳单调递增，同毫秒按写入顺序；历史响应校验序号与当前笔记 id，切换后旧响应不覆盖。恢复写快照原始字节，`updated` 随快照；当前内容先入历史。恢复与写入共用按书串行队列；列表/历史读写/删除/清空同样按书串行；删除提交后回收目录清理失败不回滚且可回收；并发恢复按序串行。

## 验收与测试

- 正常（`note_history_list_read_restore`）（`note_history_remove_and_clear`）（`note_history_cleared_when_note_removed`）。
- 边界（`note_history_rejects_invalid_id_and_missing_note`）（`note_history_respects_max_history`）（`note_history_same_millisecond_keeps_write_order`）（`history_request_is_ignored_after_switching_notes`）（`note_history_concurrent_restore_is_serialized`）（`note_history_book_note_isolated_after_recreate`）（`note_history_bound_read_errors_propagate`）（`note_history_invalid_doc_marker_blocks_history_and_keeps_dir`）（`note_history_writes_doc_marker_atomically`）（`note_file_doc_read_failure_recovery_keeps_history_and_doc_id`）（`note_file_snapshot_read_failure_keeps_history_and_recovers`）（`note_history_doc_atomic_write_failure_keeps_original_doc`）（`note_file_legacy_history_rejects_same_id_new_note`）（`note_history_new_doc_cleanup_failure_keeps_old_history_isolated`）（`note_history_hides_residual_old_snapshots_in_current_dir`）（`note_history_legacy_skips_snapshot_removed_during_scan`）。
