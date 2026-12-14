# 伴读面板

- **ID：** FTR-005
- **名称：** 伴读面板
- **状态：** active
- **代码：** `src/client/modules/companion/NativeCompanion.ts`；`src/client/modules/companion/ChatPanel.ts`；`src/client/modules/companion/use-companion.ts`；`src/client/plugin.ts`；`src/client/modules/companion/ChatContent.ts`；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）
- **测试：** `tests/client-chat.test.ts`；`tests/client-assembly.test.ts`

## 行为

打开一本可读的书籍后，正文右侧出现“伴读”栏。已有伴读会话且宿主支持 Conversation Factory 时，用 `SessionProvider` 绑定并渲染 `conversation.content` 的 embedded occurrence：含工具卡、推理、审批、队列、模型、附件与 Composer，与 Chat 共用会话；工作区选择委托 `uiWorkspace.openWorkspace`。原生路径只保留会话引用与事件序号，折叠限 fallback。面板只留对话，其余从胶囊打开（FTR-079）；阅读器显示书名与章节。“问伴读”打开面板并插入引用：优先 `inputActions.insertQuote`，否则退回 `setDraft`，不自动发送、不重复书名/章节（上下文见 FTR-017）。原生不可用时退回内嵌输入框与引用卡片，助手正文用 MarkdownText。首次发送创建并保存映射，再切到原生会话。会话归档/删除/失效时清除映射并提示；发送发现失效重试一次，仍失败保留输入并报错。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `NativeCompanion` | `src/client/modules/companion/NativeCompanion.ts:NativeCompanion` | 在 SessionProvider 内渲染 embedded `conversation.content`，固定 Chat 视图 |
| `createNativeChatBoundary` | `src/client/modules/companion/NativeCompanion.ts:createNativeChatBoundary` | 捕获 Factory 渲染失败并退回折叠聊天 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话主体、内容面板覆盖层与输入区 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 会话绑定、折叠兜底、拖动调宽、新建会话后应用只读策略 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 插入引用卡片或退回草稿并聚焦输入框 |

## 约束与失败行为

`main` 面板注册声明 `dsh-readpilot.companion` 子槽（`scope: session`）；需具备 `SessionProvider`、`renderSlot`、工作区选择回调与会话引用。伴读引用保留 `conversation` facet 以持续组装。Factory 不可用或抛错时，`createNativeChatBoundary` 切回折叠：仅 `user/assistant` 文本块，跳过工具/推理/附件/审批；助手 Markdown 按基础子集。原生 Composer 处理发送/停止/排队/模型；折叠用 `session.prompt(..., 'queue')`。新建会话首次发送前调 `companionPolicy`：优先 `read-only` 预设，否则 `sandbox/mode`；已有会话、切换、重启不改权限。窄屏为覆盖正文抽屉；宽屏 360px 起、默认 420px，上限随视口放宽并记忆。无工作区时禁用输入并提示；切页返回恢复上次书/章节，仅回书库/关书显示书库。

## 验收与测试

- 正常路径：伴读子组件以 embedded 变体和固定 Chat 视图渲染 conversation.content，引用保留 conversation facet 并转发工作区选择（`native_companion_renders_embedded_conversation`、`companion_session_retains_conversation_facet`、`companion_slot_injects_workspace_selector`）。
- 边界：缺少 Factory 或工作区选择回调时退回折叠（`native_companion_falls_back_without_factory`、`native_companion_falls_back_without_workspace_handler`）。
- 正常路径：有 SessionProvider 与 renderSlot 时优先原生，Factory 缺失或抛错后切到折叠（`companion_mode_uses_native_until_failure`）。
- 正常路径：折叠仍只保留真实用户输入与助手文本（`fold_transcript_keeps_text`、`fold_transcript_skips_non_text`、`fold_transcript_skips_context_messages`）。
- 边界：宽度不小于 360px，上限随视口可用空间放宽，非法值回退 420px（`clamp_chat_width_bounds`）。
- 正常路径：新建伴读会话优先用完整 `read-only` 预设，旧 Host 回退到 `sandbox/mode`（`companion_policy_prefers_permission_preset`、`companion_policy_sets_read_only_once`）。
- 正常路径：切换页面后重新挂载阅读面板，仍恢复上次的书/章节画面（`reader_screen_cache_remembers_last_screen`）。
- 边界：归档/删除/未知会话错误可被识别，普通网络错误不误判（`missing_session_errors_are_detected`）。
