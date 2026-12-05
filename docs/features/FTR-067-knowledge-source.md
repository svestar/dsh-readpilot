# 稳定证据与资源引用

- **ID：** FTR-067
- **名称：** 稳定证据与资源引用
- **状态：** active
- **代码：** `src/shared/contracts/location.ts`（`KnowledgeSource`、`buildKnowledgeSource`、`toLocator`、`parseLocator`）；`src/host/modules/reading/tool-service.ts`（`toolRead`）；`src/host/modules/search/provider.ts`（`validateSearchProviderResult`）；`src/host/modules/notes/source.ts`（`buildNoteSource`、`chaptersById`）；`src/host/modules/notes/tool-service.ts`（`toolNote`）；`src/host/modules/notes/export-service.ts`（`exportNotes`）
- **测试：** `tests/knowledge-source.test.ts`；`tests/note-locator.test.ts`；`tests/note-export.test.ts`；`tests/search-provider.test.ts`；`tests/tools.test.ts`

## 行为

读取、检索、批注和 Markdown 导出统一返回 `KnowledgeSource`：`location` 描述书、章节、页、块与字符位置，另带书名、章节名、引文和 `jumpUrl`。只要 `location` 含 `chapterId` 与合法 `offset`，`buildKnowledgeSource` 就派生旧格式 `bookId:chapterId:offset` 的 `locator`；缺失时不输出该字段。

`reader_read` 的 `source` 与顶层 `locator` 一致；`reader_search` 的来源带命中的原文引文。`reader_note` 的 add/update/list 为每条批注返回 `source`：offset 优先取记录里的 `start`，否则由块起点加块内 offset 换算；解析失败时省略 offset/locator，但列表与更新仍可用。`exportNotes` 额外返回与批注/书签对应的 `sources`；正文无法打开或解析时导出仍成功，来源保留书、章、块与引文，但省略章节标题、offset 与 locator；`markdown` 与 `fileName` 不变。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `KnowledgeSource` / `buildKnowledgeSource` | `src/shared/contracts/location.ts:KnowledgeSource`；`src/shared/contracts/location.ts:buildKnowledgeSource` | 统一来源结构与 locator 派生 |
| `toolRead` | `src/host/modules/reading/tool-service.ts:toolRead` | 读取结果返回来源 |
| `validateSearchProviderResult` | `src/host/modules/search/provider.ts:validateSearchProviderResult` | 校验 Provider 来源与命中一致 |
| `buildNoteSource` | `src/host/modules/notes/source.ts:buildNoteSource` | 把批注记录换算成来源 |
| `toolNote` | `src/host/modules/notes/tool-service.ts:toolNote` | 批注 add/update/list 返回来源 |
| `exportNotes` | `src/host/modules/notes/export-service.ts:exportNotes` | 导出返回与标记对齐的来源 |

## 约束与失败行为

全部为新增可选字段，旧 locator、笔记 RPC 与导出 Markdown 不变。`source.locator` 可直接传给 `reader_note` 的 `locator` 参数。Provider 可选返回 `source.locator`，但必须与命中的书、章、offset 一致，否则按无效结果拒绝；不返回时行为不变。书籍无法打开或解析时，笔记列表、更新与导出仍可用，来源只保留可确认字段。批注来源依赖当前解析的块布局：重新解析后块索引变化时，旧批注的 source 可能指向变化后的块；当前没有 `contentVersion` 校验，属于已知限制。长笔记与 ZIP 没有原文位置，不生成来源。工具输入仍不做运行时校验，详细契约见 FTR-065。

## 验收与测试

- 正常路径：读取与检索来源带 locator，且 `reader_read.source.locator` 可直接用于新增批注（`reader_read_source_locator_can_be_reused_for_a_note`、`tools_read_bounded`）。
- 正常路径：批注 add/update/list 返回一致的来源（`reader_note_returns_a_knowledge_source`）。
- 正常路径：导出为每个批注/书签返回对齐的来源（`note_export_returns_a_source_for_each_mark`）。
- 边界：正文损坏时导出仍成功，来源保留但无章节标题与 locator（`note_export_survives_an_unreadable_book`）。
- 边界：缺章节或 offset 时不派生 locator，空白引文不输出（`knowledge_source_omits_locator_and_blank_quote`）。
- 边界：批注 offset 按块起点换算，记录 `start` 优先，章节未知时降级（`note_source_maps_block_offsets_to_chapter_offsets`、`note_source_prefers_the_recorded_chapter_start`、`note_source_degrades_when_the_chapter_is_unknown`）。
- 边界：Provider 的 `source.locator` 与命中不一致时被拒绝，缺省仍通过（`search_provider_rejects_invalid_metadata`）。
