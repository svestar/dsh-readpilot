# 对话收藏

- **ID：** FTR-051
- **名称：** 对话收藏
- **状态：** active
- **代码：** `src/host/modules/notes/favorite.ts`（`findFavoriteTurn`、`renderFavoriteNote`、`createFavoriteHandler`）；`src/host/modules/notes/service.ts`（`favoriteConversation`）；`src/host/api.ts`（`favoriteConversation`）；`src/shared/contracts/notes.ts`（`NOTES_ENDPOINTS.favoriteConversation`）；`src/client/modules/companion/ConversationFavorite.ts`（`ConversationFavorite`）；`src/client/modules/companion/register-conversation-favorite.ts`（`registerConversationFavorite`）；`src/client/plugin.ts`（`apply`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/conversation-favorite.test.ts`

## 行为

每条完成回答的动作行在会话绑书时显示。长对话多行共享查询（30s 过期），未绑定/失败不缓存，并发合并；解绑/改绑清空缓存通知全部；`not-reading-session` 仅失效并通知该会话。

点击后 Host 用 `sessionQuery.readSession` 读会话日志，按 `messageId` 定位助手消息并回溯同 turn 用户消息，拼成**主题长笔记**。笔记标题为 `对话收藏 YYYY-MM-DD HH-mm`，正文含来源引用、`## 我的问题` 与 `## 伴读回答`；回答按原文 markdown 保存不改写。

笔记写入书库 `notes/`，不经草稿确认；创建后若笔记上下文开启立即重建，之后在“长笔记”页可编辑/看历史/导出/删除，参与笔记上下文索引与 3000 字预算；正文按 id 读。

收藏不改会话、不调模型；每次点击新建笔记，不去重。保存后按钮变“已收藏”，刷新可再点。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`findFavoriteTurn`|`src/host/modules/notes/favorite.ts:findFavoriteTurn`|配对同轮问答|
|`renderFavoriteNote`|`src/host/modules/notes/favorite.ts:renderFavoriteNote`|生成标题与正文|
|`createFavoriteHandler`|`src/host/modules/notes/favorite.ts:createFavoriteHandler`|校验并落盘长笔记|
|`favoriteConversation`|`src/host/api.ts:favoriteConversation`|RPC 门面|
|`ConversationFavorite`|`src/client/modules/companion/ConversationFavorite.ts:ConversationFavorite`|动作行按钮与归属状态|
|`registerConversationFavorite`|`src/client/modules/companion/register-conversation-favorite.ts:registerConversationFavorite`|注册动作行槽位|
|`LongNotes`|`src/client/modules/notes/LongNotesView.ts:LongNotes`|长笔记列表|

## 约束与失败行为

- 会话未绑定书籍：`not-reading-session`；按钮隐藏。成功查询跨行共享并 30s 过期；未绑定、失败不缓存；并发合并一次 `sessionBook`；绑定变更失效并通知重查。
- 消息不在会话日志：`message-not-found`；回答无文本块：`favorite-empty`。
- 会话已不存在：`session-not-found`。
- Host 缺 `sessionQuery`：`favorite-unavailable`。
- 书库未配置/写入失败：沿用 `no-library`、`note-conflict` 等错误码。
- 正文只取 `text` 块；图片/文件/工具调用/推理不入笔记；用户消息只取 `source.kind === 'user'`。
- 标题只用于文件名与列表，不截断正文；文件名由 `sanitizeTitle`/`uniqueFileName` 处理。

## 验收与测试

- 配对/时间（`conversation_favorite_pairs_question_and_answer`）；未知消息/空回答（`conversation_favorite_rejects_missing_message`）、（`conversation_favorite_rejects_empty_answer`）。
- 正文/建笔记（`conversation_favorite_renders_topic_note`）、（`conversation_favorite_handler_creates_long_note`）；非书籍会话（`conversation_favorite_requires_reading_session`）。
- 缓存/失效（`conversation_favorite_retries_after_unbound_lookup`）、（`conversation_favorite_retries_after_failed_lookup`）、（`conversation_favorite_refreshes_after_binding_change`）、（`conversation_favorite_expires_cached_lookup`）、（`conversation_favorite_clears_cache_when_binding_is_gone`）、（`conversation_favorite_invalidates_only_affected_session`）；并发/多行（`conversation_favorite_deduplicates_concurrent_lookups`）、（`conversation_favorite_shares_cached_lookup_across_rows`）。
