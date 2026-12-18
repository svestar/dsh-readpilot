# 伴读对话切换

- **ID：** FTR-052
- **名称：** 伴读对话切换
- **状态：** active
- **代码：** `src/shared/contracts/companion.ts`（`CompanionSessionSummary`、`CompanionSessionList`、`SessionRecord`）；`src/host/modules/companion/service.ts`（`setCompanionSession`、`markSessionStarted`）；`src/host/modules/companion/session-list.ts`（`createCompanionSessionList`、`listCompanionSessions`）；`src/host/modules/companion/workspace-sessions.ts`（`createBlankSessionCleanup`）；`src/host/modules/companion/handlers.ts`（`createCompanionHandlers`）；`src/host/api.ts`（`companionSessions`）；`src/client/modules/companion/use-companion.ts`（`useCompanion`）；`src/client/modules/companion/use-companion-sessions.ts`（`useCompanionSessions`、`createConversation`、`selectConversation`）；`src/client/modules/companion/use-new-conversation.ts`（`useNewConversation`）；`src/client/modules/companion/new-session-guard.ts`（`guardDshNewSession`）；`src/client/modules/companion/CompanionSessions.ts`（`CompanionSessions`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）
- **测试：** `tests/companion-sessions.test.ts`；`tests/session-title.test.ts`；`tests/open-path-slim.test.ts`；`tests/rpc-route.test.ts`

## 行为

“对话”页签显示当前对话与“新对话”，弹窗只列正式会话。

列表由 `listCompanionSessions` 生成：取工作区会话，排除归档、子智能体、side、无标题与 provisional，倒序最多 50 条带绑定书。

绑定旧对话先校验 `sessionAlive` 并写 `sessions.json`；会话只属一书，改绑删旧书映射并返回 bookId。选择后 `bindSession` 成功才写映射、清旧账与草稿，失败不残留；阅读上下文与只读策略由 `use-reading-progress`、`bindSession` 应用。切换运行中会话不停旧会话。

“新对话”只进本地草稿，不建 DSH 会话；首次发送才在当前工作区建会话、写 provisional 映射并绑定，`turn/start` 后转正。直接跳工作区无会话时也建 provisional 占位绑定当前书，保留首轮角色、上下文与只读策略；不进正式列表。启动、DSH 新建会话动作、创建新会话前都归档并清空白绑定。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `useCompanionSessions` | `src/client/modules/companion/use-companion-sessions.ts:useCompanionSessions` | 草稿、绑定与刷新 |

## 约束与失败行为

读取失败或缺 `sessionQuery` 返回空；正式绑定仍显示，provisional 不显示。绑定不存在的会话 `retain` 失败不写映射；归档会话排除，绑定前由 `sessionAlive` 拦。改绑只移映射不复制历史；解绑可再选。新建失败或缺工作区报错；DSH 已建会话但 Host 绑定失败留空会话。换书或开关面板清空列表并让在途请求失效，失败清空。列表最多 50 条，无搜索删除；空白会话只由启动、DSH 新建或创建新会话自动清理。

## 验收与测试

- 正常：列表含未归档、非子智能体、有标题会话，按时间倒序并带绑定书（`companion_sessions_lists_workspace_sessions`、`companion_sessions_include_rewind_and_ordinary_forks`、`companion_sessions_ignore_unattached_library_sessions`）。
- 正常：新对话只建本地草稿，不触发会话 RPC（`companion_new_conversation_is_a_local_draft`）。
- 边界：provisional 会话隐藏，首轮 `turn/start` 后转正（`provisional_session_is_hidden_and_promoted_on_first_turn`、`first_turn_promotes_a_provisional_book_session`）。
- 边界：DSH 新建前丢弃空白绑定，普通打开不受影响（`dsh_new_session_guard_discards_blank_books`、`dsh_new_session_guard_leaves_ordinary_open_workspace_alone`）；新会话在当前工作区（`companion_sessions_create_in_library_workspace`）。
- 正常：改绑解除旧书映射并返回 bookId（`companion_session_bind_moves_previous_book`）；新会话命名与空白书名回退见标题功能（`companion_session_title_is_stable_and_identifies_book`）；自动清理空白绑定（`cleanup_blank_companion_sessions_archives_and_unbinds`）。
- 边界：切书/失败清空列表，绑定成功才写映射（`companion_sessions_clear_on_book_switch_and_failed_refresh`、`select_conversation_writes_mapping_only_after_bind_succeeds`）。
