# PDF 视觉

- **ID：** FTR-009
- **名称：** PDF 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/pdf.ts`（`createPdfPageRenderer`）；`src/host/api.ts`（`pageView`、`pdfPage`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/host/modules/reading/visual/pdfjs.ts`（`pdfWasmUrl`）
- **测试：** `tests/pdf-visual.test.ts`；`tests/paging.test.ts`

## 行为

Host 用 `pdfjs-dist` 将指定页渲染成 PNG 并返回文本项坐标；Client 在图片上叠加透明文本层，文字可选中、复制、划词。控制栏提供翻页、页码输入与缩放（100%–300%），单/双页在阅读设置；PDF 始终分页，单/双页沿用全局版式偏好（首次为单页）。双页并排，空间不足时等比缩小整组，缩放仍可用。页面保留 PDF 宽高比，不按 A4 页宽：单页按容器可用宽高适配整页并居中、不放大；双页按可用宽高缩放整组并垂直居中，高度不同时居中对齐。页面、文档与文本项缓存按内容指纹区分，图片 URL 带 `contentKey`（旧记录回退 mtime）：头尾/大小或指纹变化会换缓存，保留时间戳且仅中间字节变化时可能复用（见 FTR-045）。目录优先显示书签，按 `level` 缩进；原版点击书签按页跳转，不依赖 chapterId；无书签回退页码章节。重排模式仍按章节跳转。翻页同步当前页章节，笔记与进度按当前页记录，避免页码归属错位。搜索/笔记点击跳到该页；选段可预填伴读或当前页建笔记。跨格式分页、滚轮翻页与双页笔记边界见 [FTR-019](FTR-019-paged-reading.md)。面板重挂载按当前章节重建视觉，不退文本分页。翻页保留当前页直到新页解码，加载提示仅在首次或空页时出现。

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

Host 接受 0.5–3 的 scale，工具栏缩放按钮限制在 1–3，默认 1.5；页码必须是 1..pageCount；超过 2000 页、渲染失败、非法页码都返回明确错误，不写半截缓存。缓存总量超过 500 MB 时按修改时间淘汰。页面尺寸只由 PDF 页面与视觉容器决定，不按 A4 比例裁切或加边；容器尺寸变化会重新适配。页面组在上下内边距之间垂直居中，双页高度不同时各页居中对齐。单页或双页显示受可用高度限制时，继续提高缩放只增加 PNG 分辨率，显示高度保持在可用高度。文本层坐标由 PDF.js 文本项换算，和图片可能有 1–2px 偏差；CJK 字体度量不完美时仍可选择，但高亮可能偏移。页面是 PDF.js 光栅化结果，不是 MuPDF，复杂 PDF 的像素级效果不保证。JBIG2/JPX 图片需要 PDF.js WASM 解码器；`wasmUrl` 指向依赖包内 `wasm/`，页面缓存带渲染版本，旧版本缓存会自动失效。页面图片本身不参与配色，只有页面周围背景与选区颜色由 FTR-011 控制。书签解析失败或条目没有有效页目标时，该条目不会显示；整本书没有书签时仍显示页码目录。文档缓存替换或裁剪时，进行中的渲染与裁剪持有引用，引用释放后才销毁旧 loadingTask，避免并发请求渲染出错。

## 验收与测试

- 正常：单页 PDF 渲染出 PNG、页面尺寸与页数正确，文本项包含原文（`render_pdf_page_png`）。
- 正常：PDF.js 的 JBIG2/OpenJPEG WASM 资源随依赖存在（`pdfjs_wasm_decoder_assets_are_present`）。
- 正常：PDF 书签按层级和页目标解析为 outline（`parse_pdf_outline_hierarchy`）。
- 失败：越界页码或非法缩放被拒绝（`pdf_page_rejects_out_of_range`）。
- 边界：文档被替换或裁剪时，进行中的渲染完成前不销毁旧文档（`pdf_renderer_defers_destroy_until_active_render_finishes`、`pdf_renderer_defers_pruned_document_until_render_finishes`）。
- 正常：按章节恢复 PDF 的视觉目标，文本格式或缺失章节返回空（`visual_target_restores_pdf_page`）。
- 正常：单/双页默认单页并跨书持久化（`reading_preferences_default_single_paged`、`reading_preferences_are_global_and_validate_values`）。
- 边界：PDF 页 URL、视觉器与渲染缓存按内容指纹失效（`visual_reader_urls_use_content_key`、`pdf_visual_cache_uses_content_key`、`pdf_renderer_reloads_when_content_key_changes`）。
