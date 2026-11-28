# 记忆

- **ID：** FTR-023
- **名称：** 记忆
- **状态：** active
- **代码：** `src/shared/contracts/companion.ts`（`MemoryMode`、`effectiveMemoryState`）；`src/host/modules/memory/store.ts`（`createMemoryStore`）；`src/host/modules/memory/context.ts`（`buildReadingMemory`）；`src/host/modules/memory/handlers.ts`（`createMemoryHandlers`、`memory`、`memoryTool`、`memoryContextFor`）；`src/host/modules/memory/tools.ts`（`reader_memory`）；`src/client/modules/companion/MemoryPanel.ts`（`MemoryPanel`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）
- **测试：** `tests/memory.test.ts`；`tests/memory-panel.test.ts`；`tests/api-notes.test.ts`

## 行为

记忆是**默认关闭**的可选能力。设置存 `$DSH_HOME/dsh-readpilot/companion.json` 的 `memory`：全局模式 `off | on`，默认 `off`；单书状态 `inherit | on | off`，默认 `inherit`。本书为 `on` 时即使全局默认 `off` 也生效；本书为 `off` 时关闭；`inherit` 取全局默认。旧配置里的 `ask` 一律迁移为 `off`。

开启后，技能与 `reader_memory` 工具描述要求记录长期有效的偏好、判断、疑问与目标；不记录情节、一次性问题、进度或 `reader_context` 已能查到的事实。详细流程见 FTR-060。`reader_memory` 的 `update`/`forget` 按 scope 校验：本书卡要求本书生效，读者卡只要求全局开启；未生效返回 `memory-off`。每张卡（本书、读者）最多 **600 字**，超出返回 `memory-too-large`，要求先压缩再用 `mode=replace` 写回；存储拒绝写入而不是静默截断。

Host 通过 `systemPrompt.context` 按会话注入 `<reading_memory>`，说明按工作区语言生成；无内容注入空串。全局开启时，本书关闭只省略本书卡、仍注入读者卡；本书覆盖开启而全局默认关闭时只注入本书卡。“伴读设置”提供全局模式与单书状态；右栏“记忆”提供生效状态、两张卡编辑、历史、撤销与清空。历史条目可展开查看完整正文；历史都可恢复、删除单条与清空，见 FTR-057。角色卡独立于记忆，见 FTR-059。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `MemoryMode` / `effectiveMemoryState` | `src/shared/contracts/companion.ts:effectiveMemoryState` | 全局与单书状态合成生效状态 |
| `createMemoryStore` | `src/host/modules/memory/store.ts:createMemoryStore` | 读写两张卡、历史与撤销，执行 600 字上限 |
| `buildReadingMemory` | `src/host/modules/memory/context.ts:buildReadingMemory` | 生成 `<reading_memory>` 并按预算截断 |
| `memory` | `src/host/modules/memory/handlers.ts:memory` | 记忆页的 status/setMode/setBook/write/undo/clear，以及 historyRestore/historyRemove/historyClear |
| `memoryTool` | `src/host/modules/memory/handlers.ts:memoryTool` | Agent 侧 read/update/forget，校验生效状态与上限 |
| `memoryContextFor` | `src/host/modules/memory/handlers.ts:memoryContextFor` | 按会话返回缓存的记忆文本 |
| `MemoryPanel` / `useMemory` | `src/client/modules/companion/MemoryPanel.ts:MemoryPanel`；`src/client/modules/companion/use-memory.ts:useMemory` | 记忆页与轮询状态 |

## 约束与失败行为

未生效时写入返回 `memory-off`，不生成草稿或提议；历史恢复同样需生效，删除/清空可用。写入直接落盘并留历史，可撤销。超长返回 `memory-too-large`。上下文注入按总预算截断并标注“已截断”。`bookId` 只允许 `[A-Za-z0-9_-]{1,64}`，`reader` 为保留名不能作为书 id。记忆仅本机，按会话隔离。

## 验收与测试

- 正常路径：默认 `off`，旧 `ask` 迁移为 `off`（`memory_settings_defaults`、`memory_settings_migrates_ask_to_off`）。
- 正常路径：全局与单书组合的生效矩阵（`memory_effective_state_matrix`）。
- 边界：全局默认关闭时本书开启仍注入，且只注入本书卡、读者卡不注入（`memory_rpc_requires_opt_in`）。
- 正常路径/边界：两张卡读写、600 字上限、历史、撤销与清空（`memory_store_read_and_write`、`memory_store_caps_clear_and_undo_clear`）。
- 正常路径：历史快照携带正文，书卡与读者卡可展开旧版本（`memory_store_history_and_undo`、`memory_panel_shows_history_snapshot_text`）。
- 边界：上下文为空时不注入，格式与截断正确（`memory_context_empty_and_format`）。
- 正常路径：记忆上下文按工作区语言生成（`memory_context_uses_workspace_language`）。
