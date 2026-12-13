# 对话态引用卡片与上下文胶囊

- **ID：** FTR-079
- **名称：** 对话态引用卡片与上下文胶囊
- **状态：** active
- **代码：** `src/client/modules/companion/conversation-quote.ts`（`quotePrompt`）；`src/client/modules/companion/use-conversation-quote.ts`（`useConversationQuote`）；`src/client/modules/companion/ConversationQuote.ts`（`QuoteCard`）；`src/client/modules/companion/ConversationContext.ts`（`ConversationContext`）；`src/client/modules/companion/context-scope.ts`（`contextScopeCards`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/companion/ChatContent.ts`（`ChatCompose`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）
- **测试：** `tests/conversation-context.test.ts`；`tests/chat-panel.test.ts`；`tests/styles.test.ts`

## 行为

“问伴读”把引用记成待发送引用：原生 Composer 用 `inputActions.insertQuote` 插入，面板内输入框渲染可移除的引用卡片。

伴读面板只留对话：笔记、长笔记、记忆与角色从胶囊行开成覆盖层；三枚胶囊显示生效状态并一律高亮，整颗点击打开面板，面板顶部一行“作用范围”默认折叠，齿轮开设置抽屉。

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
| `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 原生或退回 |

## 约束与失败行为

不新增 RPC、数据格式或工具 schema；状态未加载时胶囊占位、配置卡禁用。笔记、记忆、角色面板叠在对话上，用按浅深主题固定的 `--rp-sheet-bg` 不透明底色，自定义背景主题下不露出下层对话。

三枚胶囊只显示生效结果：笔记开关、记忆四态、角色来源（默认 / 全局 / 本书），空卡也显示默认角色。设置只管全局默认，面板顶部管本书覆盖（见 FTR-061）；面板默认折叠无边框，笔记与角色只改本书；记忆默认“跟随全局”只读显示组合，切“自定义”才展开“全局记忆 / 本书记忆”两行，只作用于本书、不动全局开关，四态为“全局 + 本书 / 仅全局 / 仅本书 / 全部关闭”，折叠行只显示状态，跳设置不关面板。原生不可用退回 `setDraft`；空白选区不产生引用；换书或发送后清空。

## 验收与测试

- 笔记与角色只改本书、全局只读（`context_scope_in_panel_only_changes_the_book`）。
- 记忆默认跟随全局，自定义才展开两行开关（`memory_scope_follows_global_by_default`、`memory_scope_custom_shows_two_switches`）。
- 角色胶囊只显示来源，两卡都为空也不显示“未设置”（`role_capsule_only_shows_a_role_source`）。
- 整颗胶囊打开对应面板、一律高亮，记忆显示四态（`context_capsules_open_their_own_panel`）。
- 未加载时显示占位且仍可点（`context_capsules_show_placeholder_until_state_loads`）。
- 面板只显示自己的配置卡（`chat_panel_shows_context_scope_for_the_open_panel`）。
- 引用块排在问题前（`quote_prompt_puts_quote_block_before_question`）。
- 引用可附加与清空（`quote_store_attaches_clears_and_notifies`）。
- 引用卡片可移除（`quote_card_removes_pending_quote`）。
- 输入区带引用卡片（`chat_compose_shows_quote_card_and_sends_quote_only`）。
- 面板以覆盖层出现（`chat_panel_keeps_conversation_and_opens_panel_sheet`）。
- 边界：固定不透明底色，自定义背景主题下不露出下层对话（`sheets_use_a_solid_background`）。
- 笔记面板切换页签（`chat_panel_notes_sheet_switches_between_marks_and_long_notes`）。
- 原生不可用时退回卡片（`ask_companion_inserts_native_quote_or_attaches_card`）。
