# 笔记历史绑定与恢复归属

- **ID：** FTR-088
- **名称：** 笔记历史绑定与恢复归属
- **状态：** active
- **代码：** `src/host/modules/notes/files/history.ts`（`HistoryBinding`、`bindHistoryDoc`、`historyBound`、`historyWritable`、`protectKeptHistory`）；`src/host/modules/notes/files/store.ts`（`resolveRecord`、`write`、`restore`）；`src/host/modules/notes/files/recovery.ts`（`recoverHiddenNotes`）；`src/host/modules/notes/files/paths.ts`（`atomicWrite`、`parseFrontMatter`、`assertNoLinkedPath`）；`src/host/modules/notes/files/dirs.ts`（`findBookDir`）
- **测试：** `tests/note-files-recovery.test.ts`；`tests/note-history-safety.test.ts`；`tests/note-hardening.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-migrate.test.ts`

## 行为

绑定成立即沿用`.doc`代次；同身份缺`docId`旧快照隐藏保留且笔记可读写。快照不匹配时只保护`id`相同或归属不明的待恢复隐藏笔记，其余残留清理；绑定存在而笔记缺`docId`不阻断历史 API 与写入。待恢复归属未定时`write`/`restore`只写正文，历史目录不暂存、不替换、不删除。`.history`或单个历史子目录为链接/联接时拒绝读写、删除并保留外部内容。隐藏笔记原子改写用不匹配恢复模式的`.partial`中间文件，崩溃遗留由恢复清理。front-matter 结束分隔符允许尾随空白，正文不被污染。

## 接口与代码映射

见代码字段。

## 约束与失败行为

绑定文件不可读或非法、快照读取失败报`invalid-note`；历史路径链接/联接报`notes-dir-conflict`；待恢复隐藏笔记归属不明时保留目录但不阻断读写；保护中的历史目录写入后`.doc`、旧快照与目录保持原样，`listHistory`仍返回空；`.partial`只删除不恢复；尾随空白结束分隔符解析出的正文与规范化后一致。

## 验收与测试

- 绑定与待恢复归属（`note_history_pending_hidden_note_of_other_id_keeps_visible_note_writable`）（`note_history_pending_hidden_note_with_same_id_keeps_history_dir`）（`note_history_unknown_hidden_note_owner_keeps_history_dir`）（`note_history_legacy_only_snapshots_keep_visible_note_writable`）。
- 待恢复历史写入保护（`note_history_kept_pending_history_survives_write_and_restore`）。
- 原子中间文件与 front-matter（`note_recovery_cleans_atomic_partial_leftovers`）（`note_fm_trailing`）（`note_fm_nested`）。
- 历史目录链接（`note_history_does_not_follow_linked_history_root`）（`note_history_does_not_follow_linked_note_history_dir`）。
