# PDF 文本抽取

- **ID：** FTR-007
- **名称：** PDF 文本
- **状态：** active
- **代码：** `src/host/modules/reading/formats/pdf/index.ts`（`parsePdf`）；`src/host/modules/reading/formats.ts`（`parseBookAsync`）
- **测试：** `tests/pdf.test.ts`；`tests/pdf-destroy.test.ts`

## 行为

打开 PDF 时，Host 用 `pdfjs-dist` 的 legacy build 逐页读取文本层，按文本项的纵坐标分行、横坐标排序拼接，生成以“第 N 页”为标题的章节，每个章节带 `page` 页码；块按空行拆成段落。书籍标题优先取 PDF metadata 的 `Title`，缺失时用文件名；作者取 `Author`。最多处理 2000 页，超过时抛 `ReaderError`（`pdf-too-many-pages`）；没有文本层时返回空章节，由上层提示“无可提取文本”。文本页继续参与目录、检索、笔记与伴读。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parsePdf` | `src/host/modules/reading/formats/pdf/index.ts:parsePdf` | 读取 PDF 文本层并生成页章节 |
| `wrapPdfParseError` | `src/host/modules/reading/formats/pdf/index.ts:wrapPdfParseError` | 只把 PDF.js 已知的密码/格式异常转为业务错误并保留 cause |
| `parseBookAsync` | `src/host/modules/reading/formats.ts:parseBookAsync` | 按格式分派到 PDF 解析器 |

## 约束与失败行为

只抽取文本层，不做像素渲染、OCR 或版面还原；扫描版 PDF 没有文本层，返回空章节。点线目录行或“1.2 标题 页码”编号行占多数的页面会被识别为目录页并跳过，不进入正文章节；编号目录行要求标题含任意 Unicode 字母（拉丁、西里尔、希腊、韩文、日文假名、中日韩文字等），纯数字或纯标点行（如“2024 12 3456”）不按目录处理。双栏、连字、页眉页脚、表格可能导致文本顺序或空格不准确，这是本版接受的限制。超过 2000 页或文件超过 100 MB 抛错（页数超限为 `ReaderError` / `pdf-too-many-pages`；`invalid-pdf` 仍用于渲染参数与页越界）；PDF.js 抛 `PasswordException` 时以 `ReaderError`（`encrypted-pdf`）拒绝，损坏格式（`InvalidPDFException`、`FormatError`，含 worker `wrapReason` 包装成 `UnknownErrorException` 且 `details` 标明格式原因）以 `corrupt-pdf` 拒绝，均保留原始异常为 `cause`，不泄露底层错误详情；未知内部异常（如 `TypeError` 或 `details` 非格式原因）不包装，由上层按 500 脱敏；解析失败时释放 PDF 文档对象；释放（`destroy()`）拒绝不覆盖原始分类错误，正常解析成功时释放失败仍返回结果。PDF.js 的字体/画布警告不影响文本抽取。

## 验收与测试

- 正常路径：单页文本 PDF 抽取出的文本包含原始内容，章节页码为 1（`parse_pdf_extracts_page_text`）。
- 边界：无文本层的 PDF 返回空章节（`parse_pdf_without_text_returns_no_chapters`）。
- 正常路径：多页按阅读顺序编号（`parse_pdf_numbers_pages_in_reading_order`）。
- 失败：超过页数上限的文档以业务错误 `pdf-too-many-pages` 拒绝（`parse_pdf_rejects_documents_over_page_limit`）。
- 失败：损坏的 PDF 字节以业务错误 `corrupt-pdf` 拒绝并保留 PDF.js 原始 cause（`parse_pdf_rejects_corrupt_pdf_files`）；仅已知格式/密码异常被包装，内部 `TypeError` 等未知异常原样透传（`parse_pdf_wraps_only_known_format_errors`）；真实 PDF.js 页树损坏包装为 `UnknownErrorException`+`details` 时同样映射 `corrupt-pdf` 并保留 cause（`parse_pdf_maps_pdfjs_wrapped_format_errors`）。
- 失败：加密或需要密码的 PDF 以业务错误 `encrypted-pdf` 拒绝并保留 cause（`parse_pdf_rejects_password_protected_pdf`）。
- 失败：加载抛出可分类错误且 `destroy()` 拒绝时仍以原始 `corrupt-pdf`/`encrypted-pdf`/`pdf-too-many-pages` 错误拒绝（`parse_pdf_destroy_failure_keeps_classified_error`）。
- 正常：解析成功但 `destroy()` 拒绝时仍返回解析结果（`parse_pdf_destroy_failure_keeps_success`）。
- 正常路径：编号目录页被识别并跳过，不生成正文章节（`parse_pdf_skips_numbered_toc_pages`）。
- 正常路径：俄文、希腊文、韩文、日文假名与中文标题的编号目录页同样被识别并跳过（`parse_pdf_skips_multilingual_numbered_toc_pages`）。
- 负向：纯数字表格行页面不被当作目录页跳过（`parse_pdf_keeps_numeric_table_pages`）。
