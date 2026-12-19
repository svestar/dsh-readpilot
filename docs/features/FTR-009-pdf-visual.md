# PDF 视觉

- **ID：** FTR-009
- **名称：** PDF 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/pdf.ts`（`createPdfPageRenderer`）；`src/host/api.ts`（`pageView`、`pdfPage`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/host/modules/reading/visual/pdfjs.ts`（`pdfWasmUrl`）
- **测试：** `tests/pdf-visual.test.ts`；`tests/paging.test.ts`

## 行为

Host 用 `pdfjs-dist` 将指定页渲染成 PNG 并返回文本项坐标；Client 叠加透明文本层，可选中、复制、划词。控制栏提供翻页、页码输入与缩放（100%–300%），单/双页在阅读设置；PDF 始终分页，沿用全局版式偏好（首次单页）。双页并排，空间不足整组缩放。页面保留 PDF 宽高比，不按 A4 页宽：单页按可用宽高整页居中、不放大；双页整组缩放居中，高度不同各页居中。页面、文档与文本项缓存按内容指纹区分，图片 URL 带 `contentKey`（旧记录回退 mtime）；头尾/大小或指纹变化换缓存，保留时间戳且仅中间变化可能复用（见 FTR-045）。目录优先书签，按 `level` 缩进；原版书签按页跳转、不依赖 chapterId；无书签回退页码章节；重排仍按章节跳转。翻页同步当前页章节，笔记与进度按页记录，避免错位。搜索/笔记点击跳到该页；选段可预填伴读或建页笔记。跨格式分页、滚轮与双页笔记边界见 [FTR-019](FTR-019-paged-reading.md)。面板重挂载按当前章节重建视觉，不退文本分页。翻页保留当前页至新页解码，加载提示仅在首次或空页出现。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createPdfPageRenderer` | `src/host/modules/reading/visual/pdf.ts:createPdfPageRenderer` | 渲染页面 PNG、生成文本项并维护磁盘缓存 |
| `pageView` | `src/host/api.ts:pageView` | 返回页面尺寸、页数与文本项 |
| `pdfPage` | `src/host/api.ts:pdfPage` | 返回页面 PNG 给 `/api/dsh-readpilot/pdf-page` |
| `useVisual` | `src/client/modules/reader/use-visual.ts:useVisual` | PDF 页状态、单/双页取图、翻页、缩放、选段与页章节同步 |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | 页面图片、文本层与单/双页容器 |
| `ReaderPanelView` | `src/client/modules/reader/ReaderPanelView.ts:ReaderPanelView` | 组合阅读器、TOC 与笔记层 |

## 约束与失败行为

Host 接受 0.5–3 的 scale（工具栏缩放 1–3，默认 1.5）；页码 1..pageCount；超过 2000 页抛 `pdf-too-many-pages`；密码/损坏（含 `UnknownErrorException` 的 `FormatError`）抛 `encrypted-pdf`/`corrupt-pdf` 并保留 cause；非法页码/缩放抛 `invalid-pdf`；未知内部异常由上层 500；不写半截缓存。缓存超 500 MB 按修改时间淘汰。容器变化会重适配。受可用高度限制时，继续缩放只提高 PNG 分辨率，显示高度不变。文本层由 PDF.js 文本项换算，与图片可能偏差 1–2px；CJK 度量不完美时高亮可能偏移。页面由 PDF.js 光栅化，非 MuPDF，复杂 PDF 像素不保证。JBIG2/JPX 需 PDF.js WASM 解码器；`wasmUrl` 指向依赖包 `wasm/`，页面缓存带渲染版本，旧缓存失效。页面图片不参与配色，仅背景与选区由 FTR-011 控制。无效页目标书签不显示；无书签仍显示页码目录。文档缓存替换/裁剪时，进行中的渲染持引用，释放后才销毁旧 loadingTask。

## 验收与测试

- 正常：单页渲染出 PNG、尺寸/页数正确且含原文（`render_pdf_page_png`）。
- 正常：JBIG2/OpenJPEG WASM 资源随依赖存在（`pdfjs_wasm_decoder_assets_are_present`）。
- 正常：PDF 书签按层级和页目标解析为 outline（`parse_pdf_outline_hierarchy`）。
- 失败：越界页码或非法缩放被拒绝（`pdf_page_rejects_out_of_range`）。
- 边界：文档替换/裁剪时进行中的渲染完成前不销毁旧文档（`pdf_renderer_defers_destroy_until_active_render_finishes`、`pdf_renderer_defers_pruned_document_until_render_finishes`）。
- 正常：按章节恢复视觉目标，非 PDF 或缺失章节返回空（`visual_target_restores_pdf_page`）。
- 正常：单/双页默认单页并跨书持久化（`reading_preferences_default_single_paged`、`reading_preferences_are_global_and_validate_values`）。
- 边界：页 URL、视觉器与渲染缓存按内容指纹失效（`visual_reader_urls_use_content_key`、`pdf_visual_cache_uses_content_key`、`pdf_renderer_reloads_when_content_key_changes`）。
- 失败：页数超限、损坏与非法字节经 `open`/`pageView`/`pdfPage` 返回与解析一致的错误码并保留 cause（`pdf_visual_maps_corrupt_and_page_limit_like_parse`）。
