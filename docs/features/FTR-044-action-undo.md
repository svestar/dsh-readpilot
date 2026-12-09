# 动作回执与撤销

- **ID：** FTR-044
- **名称：** 动作回执与撤销
- **状态：** active
- **代码：** `src/host/modules/actions/store.ts`（`addReceipt`、`listReceipts`、`markUndone`）；`src/shared/contracts/actions.ts`（`ReaderUndo`）；`src/host/api.ts`（`readerReceipts`、`recordReaderReceipt`）；`src/host/register-tools.ts`（批注/长笔记/标签/状态回执）；`src/host/modules/notes/store.ts`（`restore`）；`src/host/modules/notes/files/store.ts`（`restore`）；`src/client/modules/reader/use-action-receipts.ts`；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/modules/actions/service.ts`（`recentActionSummary`）
- **测试：** `tests/reader-actions.test.ts`；`tests/tools.test.ts`

## 行为

写类 Agent 动作在 Host 生成一条回执：新增/重写/删除批注、新增书签、自动应用的长笔记写入、删除长笔记、修改标签、修改阅读状态。回执包含 `id`、类型、书名、摘要、创建时间、`undoable` 与撤销描述；导航类 `reader_goto`/`reader_open_panel` 不改变数据，不进入撤销历史。

阅读栏提供“操作历史”入口，只作为入口使用，不显示角标或未读计数。主阅读器用抽屉、侧栏阅读器用弹窗列出当前书最近回执（见 FTR-080）；每条可撤销项带“撤销”按钮，列表本身不弹提示。撤销按回执类型执行：

- 新增批注 → 删除该批注；
- 重写/删除批注 → 恢复操作前的完整记录（同一 noteId）；
- 自动应用的长笔记写入 → 恢复旧正文；新建长笔记 → 删除新文件；
- 删除长笔记 → 用原 `fileName`、标题、正文与 id 恢复文件；
- 标签/状态 → 写回操作前的值。

撤销成功后排入 `notesRefresh` 或 `libraryRefresh`，阅读器/书库随即刷新；撤销本身不再生成新回执。历史刷新节奏见 FTR-085，最多显示 50 条当前书回执。Agent 侧同时可见：`reader_context.recentActions` 与 `reader_note list.recentActions` 返回 `status: applied|undone_by_user`；伴读上下文 `<recent_agent_actions>` 自动带最近 5 条并注明“用户已撤销不是工具失败”。因此后续动作发现记录缺失时，应先查看该状态，而不是推断工具失败。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `addReceipt` / `listReceipts` | `src/host/modules/actions/store.ts:addReceipt`；`src/host/modules/actions/store.ts:listReceipts` | 内存回执、TTL 10 分钟、最多 100 条 |
| `ReaderUndo` | `src/shared/contracts/actions.ts:ReaderUndo` | deleteNote/restoreNote/restoreNoteFile/deleteNoteFile/setTags/setStatus |
| `recordReaderReceipt` | `src/host/api.ts:recordReaderReceipt` | 工具写操作后记录回执 |
| `readerReceipts` | `src/host/api.ts:readerReceipts` | 客户端 `list` 与 `undo` |
| `NotesStore.restore` | `src/host/modules/notes/store.ts:restore` | 按原 id 恢复批注记录 |
| `NoteFileStore.restore` | `src/host/modules/notes/files/store.ts:restore` | 按原文件名恢复长笔记 |
| `recentActionSummary` | `src/host/modules/actions/service.ts:recentActionSummary` | 给 `reader_context` 与 `reader_note list` 提供动作状态 |
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` | 把最近动作写入 `<recent_agent_actions>` |
| `useActionReceipts` | `src/client/modules/reader/use-action-receipts.ts:useActionReceipts` | 轮询回执、执行撤销、刷新列表 |
| `ReaderBar` / `ActionHistory` | `src/client/modules/reader/ReaderBar.ts`；`src/client/modules/reader/ActionHistory.ts` | 操作历史入口与回执列表（主阅读器为抽屉） |

## 约束与失败行为

回执只在 Host 内存中保留 10 分钟，Host 重启后丢失；已过期的回执撤销返回“回执不存在或已过期”。撤销是最后写入者胜出：如果用户在 Agent 动作后又手动改了同一记录，撤销会覆盖为动作前快照，因此只应在回执有效期内、明确点击时执行。长笔记恢复要求原文件未被其他笔记占用同名文件；冲突时撤销失败并保留现状。回执列表按书过滤，不会在另一本书的阅读器里弹出撤销提示。导航动作没有回执/撤销，因为不写数据；其他写动作除非能提供逆操作，否则不应新增为可撤销动作。

## 验收与测试

- 正常路径：回执写入、按书列出、标记已撤销（`reader_receipts_can_be_listed_and_marked_undone`）。
- 正常路径：批注删除后撤销恢复同一条记录，长笔记删除后撤销恢复原 id 文件（`tools_read_bounded`）。
