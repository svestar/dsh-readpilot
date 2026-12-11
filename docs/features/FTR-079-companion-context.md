# 对话态引用卡片与上下文胶囊

- **ID：** FTR-079
- **名称：** 对话态引用卡片与上下文胶囊
- **状态：** active
- **代码：** `src/client/modules/companion/conversation-quote.ts`（`quotePrompt`）；`src/client/modules/companion/use-conversation-quote.ts`（`useConversationQuote`）；`src/client/modules/companion/ConversationQuote.ts`（`QuoteCard`）；`src/client/modules/companion/ConversationContext.ts`（`ConversationContext`）；`src/client/modules/companion/context-scope.ts`（`contextScopeCards`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/companion/ChatContent.ts`（`ChatCompose`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）
- **测试：** `tests/conversation-context.test.ts`；`tests/chat-panel.test.ts`

## 行为

“问伴读”把引用记成待发送引用：原生 Composer 用 `inputActions.insertQuote` 插入，面板内输入框渲染可移除的引用卡片。

伴读面板只留对话：笔记、长笔记、记忆与角色从胶囊行开成覆盖层；三枚胶囊显示生效状态，整颗点击打开面板，面板顶部是完整配置卡，齿轮开设置抽屉。

## 接口与代码映射

| 位置 | 职责 |
|---|---|
| `src/client/modules/companion/conversation-quote.ts:quotePrompt` | 待发送引用 |
| `src/client/modules/companion/use-conversation-quote.ts:useConversationQuote` | 订阅引用 |
| `src/client/modules/companion/ConversationQuote.ts:QuoteCard` | 引用卡片 |
| `src/client/modules/companion/ConversationContext.ts:ConversationContext` | 胶囊与入口 |
| `src/client/modules/companion/context-scope.ts:contextScopeCards` | 面板顶部配置卡 |
| `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话与覆盖层 |
| `src/client/modules/companion/ChatContent.ts:ChatCompose` | 只发引用 |
| `src/client/modules/companion/use-companion.ts:useCompanion` | 发送与清空 |
| `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 原生或退回 |

## 约束与失败行为

不新增 RPC、数据格式或工具 schema；状态未加载时胶囊显示占位、开关禁用。

记忆与角色开关要同时关全局与本书；记忆再开启回到全局开启且本书卡跟随全局；角色再开启恢复关闭前来源，无记录或全局卡为空时改用有内容的本书卡。两卡都为空时开关禁用，胶囊显示未设置但仍能打开。原生不可用时退回 `setDraft`；空白选区不产生引用；换书或发送后清空。

## 验收与测试

- 面板顶部配置卡切换开关、全局与本书（`context_scopes_configure_switch_global_and_book_in_panel`）。
- 记忆全关再开启（`memory_switch_turning_on_restores_full_context_after_full_off`）。
- 角色关闭后再开启恢复原来源（`role_switch_turning_on_restores_the_source_it_closed_from`）。
- 全局卡为空时开启改用本书卡（`role_switch_turning_on_falls_back_to_a_card_with_content`）。
- 两卡都为空时开关禁用、胶囊仍可打开（`role_switch_is_locked_when_both_cards_are_empty`）。
- 有内容的卡开关仍可用（`role_switch_stays_enabled_when_a_card_has_content`）。
- 整颗胶囊打开对应面板（`context_capsules_open_their_own_panel`）。
- 未加载时显示占位且仍可点（`context_capsules_show_placeholder_until_state_loads`）。
- 面板只显示自己的配置卡（`chat_panel_shows_context_scope_for_the_open_panel`）。
- 引用块排在问题前（`quote_prompt_puts_quote_block_before_question`）。
- 引用可附加与清空（`quote_store_attaches_clears_and_notifies`）。
- 引用卡片可移除（`quote_card_removes_pending_quote`）。
- 输入区带引用卡片（`chat_compose_shows_quote_card_and_sends_quote_only`）。
- 面板以覆盖层出现（`chat_panel_keeps_conversation_and_opens_panel_sheet`）。
- 笔记面板切换页签（`chat_panel_notes_sheet_switches_between_marks_and_long_notes`）。
- 原生不可用时退回卡片（`ask_companion_inserts_native_quote_or_attaches_card`）。
