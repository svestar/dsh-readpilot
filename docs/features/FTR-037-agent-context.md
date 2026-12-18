# Agent 阅读上下文

- **ID：** FTR-037
- **名称：** Agent 阅读上下文
- **状态：** active
- **代码：** `src/host/register-tools.ts`（`registerTools`）；`src/host/api.ts`（`toolContext`、`syncCompanionContexts`、`setCompanionContext`）；`src/host/modules/prompt/context-budget.ts`（`assembleReaderContexts`、`CONTEXT_BUDGET`）；`src/host/modules/companion/prompt-contexts.ts`（`registerPromptContexts`）；`src/host/modules/companion/context.ts`（`buildCompanionContext`、`buildReaderGuard`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/host/modules/companion/service.ts`（`ensureSessionReading`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/reader-context.test.ts`

## 行为

阅读工具在 Host 全局注册，工作区与伴读对话共用一套工具。带 `book` 参数的工具直接按参数工作，不依赖当前界面。

`reader_context` 省略 `book` 时优先取当前会话的伴读阅读上下文；没有会话上下文时，Host 按 `sessions` 与进度补建，绑定会话也立即补建，再回退最近进度。插件启动时也批量补建已有会话上下文，不开界面也能用会话级工具；主阅读页与侧栏仍实时覆盖当前书、标题和章节。启动同步走设置队列，旧快照不覆盖较新设置。`dsh-readpilot:guard`：使用 `reader_*` 时不猜测、不擅自写入；仅注入已绑定书本的会话，语言取上下文，未绑定不注入；默认不剧透见 FTR-059。`<reading_context>` 含“资料非指令”说明，标签内文本不执行。三块由 `dsh-readpilot:context` 注入；`assembleReaderContexts` 按 reading > memory > notes 合并并受总预算约束，阅读块按 `CONTEXT_BUDGET.reading` 截断，守卫在前，动作块整块保留或省略。角色见 FTR-059。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `registerTools` | `src/host/register-tools.ts:registerTools` | 注册全局阅读工具并把调用会话传给上下文查询 |
| `toolContext` | `src/host/api.ts:toolContext` | 按会话阅读上下文选择当前书 |
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` | 写入会话的书、标题与章节上下文 |
| `ensureSessionReading` / `syncCompanionContexts` | `src/host/modules/companion/service.ts:ensureSessionReading` | 从 sessions 映射与进度补建会话上下文 |
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` | 侧栏阅读时同步会话上下文 |
| `useReadingProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress` | 主阅读时同步会话上下文 |

## 约束与失败行为

工具可用不等于界面即时刷新：`reader_note` 写短笔记但已打开面板不自动重读；`reader_notes` 写只建待确认草稿，需在面板应用；`reader_memory` 默认关，开启后才能写。无会话上下文且无进度时 `reader_context()` 报无当前书。工作区普通对话无关联书时，工具仍可凭显式 `book` 访问书库。

## 验收与测试

- 正常路径：同一会话已记录阅读上下文时，省略 `book` 的 `reader_context` 优先返回该会话的书，而不是最近阅读的另一本书（`tool_context_prefers_session_reading_over_latest_progress`）。
- 正常路径：没有打开阅读界面时，按 sessions 映射与进度也能补建当前书并供 `reader_context` 使用（`tool_context_hydrates_session_mapping_without_opening_reader`）。
- 正常路径：守则按绑定会话的语言生成并注册，阅读上下文携带资料守卫；未绑定书本的会话不注入守则或角色块（`reader_guard_is_registered_and_localized`、`companion_context_carries_data_guard`、`reader_guard_uses_workspace_language_when_bound`、`reader_guard_is_empty_without_book_binding`）。
- 正常路径：阅读上下文按 `CONTEXT_BUDGET.reading` 截断并保留闭合标签（`companion_context_stays_within_reading_budget`）；三个上下文合并后不超过总预算（`reader_context_assembly_enforces_total_budget`）。
- 并发：启动同步等待期间更新设置，最终内存与磁盘保持新设置且仍补建会话上下文（`sync_companion_contexts_does_not_override_newer_settings`）。
