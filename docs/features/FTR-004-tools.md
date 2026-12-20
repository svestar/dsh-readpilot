# Agent 工具

- **ID：** FTR-004
- **名称：** Agent 工具
- **状态：** active
- **代码：** `src/host/register-tools.ts`；`src/host/api.ts`；`src/host/types.ts`（`ToolDefinition`）；`src/host/modules/memory/handlers.ts`；`src/host/modules/notes/tools.ts`（`createNotesTools`）；`src/host/modules/memory/tools.ts`（`createMemoryTools`）
- **测试：** `tests/tools.test.ts`；`tests/api-companion.test.ts`；`tests/book-ambiguity.test.ts`；`tests/tool-contract.test.ts`；`tests/tool-argument-safety.test.ts`

## 行为

Host 向 `ctx.tools` 注册十七个工具；工具 schema（名称、描述、参数）由 DSH 随模型请求原生注入，`AGENTS.md` 不重复工具清单。读取默认 4000、上限 8000，返回 `nextOffset`、`hasMore`、`locator` 和带当前 `offset` 的 `jumpUrl`。书名按 id、精确/不敏感标题解析，子串仅作候选，唯一命中才解析；歧义返回 `book-ambiguous` 与候选；章节按 id、精确标题或 1-based 序号解析；显式未知章节返回 `chapter-not-found` 与候选，不回退首章。`reader_open` 展示仍最多 200 章并带 `tocTotal`/`tocTruncated`，导航与选区工具按完整目录解析章节，不受展示截断影响；`reader_search` 默认 20 条、上限 50 条。`reader_context` 默认只返回当前章附近 5 项目录、3 条批注索引与 3 条最近动作；索引只含批注，带 `hasNote`，用 `tocTotal`/`annotationsTotal` 报告总数，`tocTruncated` 按实际返回窗口是否少于完整目录判断；目录最多返回前 200 章，超出时用 `reader_digest` 查看全部章节标题或 `reader_search` 定位后续章节；完整批注用 `reader_note list`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `registerTools` | `src/host/register-tools.ts:registerTools` | 注册十七个工具，由 DSH 注入模型可见的 schema |
| `toolContext` | `src/host/api.ts:toolContext` | 进度、目录、批注索引与最近动作 |
| `toolRead` | `src/host/api.ts:toolRead` | 计算偏移、裁剪长度、生成续读信息 |
| `toolSearch` | `src/host/api.ts:toolSearch` | 把书名解析为书 id 后调用检索 |
| `toolNote` | `src/host/api.ts:toolNote` | 解析书名/章节并读写该书的批注 |
| `memoryTool` | `src/host/modules/memory/handlers.ts:memoryTool` | 工具侧读取/更新/忘记记忆 |
| `losslessJson` | `src/host/register-tools.ts:losslessJson` | 注册前把结果归一为无损 JSON |

## 约束与失败行为

工具依赖已配置书库；找不到书或未知操作时抛出错误。`reader_notes` 自动应用失败时的 `error` 是草稿结果字段，不是工具失败。全库检索最多解析 20 本书，结果带 `booksScanned`/`booksTotal`；截断或解析失败分别标记 `truncated`/`unreadable`。`reader_notes` 的 index/read 只读，草稿与自动应用见 [FTR-022](FTR-022-note-drafts.md)。`reader_read`、`reader_search`、`reader_context` 的结果带 `jumpUrl`，供伴读生成可点击的原文链接（见 [FTR-026](FTR-026-chat-jump.md)）；`reader_digest` 只返回摘录，需要细节时用 `reader_read`；超过 200 章的目录通过 `reader_digest` 的章节标题或 `reader_search` 定位，不依赖 `reader_open` 的截断目录。`reader_memory` 的开关、范围与 600 字上限见 [FTR-023](FTR-023-memory.md)。结果归一为无损 JSON：丢弃 `undefined` 字段，非有限数与 `-0` 分别转成 `null` 与 `0`，否则 DSH 会以 invalid output 拒绝整次调用。

## 验收与测试

- 正常路径：工具列表包含十七个工具；`reader_digest` 返回章节与摘录，空书库下 index 为空、memory read 为 `off`；`reader_read` 限 300 字符，带 `hasMore`、章节定位符与 `jumpUrl`；books/search 声明输出字段；找不到书/未知操作抛错；显式未知章节返回 `chapter-not-found` 与候选，不回退首章（`tools_read_bounded`）。
- 边界：工具结果丢弃 `undefined`，数组中的空位转 `null`，可无损 JSON 往返（`tool_values_are_lossless_json`）。
- 正常路径：英文工作区工具说明与摘要为英文（`tools_use_workspace_language`）。
- 正常路径：`reader_context` 返回 5 项目录与 3 条批注索引，整包小于 4k 字符（`reader_context_keeps_the_default_payload_small`）。
- 正常路径：工具描述声明目录 200 章上限与截断后续查（`reader_tool_descriptions_state_the_toc_cap`）。
- 边界：书名歧义返回候选（`ambiguous_book_keys_return_candidates`）。
- 边界：`reader_mark` 只透传声明字段（`reader_mark_drops_undeclared_args`）。
