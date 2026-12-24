# Agent 写操作通知与操作历史抽屉

- **ID：** FTR-080
- **名称：** Agent 写操作通知与操作历史抽屉
- **状态：** active
- **代码：** `src/shared/contracts/actions.ts`（`ReaderActionReceipt`）；`src/host/modules/notes/tool-service.ts`（`toolNote`）；`src/host/modules/notes/tools.ts`（`createNotesTools`）；`src/host/modules/actions/tools.ts`（`createActionTools`）；`src/host/modules/library/tools.ts`（`createLibraryTools`）；`src/client/modules/reader/agent-receipts.ts`（`announceAgentReceipts`、`markReceiptsAnnounced`）；`src/client/modules/reader/use-action-receipts.ts`（`useActionReceipts`）；`src/client/modules/reader/ActionDrawer.ts`（`ActionDrawer`、`groupReceiptsBySession`）；`src/client/modules/reader/receipt-row.ts`（`ReceiptRow`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/styles/reader.ts`（`READER_STYLES`）
- **测试：** `tests/agent-receipts.test.ts`；`tests/receipt-sessions.test.ts`

## 行为

Agent 的写操作（批注、书签、长笔记、标签、阅读状态）记录回执时带上发起会话的 id。阅读器轮询发现新回执后，经统一反馈层给出一条成功提示并附撤销，撤销复用既有回执撤销接口；首次加载只登记已有回执，不补提示。

主阅读器的操作历史改为侧边抽屉：回执按会话分组，最近写入的会话在前，组内按时间倒序，可撤销项带撤销按钮；会话名取伴读对话标题，取不到时显示会话 id，没有会话 id 的归入未知会话。抽屉绝对定位覆盖正文右侧，不占正文网格列。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `ReaderActionReceipt` | `src/shared/contracts/actions.ts:ReaderActionReceipt` | 回执新增可选 `sessionId` |
| `toolNote` | `src/host/modules/notes/tool-service.ts:toolNote` | 批注与书签回执带上会话 id |
| `createNotesTools` | `src/host/modules/notes/tools.ts:createNotesTools` | 长笔记回执带上会话 id |
| `announceAgentReceipts` | `src/client/modules/reader/agent-receipts.ts:announceAgentReceipts` | 新回执转成反馈层提示并附撤销 |
| `markReceiptsAnnounced` | `src/client/modules/reader/agent-receipts.ts:markReceiptsAnnounced` | 首次加载只登记不提示 |
| `useActionReceipts` | `src/client/modules/reader/use-action-receipts.ts:useActionReceipts` | 轮询、提示与撤销失败反馈 |
| `groupReceiptsBySession` | `src/client/modules/reader/ActionDrawer.ts:groupReceiptsBySession` | 按会话分组并保持倒序 |
| `ActionDrawer` | `src/client/modules/reader/ActionDrawer.ts:ActionDrawer` | 侧边抽屉视图 |
| `ReceiptRow` | `src/client/modules/reader/receipt-row.ts:ReceiptRow` | 单条回执行，抽屉与弹窗共用 |
| `ReaderBookView` | `src/client/modules/reader/ReaderBookView.ts:ReaderBookView` | 抽屉挂在正文容器内 |

## 约束与失败行为

`sessionId` 是回执的可选字段：旧 Host 与用户自己的写操作没有它，归入未知会话；RPC 形状、工具 schema 与权限不变。提示只由主阅读器给出，侧栏阅读器只列历史；同一回执 id 只提示一次。列表仅当前书；切书立即清空回执与提示登记并重启轮询，无书不查询，迟到响应按请求代次丢弃。撤销失败经同一反馈层报错；回执仍在 Host 内存保留 10 分钟，撤销仍是最后写入者胜出。

## 验收与测试

- 正常路径：新回执提示一次并带撤销（`agent_receipts_notify_once_with_undo`）。
- 边界：已登记、已撤销、不可撤销的回执不提示或无撤销（`agent_receipts_skip_primed_undone_and_unundoable`）。
- 正常路径：首次加载只登记，新回执提示并撤销（`action_receipts_announce_new_receipts_after_first_load`）。
- 边界：切书立即清空旧书回执、重启轮询并丢弃迟到响应（`action_receipts_switch_book_drops_stale_state_and_responses`）。
- 失败行为：撤销失败在反馈层报错（`action_receipts_report_undo_failure`）。
- 正常路径：按会话分组，最近写入在前（`action_drawer_groups_receipts_by_session`）。
- 正常路径：抽屉列出会话并可撤销（`action_drawer_lists_sessions_and_undoes_a_receipt`）。
- 边界：抽屉绝对定位，不改动正文网格（`action_drawer_overlays_without_reflowing`）。
- 正常路径：工具回执带上发起会话（`tool_receipts_record_the_agent_session`）。
