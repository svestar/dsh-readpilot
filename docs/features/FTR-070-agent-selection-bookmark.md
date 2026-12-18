# Agent 选中与书签

- **ID：** FTR-070
- **名称：** Agent 选中与书签
- **状态：** active
- **代码：** `src/shared/contracts/actions.ts`（`ReaderActionType`、`ReaderAction`、`ReaderReceiptType`）；`src/host/modules/actions/select-tool.ts`（`reader_select`）；`src/host/modules/notes/tool-service.ts`（`toolNote`）；`src/host/modules/notes/tools.ts`（`reader_bookmark`）；`src/client/modules/reader/selection-action.ts`（`textQuoteRange`、`pdfQuoteRange`、`documentQuoteRange`、`selectionFromRange`、`requireSelectionBook`）；`src/client/modules/reader/use-reader-agent.ts`（`useReaderAgent`）；`src/client/modules/reader/use-reader-actions.ts`（`useReaderActions`）
- **测试：** `tests/selection-action.test.ts`；`tests/tools-selection.test.ts`；`tests/reader-actions.test.ts`

## 行为

`reader_select` 接收 `book`+`chapter` 或 `locator`，加上要选中的 `quote`；Host 校验章节与 offset，计算块位置，入队 `select` 动作并返回 locator、jumpUrl、actionId 与状态。主阅读器收到动作后导航到目标章节，按当前模式设原生选区并弹出浮动工具栏：正文/重排先在目标块内按源文坐标匹配 quote（跳过列表符号与脚注标号），失败后退回整章并优先使用目标块起点；PDF 原版在 invisible text item 文本层跨 span 建 Range；EPUB 视觉在同源 iframe 文档内建 Range 并回填 frame 坐标。只有当前主阅读器打开的书可选中，跨书、扫描版或找不到 quote 以非重试错误 ack。

`reader_bookmark` 通过同一 notes 写入路径创建 `kind:'bookmark'`，label 缺省为章节标题；offset 缺省 0，须为非负整数且不超章节长度，非法报 `invalid-note`。返回 locator/source、可撤销 `bookmark.add` 回执和 notesRefresh actionId。撤销复用 `deleteNote`，与批注/书签动作一致。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `reader_select` | `src/host/modules/actions/select-tool.ts:reader_select` | 校验定位并入队 select 动作 |
| `reader_bookmark` | `src/host/modules/notes/tools.ts:reader_bookmark` | 创建书签、回执与刷新动作 |
| `useReaderAgent` | `src/client/modules/reader/use-reader-agent.ts:useReaderAgent` | 执行 select，等待 DOM 并设置选区 |
| `selectionFromRange` | `src/client/modules/reader/selection-action.ts:selectionFromRange` | 生成工具栏 Selection 坐标 |
| `useReaderActions` | `src/client/modules/reader/use-reader-actions.ts:useReaderActions` | 轮询/ack，支持非重试失败 |

## 约束与失败行为

选中仅作用当前主阅读器，侧栏不消费 select。locator 与显式 book/chapter 不一致时拒绝，与 reader_note 一致。分隔符归前块。quote 长度 1-2000；Host 不要求原文含 quote（Markdown 渲染差异），由客户端在 DOM 定位。PDF 只匹配当前页文本层，跨页/扫描版失败；EPUB iframe 须同源且 URL 与 src 一致。正文分页模式依赖块跳转把目标翻到当前页。选区为瞬时状态，不产生撤销回执；书签回执 10 分钟内可撤销。DOM 超时按可重试失败，跨书/扫描版/quote 未命中按不可重试失败。

## 验收与测试

- 正常路径：动作队列 take/ack/dedupe `select`（`reader_actions_take_select_actions`）。
- 正常路径：工具返回 locator/块位置与可撤销书签回执（`reader_select_and_bookmark_tools`）。
- 正常路径：正文块内跨内联节点选中（`selection_action_builds_text_block_range`）。
- 边界：块内未命中整章回退并回算块（`selection_action_falls_back_across_blocks`）。
- 正常路径：PDF 文本层跨 span 选中与页/offset（`selection_action_builds_pdf_span_range`）。
- 正常路径：EPUB iframe 文档内选中（`selection_action_builds_iframe_document_range`）。
- 边界：跨书选中拒绝且不回落（`selection_action_rejects_other_book_without_fallback`）。
- 正常路径：选区坐标生成浮动工具栏（`selection_action_positions_toolbar_from_range`）。
- 边界：列表符号/脚注标号不入 blockOffset（`selection_action_ignores_generated_labels_in_offsets`）。
- 边界：整章回退按目标块起点选重复引文（`selection_action_fallback_prefers_target_block`）。
- 边界：无 blockIndex 时章节 offset 映射源文（`selection_action_maps_chapter_offset_when_block_is_missing`）。
