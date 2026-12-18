# Agent 工具契约

- **ID：** FTR-065
- **名称：** Agent 工具契约
- **状态：** active
- **代码：** `src/host/modules/tools/define.ts`（`defineReaderTool`）；`src/host/modules/tools/contracts.ts`（`READER_TOOL`、`ReaderToolSpec`、`isReaderTool`）；`src/host/modules/tools/ports.ts`（`ReadingPort`、`SearchPort`、`NotesPort`、`ActionsPort`、`LibraryPort`、`MemoryPort`）；`src/host/modules/tools/ports-factory.ts`（`createReaderToolPorts`、`ReaderToolSources`）；`src/shared/contracts/location.ts`（`DocumentLocation`、`KnowledgeSource`、`buildKnowledgeSource`、`toLocator`、`parseLocator`）；`src/shared/contracts/read-result.ts`（`ReadResult`）；`src/shared/contracts/action-result.ts`（`ActionResult`）
- **测试：** `tests/tool-contract.test.ts`；`tests/location-contract.test.ts`

## 行为

全部十七项 Agent 工具通过 `defineReaderTool` 定义，并带 `READER_TOOL` 运行时 marker。`defineReaderTool` 使用宿主 `@deepseek-ai/dsh-tools` 的 `defineTool` 编译 authoring schema、执行参数校验并承载输出 render；工具模块只依赖阅读、检索、笔记、动作、书库或记忆端口，不再导入已删除的宽 `ReaderToolApi`。

位置使用 `DocumentLocation` 作为领域对象，`toLocator`/`parseLocator` 负责字符串 locator 转换；`KnowledgeSource` 通过 `buildKnowledgeSource` 从章节与 offset 派生可选 `locator`。读取返回 `ReadResult`，包含 `source: KnowledgeSource` 与实际 `range`；搜索命中统一带 `source`；写工具同时表达 `state`（动作/刷新）与 `write`（数据写入）结果，并保留 `queued` 兼容字段。导航与选区工具通过动作端口获取完整目录解析章节，`reader_open` 展示仍截断为 200 章；`reader_context` 的 `tocTruncated` 比较实际返回窗口与完整目录。来源在批注与导出中的具体行为见 FTR-067。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `defineReaderTool` | `src/host/modules/tools/define.ts:defineReaderTool` | 统一工具定义、输出 render、上下文和 marker |
| `ReaderToolSpec` / `isReaderTool` | `src/host/modules/tools/contracts.ts:ReaderToolSpec`；`src/host/modules/tools/contracts.ts:isReaderTool` | 工具契约与运行时识别 |
| `createReaderToolPorts` | `src/host/modules/tools/ports-factory.ts:createReaderToolPorts` | 把装配源适配为窄端口 |
| `toLocator` / `parseLocator` | `src/shared/contracts/location.ts:toLocator`；`src/shared/contracts/location.ts:parseLocator` | 统一位置字符串转换 |
| `ReadResult` | `src/shared/contracts/read-result.ts:ReadResult` | 读取内容、source 与实际范围 |
| `ActionResult` | `src/shared/contracts/action-result.ts:ActionResult` | 动作状态与写入结果 |

## 约束与失败行为

`tests/tool-contract.test.ts` 会检查全部登记工具都带 marker、输入 object schema 和输出 schema。新增工具不接入适配器时测试失败。工具仍保留原名称和原参数；读取、搜索和动作结果新增字段属于兼容扩展。参数校验由宿主 `defineTool` 在执行前完成：类型或 enum 不合法返回普通工具错误，unknown 参数因根对象开放而被忽略。输出 schema 仍只声明、不在本地重复校验。

## 验收与测试

- 正常路径：所有登记工具都使用 `defineReaderTool`，并声明输入/输出 schema（`every_agent_tool_uses_define_reader_tool`）。
- 正常路径：超过 200 章时 `reader_open` 仍截断展示，`reader_goto`/`reader_select` 可定位后续章节（`reader_tools_resolve_chapters_beyond_open_toc_limit`）。
- 边界：`reader_context` 的 `tocTruncated` 按实际返回窗口与完整目录比较（`reader_context_toc_truncated_compares_returned_window`）。
- 边界：参数类型或 enum 不合法时，宿主在执行前拒绝且不调用工具实现（`reader_tool_rejects_invalid_arguments_before_execute`）。
- 正常路径：`DocumentLocation` 与 locator 字符串可往返（`document_location_locator_roundtrip`）。
- 边界：非法 locator 格式被拒绝（`document_location_rejects_malformed_locators`）。
