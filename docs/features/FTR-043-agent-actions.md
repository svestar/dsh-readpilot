# Agent 阅读动作

- **ID：** FTR-043
- **名称：** Agent 阅读动作
- **状态：** active
- **代码：** `src/host/modules/actions/store.ts`（`createReaderActionStore`、`take`、`ack`、`retryAction`、`cancelAction`）；`src/host/modules/actions/service.ts`（`readerActions`、`readerAction`）；`src/shared/contracts/actions.ts`（`ReaderAction`、`ReaderActionAck`）；`src/host/modules/actions/tools.ts`（`reader_goto`、`reader_open_panel`、`reader_mark`、`reader_action`）；`src/client/modules/reader/use-reader-actions.ts`（`useReaderActions`）
- **测试：** `tests/reader-actions.test.ts`；`tests/tools.test.ts`；`tests/reader-action-routing.test.ts`

## 行为

Agent 通过导航、刷新、选中（见 FTR-070）和 `reader_action` 工具改变阅读状态。动作入队为 `queued`，阅读器取走后为 `executing`，执行完通过 `ack` 上报 `succeeded`、`failed` 或 `cancelled`。失败且 `retryable` 时自动重新排队，最多 3 次，之后保留为 `failed`；`retry` 可重新排队，`cancel` 可取消未结束动作，`status` 可查看 `attempts` 与错误。

导航与刷新工具返回 `actionId` 与真实 `state`，`queued` 仅作兼容字段。`reader_action` 返回 `actionId`、`attempts` 与结构化 `error`。只有 `executing` 的动作能 ack，且必须带当前 `attempt`；未取走、租约过期或失败后重新排队的迟到 ack 会被拒绝或忽略。相同 `dedupeKey` 的未完成动作复用同一条记录，完成后再次提交会创建新动作。阅读器租约 15 秒，断开后到期重新排队；排队超过 120 秒未执行则失败且可重试。终态动作保留 10 分钟供查询。主阅读器挂载时导航由主轮询消费；主缺席时侧栏恢复接管，包括跨书打开资源。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createReaderActionStore` | `src/host/modules/actions/store.ts:createReaderActionStore` | 队列、状态机、租约、去重与终态保留 |
| `readerActions` / `readerAction` | `src/host/modules/actions/service.ts:readerActions`；`src/host/modules/actions/service.ts:readerAction` | 客户端 take/ack 与工具 status/retry/cancel |
| `reader_action` | `src/host/modules/actions/tools.ts:reader_action` | 查询、重试、取消动作 |
| `useReaderActions` | `src/client/modules/reader/use-reader-actions.ts:useReaderActions` | 轮询、串行执行并 ack 结果 |
| `reader_goto` / `reader_open_panel` / `reader_mark` | `src/host/modules/actions/tools.ts:reader_goto`；`src/host/modules/actions/tools.ts:reader_open_panel`；`src/host/modules/actions/tools.ts:reader_mark` | 排队导航或刷新动作 |

## 约束与失败行为

队列只在 Host 内存，重启即丢失；持久动作历史属于 RDM-015。`ack` 只在 `executing` 时生效：store 对无效 ack 返回当前快照，Service 返回 `invalid-reader-action`，已结束动作不会被迟到成功覆盖。`cancel` 对已结束动作报错；`retry` 只接受失败且可重试的动作并重置尝试次数。去重只覆盖未完成动作。客户端取动作失败达到上限后停止该轮询代次，换书或重新订阅轮询时可恢复；诊断用 `reader_action`，不把刷新失败当成写失败，写工具仍用 `write`。

## 验收与测试

- 按类型/书过滤，取走后 executing 不重取（`reader_actions_take_marks_executing_and_filters_by_type_and_book`）。
- 未完成按 dedupeKey 复用，完成后可再提交（`reader_actions_dedupe_only_while_active`）。
- 失败可重试自动排队，达到上限后失败并可手动 retry（`reader_actions_retry_after_failure_until_attempts_are_exhausted`）。
- 租约过期重排（`reader_actions_recover_an_expired_lease`）。
- 取消后迟到 ack 不覆盖终态（`reader_actions_cancel_and_idempotent_ack`）；未取走时 ack 被拒绝（`reader_actions_require_take_before_ack`）。
- 旧尝试 ack 不覆盖新租约（`reader_actions_ignore_a_stale_ack_after_a_new_lease`）。
- 工具查询、取消、确认、retry 与拒绝重排后迟到 ack（`tools_read_bounded`）。
- 边界：主挂载时导航归主 poller，主卸载后侧栏接管本地及跨书导航（`reader_actions_mounted_main_reader_owns_navigation_over_sidebar_poller`）。
- 边界：短暂离线后更换阅读轮询作用域可继续消费动作（`reader_actions_recover_after_failure_when_book_changes`）。
