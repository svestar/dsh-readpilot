# 伴读对话切换

- **ID：** FTR-052
- **名称：** 伴读对话切换
- **状态：** active
- **代码：** `src/shared/contracts/companion.ts`（`CompanionSessionSummary`、`CompanionSessionList`、`SessionRecord`）；`src/host/modules/companion/service.ts`（`setCompanionSession`、`markSessionStarted`）；`src/host/modules/companion/session-list.ts`（`createCompanionSessionList`、`listCompanionSessions`）；`src/host/modules/companion/workspace-sessions.ts`（`createBlankSessionCleanup`）；`src/host/modules/companion/handlers.ts`（`createCompanionHandlers`）；`src/host/api.ts`（`companionSessions`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/companion/use-companion-sessions.ts`（`useCompanionSessions`、`createConversation`、`selectConversation`）；`src/client/modules/companion/use-new-conversation.ts`（`useNewConversation`）；`src/client/modules/companion/new-session-guard.ts`（`guardDshNewSession`）；`src/client/modules/companion/CompanionSessions.ts`（`CompanionSessions`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）
- **测试：** `tests/companion-sessions.test.ts`；`tests/session-title.test.ts`；`tests/open-path-slim.test.ts`；`tests/rpc-route.test.ts`

## 行为

“对话”页签显示当前对话与“新对话”；标题未就绪用 `《书名》· 伴读`。弹窗只列正式会话，显示标题、时间与绑定书。

列表由 `listCompanionSessions` 生成：读取工作区会话，排除归档、子智能体、side、无标题和 provisional 会话，按时间倒序最多 50 条并带绑定书。

绑定旧对话先校验 `sessionAlive` 并写 `sessions.json`；同一会话只属一本书，改绑会删其他书映射并返回 bookId。选择后释放旧引用、保留新会话、清空草稿；阅读上下文与只读策略由 `use-reading-progress` 和 `bindSession` 重新应用。切换运行中会话不停旧会话。

“新对话”只进入本地草稿，不创建 DSH 会话；首次发送时才在当前工作区创建会话、写 provisional 映射并绑定，`turn/start` 后转正。直接跳工作区没有正式会话时也创建 provisional 占位并绑定当前书，以保留首轮角色、阅读上下文和只读策略；占位不进入正式列表。启动、DSH 新建会话动作、创建新会话前都会归档并清除空白绑定。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `useCompanionSessions` | `src/client/modules/companion/use-companion-sessions.ts:useCompanionSessions` | 草稿、绑定与刷新 |

## 约束与失败行为

列表读取失败或缺少 `sessionQuery` 时返回空列表；当前正式绑定仍显示，provisional 不显示。无标题会话视为空白。绑定不存在的会话会 `retain` 失败，不写入映射；归档会话列表排除，绑定前由 `sessionAlive` 拦住。改绑只移映射，不复制历史；解绑后可再选。新建失败或工作区缺失弹窗报错；DSH 已建会话但 Host 绑定失败会留空会话，不自动删除。列表最多 50 条，不提供搜索和单条删除；空白会话没有手动清理入口，只由启动、DSH 新建会话、创建新会话自动清理。

## 验收与测试

- 正常：列表含工作区未归档、非子智能体、有标题的会话，按时间倒序并带绑定书（`companion_sessions_lists_workspace_sessions`、`companion_sessions_include_rewind_and_ordinary_forks`、`companion_sessions_ignore_unattached_library_sessions`）。
- 正常：新对话只建立本地草稿，不触发会话 RPC（`companion_new_conversation_is_a_local_draft`）。
- 边界：provisional 会话隐藏，首轮 `turn/start` 后转正（`provisional_session_is_hidden_and_promoted_on_first_turn`、`first_turn_promotes_a_provisional_book_session`）。
- 边界：DSH 新建会话前丢弃空白绑定，普通打开不受影响（`dsh_new_session_guard_discards_blank_books`、`dsh_new_session_guard_leaves_ordinary_open_workspace_alone`）；新会话仍在当前工作区创建（`companion_sessions_create_in_library_workspace`）。
- 正常：改绑会解除旧书映射并返回 bookId（`companion_session_bind_moves_previous_book`）；新会话命名为 `《书名》· 伴读`，空白书名回退“未命名书籍”（`companion_session_title_is_stable_and_identifies_book`）。
- 正常：自动清理归档空白绑定并解除映射，非空白保留（`cleanup_blank_companion_sessions_archives_and_unbinds`）。
