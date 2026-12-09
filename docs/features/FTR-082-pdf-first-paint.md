# PDF 首屏与翻页时序

- **ID：** FTR-082
- **名称：** PDF 首屏与翻页时序
- **状态：** active
- **代码：** `src/host/modules/reading/visual/pdf.ts`（`measurePage`、`PdfPageSize`）；`src/host/modules/reading/assets.ts`（`pageView`）；`src/shared/contracts/reading.ts`（`PageViewRequest`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/screen.ts`（`pdfVisual`、`adaptivePdfScale`、`pdfPageUrl`）；`src/client/modules/reader/pdf-viewport.ts`（`publishPdfViewport`、`pdfViewport`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）
- **测试：** `tests/pdf-visual.test.ts`；`tests/pdf-visual-timing.test.ts`

## 行为

打开或翻到 PDF 页时，Client 先取页面原始尺寸，尺寸一到就渲染页面图片并预取下一跨页，文本项在后台补齐：文本层、划线、搜索高亮与选区在文本项到达后生效，图片不再等文本层。默认缩放按正文容器可用宽高与页面宽高比计算：页面宽度占列宽 85%，同时不让位图高度超出可用高度，结果夹在 1–3；用户手动缩放后写入本地偏好并保持，不再被自适应覆盖。翻页时预取下一页的尺寸与图片，同一本书、同一 mtime、同一页的尺寸请求只发一次。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `measurePage` | `src/host/modules/reading/visual/pdf.ts:measurePage` | 只读页面视口尺寸与页数，不渲染、不取文本项、不读写缓存 |
| `pageView` | `src/host/modules/reading/assets.ts:pageView` | `textItems: false` 时只回尺寸与页数 |
| `PageViewRequest` | `src/shared/contracts/reading.ts:PageViewRequest` | `pageView` 的可选入参契约 |
| `useVisual` | `src/client/modules/reader/use-visual.ts:useVisual` | 尺寸先行、文本项补齐、自适应缩放与翻页预取 |
| `adaptivePdfScale` | `src/client/modules/reader/screen.ts:adaptivePdfScale` | 按容器与页面宽高算初始缩放 |
| `pdfVisual` / `pdfPageUrl` | `src/client/modules/reader/screen.ts:pdfVisual` | PDF 视觉目标与页面图片地址 |
| `publishPdfViewport` | `src/client/modules/reader/pdf-viewport.ts:publishPdfViewport` | 发布正文容器可用尺寸 |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | 量容器尺寸，渲染图片与文本层 |

## 约束与失败行为

`pageView` 省略 `textItems` 时行为不变；为 `false` 时返回该缩放下未取整的视口尺寸与页数，`textItems` 为空数组，旧调用与旧客户端不受影响。Host 仍只接受 0.5–3 的 scale，页码必须是 1..pageCount。尺寸请求固定用 scale=1，Client 按最终缩放换算并向上取整，文本项到达时不改尺寸，页面不重排。自适应缩放每本书只决定一次；容器尺寸晚到时先按当前缩放出图，测到后重跑一次。容器尺寸通道保存最近一次量到的正文容器，面板与侧栏同时挂载时以最后量到的一方为准。预取失败或过期不影响当前页：尺寸缓存丢弃失败项，图片地址按书、页、缩放与 mtime 区分，翻到时再按需请求。当前页文本项请求失败仍按加载失败处理并显示错误。

默认显示方式定为整页可见：自适应缩放取「按宽」与「按高」的较小值，宽而矮的正文列里由高度卡住，页面占列高约 93%、占列宽约 59%，两侧留白是预期结果。不做「按宽度适配 + 页内纵向滚动」，因为那会让一次看不到整页。

## 验收与测试

- 正常：只量尺寸不写页面缓存（`pdf_page_measure_returns_size_without_text`）。
- 失败：量尺寸拒绝越界页码与非法缩放（`pdf_page_measure_rejects_out_of_range`）。
- 兼容：只回尺寸时不带文本项，省略参数时仍带（`page_view_size_only_skips_text_items`）。
- 正常：尺寸到达即可出图，文本项后到再补（`pdf_size_request_precedes_text_items`）。
- 正常：默认缩放按容器宽度自适应（`pdf_auto_scale_follows_container_width`）。
- 边界：手动缩放写入偏好后不被自适应覆盖（`pdf_manual_zoom_survives_auto_scale`）。
- 正常：翻页预取下一页图片且尺寸请求不重复（`pdf_prefetch_warms_next_page_once`）。
- 边界：预取失败不影响当前页（`pdf_prefetch_failure_keeps_current_page`）。
- 正常：页面宽度占列宽 85% 并受高度约束（`pdf_adaptive_scale_fits_column_width`）。
- 边界：自适应缩放夹取与兜底（`pdf_adaptive_scale_clamps_and_falls_back`）。
- 正常：手动缩放优先于兜底缩放（`pdf_visual_prefers_manual_scale`）。
- 正常：图片地址与容器尺寸通道（`pdf_page_url_and_viewport_channel`）。
