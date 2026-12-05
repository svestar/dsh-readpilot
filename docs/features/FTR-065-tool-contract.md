# Agent 工具契约

- **ID：** FTR-065
- **名称：** Agent 工具契约
- **状态：** active
- **代码：** `src/host/modules/tools/define.ts`（`defineReaderTool`）；`src/host/modules/tools/contracts.ts`（`READER_TOOL`、`ReaderToolSpec`、`isReaderTool`）；`src/host/modules/tools/ports.ts`（`ReadingPort`、`SearchPort`、`NotesPort`、`ActionsPort`、`LibraryPort`、`MemoryPort`）；`src/host/modules/tools/ports-factory.ts`（`createReaderToolPorts`、`ReaderToolSources`）；`src/shared/contracts/location.ts`（`DocumentLocation`、`KnowledgeSource`、`buildKnowledgeSource`、`toLocator`、`parseLocator`）；`src/shared/contracts/read-result.ts`（`ReadResult`）；`src/shared/contracts/action-result.ts`（`ActionResult`）
- **测试：** `tests/tool-contract.test.ts`；`tests/location-contract.test.ts`

## 行为

全部十四项 Agent 工具通过 `defineReaderTool` 定义，并带 `READER_TOOL` 运行时 marker。每项工具声明输入 object schema 与输出 schema；工具模块只依赖阅读、检索、笔记、动作、书库或记忆端口，不再导入已删除的宽 `ReaderToolApi`。

位置使用 `DocumentLocation` 作为领域对象，`toLocator`/`parseLocator` 负责字符串 locator 转换；`KnowledgeSource` 通过 `buildKnowledgeSource` 从章节与 offset 派生可选 `locator`。读取返回 `ReadResult`，包含 `source: KnowledgeSource` 与实际 `range`；搜索命中统一带 `source`；写工具同时表达 `state`（动作/刷新）与 `write`（数据写入）结果，并保留 `queued` 兼容字段。来源在批注与导出中的具体行为见 FTR-067。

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

`tests/tool-contract.test.ts` 会检查全部登记工具都带 marker、输入 object schema 和输出 schema。新增工具不接入适配器时测试失败。工具仍保留原名称和原参数；读取、搜索和动作结果新增字段属于兼容扩展。运行时输入/输出校验尚未实现，当前由 schema 声明和契约测试保证形状，详细行为仍以各工具 FTR 为准。

## 验收与测试

- 正常路径：所有登记工具都使用 `defineReaderTool`，并声明输入/输出 schema（`every_agent_tool_uses_define_reader_tool`）。
- 正常路径：`DocumentLocation` 与 locator 字符串可往返（`document_location_locator_roundtrip`）。
- 边界：非法 locator 格式被拒绝（`document_location_rejects_malformed_locators`）。
