# 对话态引用卡片与上下文胶囊

- **ID：** FTR-079
- **名称：** 对话态引用卡片与上下文胶囊
- **状态：** active
- **代码：** `src/client/modules/companion/conversation-quote.ts`（`quotePrompt`）；`src/client/modules/companion/use-conversation-quote.ts`（`useConversationQuote`）；`src/client/modules/companion/ConversationQuote.ts`（`QuoteCard`）；`src/client/modules/companion/ConversationContext.ts`（`ConversationContext`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/companion/ChatContent.ts`（`ChatCompose`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）
- **测试：** `tests/conversation-context.test.ts`

## 行为

“问伴读”不再把引用作为 `> ` 文本写进草稿，而是记成待发送引用：原生 Composer 用 `inputActions.insertQuote` 插入宿主引用卡片，面板内输入框在输入区上方渲染带移除按钮的引用卡片。两条路径都能在发送前移除引用；发送时引用块排在问题前面，只有引用也能发送。

伴读面板只留对话：面板头不再有标签栏，笔记、长笔记、记忆与角色从胶囊行打开成覆盖层，关闭后回到对话。三枚胶囊（笔记上下文、记忆、角色）显示生效状态，点击就地开关，箭头打开对应面板，行尾齿轮打开伴读设置；笔记面板内可在批注与长笔记之间切换。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `quotePrompt` / `attachQuote` | `src/client/modules/companion/conversation-quote.ts:quotePrompt` | 待发送引用的发布、清理与发送拼接 |
| `useConversationQuote` | `src/client/modules/companion/use-conversation-quote.ts:useConversationQuote` | 输入区订阅待发送引用 |
| `QuoteCard` | `src/client/modules/companion/ConversationQuote.ts:QuoteCard` | 引用卡片与移除按钮 |
| `ConversationContext` | `src/client/modules/companion/ConversationContext.ts:ConversationContext` | 胶囊、就地开关、面板入口与齿轮 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 对话主体与面板覆盖层 |
| `ChatCompose` | `src/client/modules/companion/ChatContent.ts:ChatCompose` | 引用卡片与只发引用 |
| `useCompanion` | `src/client/modules/companion/use-companion.ts:useCompanion` | 发送带引用、成功与换书清空 |
| `askCompanion` | `src/client/modules/reader/use-reader-composer.ts:askCompanion` | 插入原生引用或退回卡片 |

## 约束与失败行为

不新增 RPC、数据格式或工具 schema：笔记走 `setNoteContextState`，记忆走 `memory.setMode` 与 `memory.setBook`，角色走 `role.setEnabled` 与 `role.setBookEnabled`。胶囊显示生效状态而非开关本身：记忆区分开、仅读者卡与关，角色按生效来源；未加载时显示占位并禁用开关。

记忆与角色的关闭要同时关全局与本书开关；角色卡为空时打开开关不改变生效来源，需在角色面板写卡。原生 Composer 不在 plain 阶段或不允许引用时退回 `setDraft`。空白选区不产生引用；换书、回到书库与发送成功后清空，发送失败保留。内容面板不卸载原生对话。样式只复用既有 `--rp-*` 与宿主令牌。

## 验收与测试

- 正常路径：胶囊就地开关并调用 setter（`context_capsules_toggle_notes_memory_and_role_in_place`）。
- 正常路径：胶囊箭头打开对应面板（`context_capsules_open_their_own_panel`）。
- 边界：未加载时胶囊禁用并显示占位（`context_capsules_stay_disabled_until_state_loads`）。
- 正常路径：引用块拼在问题前面，无引用只发问题（`quote_prompt_puts_quote_block_before_question`）。
- 正常路径：引用可附加、清空并通知订阅者（`quote_store_attaches_clears_and_notifies`）。
- 正常路径：引用卡片展示引用并可移除（`quote_card_removes_pending_quote`）。
- 正常路径：输入区带引用卡片并可只发引用（`chat_compose_shows_quote_card_and_sends_quote_only`）。
- 正常路径：面板没有标签栏，内容面板以覆盖层出现（`chat_panel_keeps_conversation_and_opens_panel_sheet`）。
- 正常路径：笔记面板可在批注与长笔记之间切换（`chat_panel_notes_sheet_switches_between_marks_and_long_notes`）。
- 正常路径：原生插入引用卡片，原生不可用时退回面板内卡片（`ask_companion_inserts_native_quote_or_attaches_card`）。
