# 伴读面板

- **ID：** FTR-005
- **名称：** 伴读面板
- **状态：** active
- **代码：** `src/client/modules/companion/NativeCompanion.ts`；`src/client/modules/companion/ChatPanel.ts`；`src/client/modules/companion/use-companion.ts`；`src/client/plugin.ts`；`src/client/modules/companion/ChatContent.ts`；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）
- **测试：** `tests/client-chat.test.ts`；`tests/client-assembly.test.ts`

## 行为

打开书籍后出现伴读栏。宿主支持 Conversation Factory 时用 `SessionProvider` 绑定并渲染 embedded `conversation.content`（工具卡、推理、审批、队列、模型、附件、Composer），与 Chat 共用会话；工作区选择委托 `uiWorkspace.openWorkspace`。原生路径只保留会话引用与事件序号，折叠限 fallback。面板只留对话，其余从胶囊打开（FTR-079）。“问伴读”优先 `inputActions.insertQuote`，否则 `setDraft`，不自动发送（FTR-017）。不可用时退回内嵌输入与引用卡片，正文用 MarkdownText。首次发送创建映射并切原生会话。确认失效才清除映射并提示；检查或绑定失败保留映射与输入，可重试；发送发现失效重试一次，仍失败报错。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `NativeCompanion` | `src/client/modules/companion/NativeCompanion.ts:NativeCompanion` | 在 SessionProvider 内渲染 embedded 对话，固定 Chat 视图 |
| `createNativeChatBoundary` | `src/client/modules/companion/NativeCompanion.ts:createNativeChatBoundary` | 捕获 Factory 失败后退回折叠 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话主体、内容面板覆盖层与输入区 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 会话绑定、折叠兜底、拖动调宽、新建会话后应用只读策略 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 插入引用卡片或退回草稿并聚焦输入框 |

## 约束与失败行为

`main` 面板注册声明 `dsh-readpilot.companion` 子槽（`scope: session`），需 `SessionProvider`、`renderSlot`、工作区选择回调与会话引用；引用保留 `conversation` facet。Factory 不可用或抛错时 `createNativeChatBoundary` 切回折叠：只留 `user/assistant` 文本块，跳过工具/推理/附件/审批。原生 Composer 处理发送/停止/排队；折叠用 `session.prompt(..., 'queue')`。新建会话首次发送前调 `companionPolicy`：优先 `read-only` 预设，否则 `sandbox/mode`。复用会话只在 `sessionAlive` 返回 `alive=false` 时解绑新建；检查抛错或绑定为空都中止并保留绑定。窄屏为覆盖抽屉；宽屏 360px 起、默认 420px，上限随视口放宽；无工作区时禁用输入。切页恢复上次书/章节。

## 验收与测试

- 正常路径：伴读子组件以 embedded 变体与固定 Chat 视图渲染 conversation.content，引用保留 conversation facet 并转发工作区选择（`native_companion_renders_embedded_conversation`、`companion_session_retains_conversation_facet`、`companion_slot_injects_workspace_selector`）。
- 边界：缺 Factory 或工作区选择回调时退回折叠（`native_companion_falls_back_without_factory`、`native_companion_falls_back_without_workspace_handler`）。
- 正常路径：有 SessionProvider 与 renderSlot 时优先原生，Factory 抛错后切折叠（`companion_mode_uses_native_until_failure`）。
- 正常路径：折叠只保留用户输入与助手文本（`fold_transcript_keeps_text`、`fold_transcript_skips_non_text`、`fold_transcript_skips_context_messages`）。
- 边界：宽度不小于 360px，上限随视口放宽，非法值回退 420px（`clamp_chat_width_bounds`）。
- 正常路径：新建会话优先完整 `read-only` 预设，旧 Host 回退 `sandbox/mode`（`companion_policy_prefers_permission_preset`、`companion_policy_sets_read_only_once`）。
- 边界：仅结构化 `session-not-found` 码视为缺失，消息文本不参与判断（`missing_session_errors_need_structured_codes`）。
- 边界：检查抛错或绑定为空时中止并保留映射；明确 `alive=false` 才解绑重建（`failed_session_check_keeps_the_binding`、`failed_session_bind_aborts_without_unbinding`、`missing_session_unbinds_and_forgets`）。
