# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`（`listHistory`、`readHistory`、`restoreHistory`、`removeHistory`、`clearHistory`）；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`、`handleNoteFiles`）；`src/client/modules/notes/use-long-notes.ts`（`useLongNotes`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/note-history.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

每次覆盖长笔记前，`note-files` 把旧文件存入 `<bookDir>/.history/<noteId>/<timestamp>-<random>.md`，最多 10 份；历史目录用 `.doc` 绑定 `docId`，新笔记随机生成，缺 `docId` 的笔记按 `.doc` 反向恢复代次，无 `.doc` 的旧笔记按旧目录兼容。绑定不符的历史目录不列出、不可读、不可恢复、不可删除或清空，新文档首次写入清空并接管；`.doc` 非 ENOENT 读取错误向上报。删除笔记时清理其历史目录。只读预览“历史”按钮把正文换成历史列表，避免长文把入口压到底；列表显时间与字符数，支持恢复、删单条、清空该笔记历史。恢复前先写当前内容入历史，再原子写回快照；恢复后正文、标题与 `baseHash` 刷新，历史重载。删除/清空只移除快照，不改正文；恢复可再撤销，因恢复前内容已入历史。

历史只覆盖长笔记文件，不含短笔记、划线、书签、草稿、记忆；删除笔记时回收历史，重建的整书笔记不继承旧历史。历史不参与书库扫描，也不导出。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `listHistory` | `src/host/modules/notes/files/store.ts:listHistory` | 按时间倒序列出快照，最多 10 条 |
| `readHistory` | `src/host/modules/notes/files/store.ts:readHistory` | 读取快照正文与原始内容 |
| `restoreHistory` | `src/host/modules/notes/files/store.ts:restoreHistory` | 先快照当前，再原子恢复所选版本 |
| `removeHistory` / `clearHistory` | `src/host/modules/notes/files/store.ts:removeHistory`；`src/host/modules/notes/files/store.ts:clearHistory` | 删除单条或清空当前笔记历史 |
| `handleNoteFiles` | `src/host/modules/notes/note-file-handlers.ts:handleNoteFiles` | `history` / `restore` / `historyRemove` / `historyClear` RPC，恢复后重建笔记上下文 |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 历史展开、加载、恢复与错误状态 |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 历史按钮、版本列表与恢复确认 |

## 约束与失败行为

历史 id 只接受 `<数字>-<十六进制>.md`，路径限对应历史目录内。笔记不存在报 `note-not-found`，快照不存在报 `history-not-found`，非法 id 报 `invalid-history`；`.doc` 仅 ENOENT 视为无绑定，其它 I/O 错误向上抛且不删历史。恢复/删除/清空仅用户触发且只处理当前笔记历史，不改当前正文。保留数量由 `maxHistory` 控制，默认 10，超出只返回最新条目。快照时间戳单调递增，同毫秒仍按写入顺序；历史响应校验序号与当前笔记 id，切换后旧响应不覆盖。恢复写入快照原始字节，`updated` 随快照；当前内容先进入历史不丢失。恢复与写入共用按书串行队列；并发恢复按序串行，前一结果也进入历史。

## 验收与测试

- 正常路径：连续写入后历史按时间倒序，读取旧正文，恢复后正文回到旧版本且当前版本进入历史（`note_history_list_read_restore`）。
- 边界：非法历史 id、缺失笔记与未知快照被拒绝，失败不改变文件（`note_history_rejects_invalid_id_and_missing_note`）。
- 边界：历史数量受 `maxHistory` 限制（`note_history_respects_max_history`）。
- 正常路径：可删除单条历史并清空当前笔记历史，当前正文不受影响（`note_history_remove_and_clear`）。
- 边界：同一毫秒内连续写入仍按写入顺序列出与恢复（`note_history_same_millisecond_keeps_write_order`）。
- 边界：切换笔记后旧历史响应不会覆盖新笔记历史（`history_request_is_ignored_after_switching_notes`）。
- 边界：并发恢复按序串行，当前与中间版本都进入历史（`note_history_concurrent_restore_is_serialized`）。
- 边界：整书笔记删除重建后旧历史隔离，旧快照不可读、不可恢复、不可删除，新历史不含旧内容（`note_history_book_note_isolated_after_recreate`）。
- 边界：`.doc` 非 ENOENT 读取失败向上报错且历史目录保留（`note_history_bound_read_errors_propagate`）。
- 正常路径：删除笔记同时清理历史目录，恢复笔记后历史为空（`note_history_cleared_when_note_removed`）。
