# 阅读位置锚点

- **ID：** FTR-033
- **名称：** 阅读位置锚点
- **状态：** active
- **代码：** `src/client/modules/reader/paging-model.ts`（`AnchorTarget`、`anchorOfFraction`、`fractionOfAnchor`、`pageOfAnchor`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/use-reader-view.ts`（`makeReadingAnchor`、`changeFlow`、`changeSpread`、`changeFontSize`、`openBook`）；`src/client/modules/reader/screen.ts`（`visualForChapter`、`pdfPageFromProgress`）；`src/client/modules/reader/use-reader-sync.ts`（`refreshFromHost`）；`src/host/api.ts`（`saveReadingProgress`）；`src/shared/contracts/library.ts`（`ReadingProgress.chapterFraction`）
- **测试：** `tests/page-anchor.test.ts`；`tests/reader-restore.test.ts`；`tests/paging.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

切换阅读设置（原版/重排、滚动/分页、单页/双页）前，按当前渲染器记录一个位置锚点：章节 id、章节内比例、一次性 token。文本分页消费锚点时按章节字重把比例换成块锚点（块索引 + 块内比例），新布局测量完成后投影成页码；用户继续翻页或窗口变化不会再次跳回。滚动模式与 EPUB 原版仍用容器比例和 iframe 页比例。

字号变化同样先把当前块锚点转成章节比例再重排，避免回到页首。PDF 原版切到 PDF 重排时，按当前 PDF 页找到对应章节并以该章锚点恢复；切回原版时直接恢复 PDF 页号。切换只改变渲染方式，不改变章节。打开书籍、面板重挂或重新激活时按已存进度还原：`chapterFraction` 恢复章节内位置，PDF 原版按进度页码还原（扫描版按百分比反推）；进度写回等还原完成，避免章首位置覆盖已存进度。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `pageOfAnchor` | `src/client/modules/reader/paging-model.ts:pageOfAnchor` | 块锚点投影成页码 |
| `makeReadingAnchor` | `src/client/modules/reader/use-reader-view.ts:makeReadingAnchor` | 从当前渲染器生成锚点 |
| `openBook` | `src/client/modules/reader/use-reader-view.ts:openBook` | 打开书籍并按保存比例定位 |
| `visualForChapter` | `src/client/modules/reader/screen.ts:visualForChapter` | 按章节与已存进度重建视觉页 |
| `refreshFromHost` | `src/client/modules/reader/use-reader-sync.ts:refreshFromHost` | 面板激活时按宿主进度还原位置 |

## 约束与失败行为

- 文本锚点是块级位置，块内用高度比例近似；同一段落跨页可能偏移半页以内。
- 同一块的原文与译文片段共享块索引，用 part 区分；保存的 `chapterFraction` 不含 part，重新打开只能恢复到源块末尾之后。
- 译文部分的进度比例记到源块末尾，避免停在译文页时回跳到块起点。
- 空块或旧锚点不在当前几何快照时，退回最近的前一个块，不会直接回到章首。
- 锚点章节不匹配时忽略；token 只消费一次，重复 resize、字体或图片加载不会重复跳转。
- `anchorPage` 仍用于 EPUB 原版视觉分页；文本分页不再用页比例。
- 旧进度值仍是 0–1 的章节比例，按内容比例重新解释后可以近似恢复原位置。
- 没有页数或百分比时退回目录项页码；换书或注销入口后不再改动视觉页。

## 验收与测试

- 正常：章节比例与块锚点往返（`fraction_round_trips_block_anchor`）。
- 边界：比例正好落在块边界时进入下一块（`fraction_at_block_boundary_moves_to_next_block`）。
- 边界：锚点块缺失时退回最近块（`page_of_anchor_falls_back_to_nearest_block`）。
- 边界：译文锚点的进度在源块末尾之后，不回跳到块起点（`fraction_of_translation_anchor_is_after_source`）。
- 正常：比例 0/0.5/1 分别落到首页、中间页、末页（`anchor_page_restores_fraction`）。
- 正常：阅读进度保存章节内比例，重新打开按比例恢复（`progress_percent_persists`）。
- 正常：重挂按已存进度还原：扫描版按百分比，普通 PDF 按进度章节，文本与 EPUB 保持章节视觉（`scan_pdf_remount_restores_saved_page`、`pdf_remount_restores_saved_chapter_page`、`text_and_epub_remount_keep_chapter_visual`）。
- 正常：面板激活按宿主进度还原 PDF 页码，没有页数时保持章节页（`reader_sync_restores_pdf_page_from_host_progress`、`reader_sync_keeps_chapter_page_without_page_count`）。
