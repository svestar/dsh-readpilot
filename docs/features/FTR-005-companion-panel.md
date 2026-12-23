# 伴读面板

- **ID：** FTR-005
- **名称：** 伴读面板
- **状态：** active
- **代码：** `src/client/modules/companion/NativeCompanion.ts`；`src/client/modules/companion/ChatPanel.ts`；`src/client/modules/companion/use-companion.ts`；`src/client/modules/companion/session-events.ts`（`subscribeSessionEvents`）；`src/client/plugin.ts`；`src/client/modules/companion/ChatContent.ts`；`src/client/modules/reader/use-reader-composer.ts`
- **测试：** `tests/client-chat.test.ts`；`tests/client-assembly.test.ts`；`tests/session-retain.test.ts`；`tests/session-binding-races.test.ts`；`tests/companion-sessions.test.ts`

## 行为

Factory 可用时用 `SessionProvider` 渲染 `conversation.content`，工作区走 `uiWorkspace.openWorkspace`，面板只留对话（FTR-079）。“问伴读”优先 `inputActions.insertQuote`，否则 `setDraft`（FTR-017），不可用退回内嵌。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `NativeCompanion` | `src/client/modules/companion/NativeCompanion.ts:NativeCompanion` | 渲染内嵌对话 |
| `createNativeChatBoundary` | `src/client/modules/companion/NativeCompanion.ts:createNativeChatBoundary` | Factory 失败后退回 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话与输入区 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 会话绑定、折叠兜底与调宽 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 插入引用或退回草稿 |

## 约束与失败行为

`main` 注册 `dsh-readpilot.companion` 子槽（`scope: session`），需 `SessionProvider`、`renderSlot`、工作区回调与会话引用，保留 facet。Factory 不可用/抛错退回折叠。折叠走 `prompt(..., 'queue')`。确认/选择只认发起绑定：换会话/卸载不解绑、不新建、不写错；选择与新建带映射预期，冲突按实际映射对账且可重试。窄屏为覆盖抽屉，切页与迟到响应见 [FTR-002](FTR-002-reading.md)。

## 验收与测试

- 内嵌渲染、保留 facet 与工作区选择（`native_companion_renders_embedded_conversation`、`companion_session_retains_conversation_facet`、`companion_slot_injects_workspace_selector`）。
- 缺 Factory/回调或抛错退回折叠（`native_companion_falls_back_without_factory`、`native_companion_falls_back_without_workspace_handler`、`companion_mode_uses_native_until_failure`）。
- 折叠只留文本（`fold_transcript_keeps_text`、`fold_transcript_skips_non_text`、`fold_transcript_skips_context_messages`）。
- 宽度 ≥360px，非法回退 420px（`clamp_chat_width_bounds`）。
- 新建优先 `read-only` 预设，否则回退 `sandbox/mode`（`companion_policy_prefers_permission_preset`、`companion_policy_sets_read_only_once`）。
- 缺失识别与旧确认丢弃（`missing_session_errors_need_structured_codes`、`missing_session_adapts_dsh_error_shapes`、`retain_unknown_session_keeps_live_session`、`retain_unknown_session_drops_dead_session`、`failed_session_check_keeps_the_binding`、`failed_session_bind_aborts_without_unbinding`、`missing_session_unbinds_and_forgets`、`companion_send_recreates_a_deleted_session_after_a_failed_prompt`）。
- 等待期间改选不覆盖绑定/输入（`stale_creation_keeps_the_new_selection`、`stale_success_keeps_the_new_draft`、`draft_and_quote_edited_during_the_send_survive_success`、`stale_selection_yields_to_the_session_created_by_send`）；过期/冲突不改宿主且不绑定（`stale_selection_does_not_commit_host_mapping_after_send_creates`、`conflicting_selection_is_not_bound_locally`）；冲突对账重试（`conflict_reconciles_mapping_and_retry_select_succeeds`）。
