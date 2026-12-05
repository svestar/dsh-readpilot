# Agent 阅读动作

- **ID：** FTR-043
- **名称：** Agent 阅读动作
- **状态：** active
- **代码：** `src/host/modules/actions/store.ts`（`createReaderActionStore`、`take`、`ack`、`retryAction`、`cancelAction`）；`src/host/modules/actions/service.ts`（`readerActions`、`readerAction`）；`src/shared/contracts/actions.ts`（`ReaderAction`、`ReaderActionAck`）；`src/host/modules/actions/tools.ts`（`reader_goto`、`reader_open_panel`、`reader_mark`、`reader_action`）；`src/client/modules/reader/use-reader-actions.ts`（`useReaderActions`）
- **测试：** `tests/reader-actions.test.ts`；`tests/tools.test.ts`

## 行为

Agent 通过导航、刷新、选中（见 FTR-070）和 `reader_action` 工具改变阅读状态。动作入队为 `queued`，阅读器取走后为 `executing`，执行完通过 `ack` 上报 `succeeded`、`failed` 或 `cancelled`。失败且 `retryable` 时自动重新排队，最多 3 次，之后保留为 `failed`；`retry` 可重新排队，`cancel` 可取消未结束动作，`status` 可查看 `attempts` 与错误。

导航与刷新工具返回 `actionId` 与真实 `state`，`queued` 仅作兼容字段。`reader_action` 返回 `actionId`、`attempts` 与结构化 `error`。只有 `executing` 的动作能 ack，且必须带当前 `attempt`；未取走、租约过期或失败后重新排队的迟到 ack 会被拒绝或忽略。相同 `dedupeKey` 的未完成动作复用同一条记录，完成后再次提交会创建新动作。阅读器租约 15 秒，断开后到期重新排队；排队超过 120 秒未执行则失败且可重试。终态动作保留 10 分钟供查询。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createReaderActionStore` | `src/host/modules/actions/store.ts:createReaderActionStore` | 队列、状态机、租约、去重与终态保留 |
| `readerActions` / `readerAction` | `src/host/modules/actions/service.ts:readerActions`；`src/host/modules/actions/service.ts:readerAction` | 客户端 take/ack 与工具 status/retry/cancel |
| `reader_action` | `src/host/modules/actions/tools.ts:reader_action` | 查询、重试、取消动作 |
| `useReaderActions` | `src/client/modules/reader/use-reader-actions.ts:useReaderActions` | 轮询、串行执行并 ack 结果 |
| `reader_goto` / `reader_open_panel` / `reader_mark` | `src/host/modules/actions/tools.ts:reader_goto`；`src/host/modules/actions/tools.ts:reader_open_panel`；`src/host/modules/actions/tools.ts:reader_mark` | 排队导航或刷新动作 |

## 约束与失败行为

队列只在 Host 内存，重启即丢失；持久动作历史属于 RDM-015。`ack` 只在 `executing` 时生效：store 对无效 ack 返回当前快照，Service 返回 `invalid-reader-action`，已结束动作不会被迟到成功覆盖。`cancel` 对已结束动作报错；`retry` 只接受失败且可重试的动作并重置尝试次数。去重只覆盖未完成动作。客户端失败统一按可重试上报，达到上限后停止；诊断用 `reader_action`，不把刷新失败当成写失败，写工具仍用 `write`。

## 验收与测试

- 正常路径：按类型/书过滤，取走后进入 executing 且不会再次取出（`reader_actions_take_marks_executing_and_filters_by_type_and_book`）。
- 正常路径：未完成动作按 dedupeKey 复用，完成后可再提交（`reader_actions_dedupe_only_while_active`）。
- 失败恢复：失败可重试动作自动排队，达到上限后失败并可手动 retry（`reader_actions_retry_after_failure_until_attempts_are_exhausted`）。
- 中断恢复：执行租约过期后动作重新排队（`reader_actions_recover_an_expired_lease`）。
- 失败恢复：最后一次租约过期后保留可重试失败（`reader_actions_become_retryable_failures_after_the_last_lease`）。
- 边界：取消后迟到的 ack 不覆盖终态（`reader_actions_cancel_and_idempotent_ack`）。
- 边界：动作未被取走时 ack 被拒绝（`reader_actions_require_take_before_ack`）。
- 边界：旧尝试的 ack 不覆盖新租约（`reader_actions_ignore_a_stale_ack_after_a_new_lease`）。
- 边界：租约过期重新排队后，旧 attempt 的迟到 ack 不生效，重新 take 后新 attempt 才能确认（`reader_actions_ignore_a_late_ack_after_a_lease_expiry`）。
- 正常路径：工具可查询、取消、确认成功，读取失败详情后 retry，并拒绝重新排队动作的迟到 ack（`tools_read_bounded`）。
