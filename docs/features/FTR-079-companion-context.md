# 对话态引用卡片与上下文胶囊

- **ID：** FTR-079
- **名称：** 对话态引用卡片与上下文胶囊
- **状态：** active
- **代码：** `src/client/modules/companion/conversation-quote.ts`（`quotePrompt`）；`src/client/modules/companion/use-conversation-quote.ts`（`useConversationQuote`）；`src/client/modules/companion/ConversationQuote.ts`（`QuoteCard`）；`src/client/modules/companion/ConversationContext.ts`（`ConversationContext`）；`src/client/modules/companion/use-role.ts`（`useRole`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/companion/ChatContent.ts`（`ChatCompose`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）
- **测试：** `tests/conversation-context.test.ts`

## 行为

“问伴读”把引用记成待发送引用：原生 Composer 用 `inputActions.insertQuote` 插入宿主引用卡片，面板内输入框渲染可移除的引用卡片。

伴读面板只留对话：笔记、长笔记、记忆与角色从胶囊行打开成覆盖层。三枚胶囊显示生效状态，点击就地开关，箭头打开面板，行尾齿轮打开设置抽屉。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `quotePrompt` | `src/client/modules/companion/conversation-quote.ts:quotePrompt` | 待发送引用 |
| `useConversationQuote` | `src/client/modules/companion/use-conversation-quote.ts:useConversationQuote` | 输入区订阅引用 |
| `QuoteCard` | `src/client/modules/companion/ConversationQuote.ts:QuoteCard` | 引用卡片与移除 |
| `ConversationContext` | `src/client/modules/companion/ConversationContext.ts:ConversationContext` | 胶囊、就地开关、面板入口与齿轮 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话与覆盖层 |
| `ChatCompose` | `src/client/modules/companion/ChatContent.ts:ChatCompose` | 只发引用 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 发送与换书清空 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 原生或退回卡片 |

## 约束与失败行为

不新增 RPC、数据格式或工具 schema：笔记走 `setNoteContextState`，记忆走 `memory.setMode` 与 `memory.setBook`，角色走 `role.setEnabled` 与 `role.setBookEnabled`。胶囊显示生效状态，角色按生效来源；未加载时占位并禁用。

记忆与角色关闭时同时关全局与本书开关；记忆再开启回到全局开启且本书卡跟随全局；角色再开启恢复关闭前生效的来源，无记录时优先有内容的本书卡，全局卡为空也用本书卡，两卡都为空仍回落默认。原生 Composer 不在 plain 阶段时退回 `setDraft`；空白选区不产生引用；换书与发送成功后清空。样式只复用既有 `--rp-*` 与宿主令牌。

## 验收与测试

- 胶囊就地开关（`context_capsules_toggle_notes_memory_and_role_in_place`）。
- 记忆全关再开启回到完整生效（`memory_capsule_turning_on_restores_full_context_after_full_off`）。
- 角色关闭后再开启恢复原来源（`role_capsule_turning_on_restores_the_source_it_closed_from`）。
- 全局卡为空时开启改用本书卡（`role_capsule_turning_on_falls_back_to_a_card_with_content`）。
- 胶囊箭头打开面板（`context_capsules_open_their_own_panel`）。
- 未加载时禁用并占位（`context_capsules_stay_disabled_until_state_loads`）。
- 引用块排在问题前（`quote_prompt_puts_quote_block_before_question`）。
- 引用可附加与清空（`quote_store_attaches_clears_and_notifies`）。
- 引用卡片可移除（`quote_card_removes_pending_quote`）。
- 输入区带引用卡片（`chat_compose_shows_quote_card_and_sends_quote_only`）。
- 面板以覆盖层出现（`chat_panel_keeps_conversation_and_opens_panel_sheet`）。
- 笔记面板切换页签（`chat_panel_notes_sheet_switches_between_marks_and_long_notes`）。
- 原生不可用时退回卡片（`ask_companion_inserts_native_quote_or_attaches_card`）。
