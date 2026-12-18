# 对话收藏

- **ID：** FTR-051
- **名称：** 对话收藏
- **状态：** active
- **代码：** `src/host/modules/notes/favorite.ts`（`findFavoriteTurn`、`renderFavoriteNote`、`createFavoriteHandler`）；`src/host/modules/notes/service.ts`（`favoriteConversation`）；`src/host/api.ts`（`favoriteConversation`）；`src/shared/contracts/notes.ts`（`NOTES_ENDPOINTS.favoriteConversation`）；`src/client/modules/companion/ConversationFavorite.ts`（`ConversationFavorite`）；`src/client/modules/companion/register-conversation-favorite.ts`（`registerConversationFavorite`）；`src/client/plugin.ts`（`apply`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/conversation-favorite.test.ts`

## 行为

每条已完成的助手回答在动作行多“收藏”按钮；仅当前 DSH 会话绑定到书时出现。绑定解绑/改绑后，重挂载的按钮按最新绑定显示或隐藏。

点击后 Host 用 `sessionQuery.readSession` 读会话日志，按 `messageId` 定位助手消息并回溯同 turn 用户消息，拼成**主题长笔记**。笔记标题为 `对话收藏 YYYY-MM-DD HH-mm`，正文含来源引用、`## 我的问题` 与 `## 伴读回答`；回答按原文 markdown 保存不改写。

笔记直接写入书库 `notes/`，不经草稿确认。创建后若笔记上下文开关开启会立即重建；之后出现在“长笔记”页，可编辑、看历史、导出、删除，参与笔记上下文索引与 3000 字预算；正文按 id 读取。

收藏不新建/修改会话、不调用模型；每次点击新建笔记，不去重。保存后按钮变“已收藏”，刷新后可再点。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `findFavoriteTurn` | `src/host/modules/notes/favorite.ts:findFavoriteTurn` | 配对同轮助手回答与用户输入 |
| `renderFavoriteNote` | `src/host/modules/notes/favorite.ts:renderFavoriteNote` | 生成标题与来源、问答正文 |
| `createFavoriteHandler` | `src/host/modules/notes/favorite.ts:createFavoriteHandler` | 校验 ID、读写会话并落盘长笔记 |
| `favoriteConversation` | `src/host/api.ts:favoriteConversation` | RPC 门面 |
| `ConversationFavorite` | `src/client/modules/companion/ConversationFavorite.ts:ConversationFavorite` | 动作行按钮、归属检查与保存状态 |
| `registerConversationFavorite` | `src/client/modules/companion/register-conversation-favorite.ts:registerConversationFavorite` | 注册 `conversation.chat.assistant-actions` |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 复用长笔记列表与预览 |

## 约束与失败行为

- 会话未绑定书籍：`not-reading-session`；按钮隐藏。绑定结果不跨挂载缓存：未绑定、失败或成功都重挂载重查 `sessionBook`；同会话并发挂载合并为一次查询。
- 消息不在会话日志：`message-not-found`；回答无文本块：`favorite-empty`。
- 会话已不存在：`session-not-found`。
- Host 缺少 `sessionQuery`：`favorite-unavailable`。
- 书库未配置/写入失败：沿用 `no-library`、`note-conflict` 等错误码。
- 正文只取 `text` 块；图片/文件/工具调用/推理不入笔记；用户消息只取 `source.kind === 'user'`。
- 标题只用于文件名与列表，不截断正文；文件名由 `sanitizeTitle`/`uniqueFileName` 处理。

## 验收与测试

- 同轮问题/回答配对，时间取助手消息时间（`conversation_favorite_pairs_question_and_answer`）。
- 未知消息/空回答分别报 `message-not-found`、`favorite-empty`（`conversation_favorite_rejects_missing_message`、`conversation_favorite_rejects_empty_answer`）。
- 标题/来源/问题/回答入正文（`conversation_favorite_renders_topic_note`）。
- Handler 以 `topic` 建长笔记并刷新上下文（`conversation_favorite_handler_creates_long_note`）。
- 非书籍会话拒绝（`conversation_favorite_requires_reading_session`）。
- 未绑定/失败/成功都不跨挂载缓存，重挂载重查；解绑/改绑后按最新绑定隐藏或恢复（`conversation_favorite_retries_after_unbound_lookup`、`conversation_favorite_retries_after_failed_lookup`、`conversation_favorite_refreshes_after_binding_change`）。
- 并发挂载只查询一次（`conversation_favorite_deduplicates_concurrent_lookups`）。
