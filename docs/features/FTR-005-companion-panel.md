# 伴读面板

- **ID：** FTR-005
- **名称：** 伴读面板
- **状态：** active
- **代码：** `src/client/modules/companion/NativeCompanion.ts`；`src/client/modules/companion/ChatPanel.ts`；`src/client/modules/companion/use-companion.ts`；`src/client/modules/companion/session-events.ts`（`subscribeSessionEvents`）；`src/client/plugin.ts`；`src/client/modules/companion/ChatContent.ts`；`src/client/modules/reader/use-reader-composer.ts`
- **测试：** `tests/client-chat.test.ts`；`tests/client-assembly.test.ts`；`tests/session-retain.test.ts`

## 行为

有 Factory 时用 `SessionProvider` 绑定并渲染 embedded `conversation.content`，与 Chat 共用会话，工作区委托 `uiWorkspace.openWorkspace`。面板只留对话，其余从胶囊打开（FTR-079）。“问伴读”优先 `inputActions.insertQuote`，否则 `setDraft`（FTR-017）；不可用退回内嵌输入。retain 的 `unknown session` 需 `sessionAlive` 复核 `alive=false` 才解绑，否则报加载失败。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `NativeCompanion` | `src/client/modules/companion/NativeCompanion.ts:NativeCompanion` | 渲染 embedded 对话 |
| `createNativeChatBoundary` | `src/client/modules/companion/NativeCompanion.ts:createNativeChatBoundary` | 捕获 Factory 失败后退回 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话、覆盖层、输入区 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 会话绑定、折叠兜底与调宽 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 插入引用或退回草稿 |

## 约束与失败行为

`main` 注册 `dsh-readpilot.companion` 子槽（`scope: session`），需 `SessionProvider`、`renderSlot`、工作区选择回调与会话引用，保留 `conversation` facet。Factory 不可用或抛错时切回折叠，只留 `user/assistant`。原生 Composer 处理发送/停止/排队，折叠用 `session.prompt(..., 'queue')`。确认与错误只落在发起时的绑定与实例：换会话或卸载后旧确认不解绑、不新建、不写错误。窄屏为覆盖抽屉，切页与迟到响应见 [FTR-002](FTR-002-reading.md)。

## 验收与测试

- 正常路径：子组件以 embedded 变体渲染 conversation.content，保留 facet、转发工作区选择（`native_companion_renders_embedded_conversation`、`companion_session_retains_conversation_facet`、`companion_slot_injects_workspace_selector`）。
- 边界：缺 Factory、工作区选择回调或原生渲染抛错时退回折叠（`native_companion_falls_back_without_factory`、`native_companion_falls_back_without_workspace_handler`、`companion_mode_uses_native_until_failure`）。
- 正常路径：折叠只留用户与助手文本（`fold_transcript_keeps_text`、`fold_transcript_skips_non_text`、`fold_transcript_skips_context_messages`）。
- 边界：宽度不小于 360px，非法回退 420px（`clamp_chat_width_bounds`）。
- 正常路径：新建会话优先 `read-only` 预设，旧 Host 回退 `sandbox/mode`（`companion_policy_prefers_permission_preset`、`companion_policy_sets_read_only_once`）。
- 边界：缺失会话按结构化码或 retain 的 `unknown session` 识别（配置错误不算），后者需 `sessionAlive` 复核：alive 保留映射并报加载失败，`alive=false` 才解绑；检查抛错或绑定为空保留映射；发送失效新建会话重试，不 bind 旧 id；复用与卸载后的旧确认同样丢弃（`missing_session_errors_need_structured_codes`、`missing_session_adapts_dsh_error_shapes`、`retain_unknown_session_keeps_live_session`、`retain_unknown_session_drops_dead_session`、`failed_session_check_keeps_the_binding`、`failed_session_bind_aborts_without_unbinding`、`missing_session_unbinds_and_forgets`、`companion_send_recreates_a_deleted_session_after_a_failed_prompt`、`unmounted_instance_confirmation_does_not_touch_the_new_mount`）。
