# EPUB 视觉

- **ID：** FTR-010
- **名称：** EPUB 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/epub/index.ts`（`createEpubVisual`）；`src/host/modules/reading/formats/epub/index.ts`（`parseEpub` 的 `href`）；`src/host/api.ts`（`epubDocument`、`epubAsset`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/epub-visual.test.ts`；`tests/paging.test.ts`

## 行为

打开 EPUB 时，Host 解压到 `$DSH_HOME/dsh-readpilot/assets/<bookId>/`，按 OPF 解析目录与 spine；同一本书的并发准备共享一次重建，避免互删资源。Client 用 iframe 加载 `/api/dsh-readpilot/epub-doc`，Host 返回清洗后的 XHTML，并把 CSS、图片、字体 URL 改写为 `/api/dsh-readpilot/epub-asset`；非法百分号转义回退原始路径。章节与资源 URL 带书 mtime 版本，书替换后不复用旧缓存。沿用全局阅读模式（默认分页、可切滚动），iframe 内一或两栏排版，滚轮或按钮翻页，章节边界切到相邻章。滚动与单页时 iframe 按阅读区高度推导 A4 页宽并居中；双页跨度 `2 × A4 页宽 + 40px`，窄屏 `max-width: 100%` 夹取；宽度变化后重测栏宽与页数。目录点击切换 iframe；滚动模式上一章/下一章切章。父页面读取选区预填伴读/笔记；搜索/笔记点击切章高亮。分页布局、页码与滚轮见 [FTR-019](FTR-019-paged-reading.md)。面板重挂载按当前章节重建 iframe，不退回纯文本。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createEpubVisual` | `src/host/modules/reading/visual/epub/index.ts:createEpubVisual` | 解压、清洗 XHTML、改写资源 URL |
| `parseEpub` | `src/host/modules/reading/formats/epub/index.ts:parseEpub` | 写入相对 OPF 的 `href` |
| `epubDocument` | `src/host/api.ts:epubDocument` | 返回清洗后章节 HTML |
| `epubAsset` | `src/host/api.ts:epubAsset` | 返回 CSS/图片/字体字节 |
| `useVisual` | `src/client/modules/reader/use-visual.ts:useVisual` | EPUB iframe 状态、切章、选区桥与配色注入 |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | iframe 与分页容器 |
| `ReaderPanelView` | `src/client/modules/reader/ReaderPanelView.ts:ReaderPanelView` | 组合阅读器、TOC 与笔记层 |

## 约束与失败行为

iframe `sandbox="allow-same-origin"`，不启用 `allow-scripts`；原书 script、事件属性、iframe/object/form 被移除，`javascript:` 与远程 URL 清空。资源路径须在解压根内，`..`/绝对路径拒绝。CSS `url()` 改写为同一资源路由；远程 CSS 资源置空。`srcset` 逐候选清洗，保留 `data:` 与本地，丢弃远程与 `javascript:`。EPUB 加密、缺 container/OPF、路径穿越或损坏章节返回明确错误。分页由浏览器多栏 CSS 按原书样式实现，不生成 CFI/印刷页码；固定宽高、浮动或分栏可能不理想。A4 页宽只是阅读框宽度，非 EPUB 页尺寸，内部排版仍由原书 CSS 决定；双页每栏按跨度均分。背景/文字色见 FTR-011，图片、字体与布局保持原书。

## 验收与测试

- 正常：解压 EPUB 得标题、作者与 spine href（`epub_visual_prepare_spine`）。
- 安全：章节 HTML 的 script/onclick 移除，图片与章节链接改写（`epub_visual_sanitizes_document`）。
- 路径/边界：CSS 内 `url()` 改写为资源路由，图片字节可读，`../` 路径被拒绝（`epub_visual_asset_urls_and_path_guard`）。
- 版本：图片、内联/`<style>` CSS、章节链接、srcset 本地与资源 CSS `url()` 带 `v=`（`epub_visual_document_urls_carry_version`）（`epub_visual_asset_css_urls_carry_version`）。
- 清洗：`srcset` 丢弃远程与 `javascript:`，`data:`（含逗号）保留原样，本地候选改写（`epub_visual_srcset_filters_remote_and_keeps_data`）。
- 并发：同一本书并发准备共享一次重建，资源可读（`epub_visual_concurrent_prepare_shares_rebuild`）。
- 边界：非法百分号转义的资源链接保留原路径并改写（`epub_visual_tolerates_malformed_percent_escape`）。
- 正常：按章节恢复 iframe 目标，无 href 返回空（`visual_target_restores_epub_frame`）。
- 正常：首次打开默认单页分页，版式偏好跨书持久化（`reading_preferences_default_single_paged`、`reading_preferences_are_global_and_validate_values`）。
