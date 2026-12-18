# EPUB 视觉

- **ID：** FTR-010
- **名称：** EPUB 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/epub/index.ts`（`createEpubVisual`）；`src/host/modules/reading/formats/epub/index.ts`（`parseEpub` 的 `href`）；`src/host/api.ts`（`epubDocument`、`epubAsset`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/epub-visual.test.ts`；`tests/paging.test.ts`

## 行为

打开 EPUB 时，Host 解压到 `$DSH_HOME/dsh-readpilot/assets/<bookId>/`，按 OPF 解析目录与 spine；Client 用 iframe 加载 `/api/dsh-readpilot/epub-doc`，Host 返回清洗后的 XHTML，并把 CSS、图片、字体 URL 改写为 `/api/dsh-readpilot/epub-asset`，保留原书样式与图片。章节与资源 URL 带书文件 mtime 版本，书替换后不复用旧文档或旧资源。打开沿用全局阅读模式（默认分页），设置可切滚动；iframe 内按一或两栏排版，滚轮或按钮翻页，章节边界切到相邻章。滚动与单页时 iframe 采用按阅读区内容高度推导的 A4 页宽并居中；双页 iframe 跨度为 `2 × A4 页宽 + 40px`，居中并在窄屏用 `max-width: 100%` 夹取；iframe 宽度变化后重新测量栏宽与页数。目录点击切换 iframe；滚动模式上一章/下一章切章。父页面读取 iframe 选区，可预填伴读/建笔记。搜索/笔记点击切到对应章节，笔记在 iframe 内高亮定位。分页布局、页码与滚轮见 [FTR-019](FTR-019-paged-reading.md)。面板重挂载（如切页返回）时按当前章节重建 iframe，不退回纯文本。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createEpubVisual` | `src/host/modules/reading/visual/epub/index.ts:createEpubVisual` | 解压、清洗 XHTML、改写资源 URL、返回资源字节 |
| `parseEpub` | `src/host/modules/reading/formats/epub/index.ts:parseEpub` | 在章节上写入相对 OPF 的 `href` |
| `epubDocument` | `src/host/api.ts:epubDocument` | 返回清洗后的章节 HTML |
| `epubAsset` | `src/host/api.ts:epubAsset` | 返回 CSS/图片/字体字节 |
| `useVisual` | `src/client/modules/reader/use-visual.ts:useVisual` | EPUB iframe 状态、章节切换、选区桥与配色注入 |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | iframe 与分页容器 |
| `ReaderPanelView` | `src/client/modules/reader/ReaderPanelView.ts:ReaderPanelView` | 组合阅读器、TOC 与笔记层 |

## 约束与失败行为

iframe `sandbox="allow-same-origin"`，不启用 `allow-scripts`；原书 script、事件属性、iframe/object/form 等被移除，`javascript:` 与远程 URL 被清空。资源路径须在解压根内，`..`/绝对路径拒绝。CSS `url()` 改写为同一资源路由；远程 CSS 资源置空。`srcset` 逐候选清洗，保留 `data:` 与本地，丢弃远程与 `javascript:`。EPUB 加密、缺 container/OPF、路径穿越或损坏章节返回明确错误。分页由浏览器多栏 CSS 按原书样式实现，不生成 CFI/印刷页码；原书固定宽高、浮动或分栏可能使分栏不理想。A4 页宽只是 iframe 阅读框宽度，并非 EPUB 页尺寸，原书 CSS 仍决定内部排版；双页每栏按跨度均分，窄屏小于 A4 页宽。搜索按章节跳转，笔记在 iframe 内定位并高亮。顶栏标题截断，翻页按钮固定，长标题不推按钮。背景/文字色由 FTR-011 覆盖，图片、字体与布局保持原书。

## 验收与测试

- 正常：解压 EPUB 得标题、作者与 spine href（`epub_visual_prepare_spine`）。
- 安全：章节 HTML 的 script/onclick 移除，图片与章节链接被改写（`epub_visual_sanitizes_document`）。
- 路径/边界：CSS 内 `url()` 改写为资源路由，图片字节可读，`../` 路径被拒绝（`epub_visual_asset_urls_and_path_guard`）。
- 版本：图片、内联/`<style>` CSS、章节链接、srcset 本地与资源 CSS `url()` 均带 `v=`（`epub_visual_document_urls_carry_version`）（`epub_visual_asset_css_urls_carry_version`）。
- 清洗：`srcset` 丢弃远程与 `javascript:`，`data:`（含逗号）保留原样，本地候选改写（`epub_visual_srcset_filters_remote_and_keeps_data`）。
- 正常：按章节恢复 EPUB 的 iframe 目标，无 href 返回空（`visual_target_restores_epub_frame`）。
- 正常：首次打开使用分页、单页默认，版式偏好跨书持久化（`reading_preferences_default_single_paged`、`reading_preferences_are_global_and_validate_values`）。
