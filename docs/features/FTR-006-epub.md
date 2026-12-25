# EPUB 文本

- **ID：** FTR-006
- **名称：** EPUB 文本
- **状态：** active
- **代码：** `src/host/modules/reading/formats/epub/index.ts`（`parseEpub`）；`src/host/modules/reading/formats.ts`（`parseBookAsync`）；`src/host/modules/reading/formats/epub/html.ts`（`imageBlock`、`tableRows`）
- **测试：** `tests/epub.test.ts`；`tests/epub-direct-text.test.ts`

## 行为

打开 EPUB 时，Host 用 `jszip` 解压，读取 `META-INF/container.xml` 找到 OPF，按 manifest 与 spine 顺序读取章节 XHTML。目录优先使用 manifest 中 `properties` 含 `nav` 的导航文档，其次使用 NCX，最后回退到章节内的首个标题。XHTML 先移除 script/style/noscript/template，再按 DOM 顺序提取 h1–h6、p、blockquote、pre、li、img、table 块，未知容器的直接文本节点也生成 p 块；图片保留 zip 内相对路径与 alt，供阅读器通过 `epub-asset` 显示；表格提取普通行列的单元格文本；实体与空白由 DOM 解析处理。章节标题优先取目录项，缺失时取首个标题或“第 N 章”；没有文本块的 spine 项跳过。书名与作者取 OPF metadata 的 dc:title、dc:creator，书名缺失时用文件名。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseEpub` | `src/host/modules/reading/formats/epub/index.ts:parseEpub` | 解压 EPUB、解析 OPF/spine/目录并生成章节 |
| `parseBookAsync` | `src/host/modules/reading/formats.ts:parseBookAsync` | 按格式分派到 EPUB 解析器 |
| `imageBlock` | `src/host/modules/reading/formats/epub/html.ts:imageBlock` | 解析章节内图片的相对路径与 alt |
| `tableRows` | `src/host/modules/reading/formats/epub/html.ts:tableRows` | 把表格普通行列提取为二维文本 |

## 约束与失败行为

不渲染原书 CSS、字体，不处理 DRM；图片提取为 image 块，由阅读器按需加载；表格忽略 rowspan/colspan、嵌套表格与 caption。压缩包条目超过 10000、总解压超过 200 MB、单条超过 50 MB 时抛 `ReaderError`（`book-too-large`）；缺少 container.xml、OPF，OPF 根节点不是 package，缺少 manifest/spine 或 manifest 有条目但 spine 解析为空（spine 为空或 itemref 全部无效），压缩条目解压失败，压缩包损坏或加密，都抛 `ReaderError`（`invalid-epub`）并返回明确错误，不生成空书；压缩包解析与条目解压错误保留原始异常为 `cause`。目录与 spine 不一致时以 spine 顺序为准，目录只提供标题。

## 验收与测试

- 正常路径：按 nav 目录解析出章节标题、spine 顺序、正文块、图片块与表格块（`parse_epub_nav_toc`）。
- 失败：加密压缩包、损坏压缩包与无效 OPF 作为业务错误 `invalid-epub` 拒绝（`parse_epub_rejects_encrypted_archive_with_business_error`；`parse_epub_rejects_invalid_archive_with_business_error`；`parse_epub_rejects_invalid_opf_with_business_error`）。
- 失败：OPF 缺少 manifest/spine 或 spine 无有效条目作为业务错误 `invalid-epub` 拒绝（`parse_epub_rejects_opf_missing_manifest_or_spine`）；manifest 有条目但 spine 为空或 itemref 全部无效同样拒绝（`parse_epub_rejects_manifest_without_valid_spine_items`）。
- 失败：损坏的必需或可选压缩条目解压失败作为业务错误 `invalid-epub` 拒绝并保留原始 cause（`parse_epub_rejects_corrupt_entries_with_business_error`）。
- 失败：超过大小上限的压缩包作为业务错误 `book-too-large` 拒绝（`parse_epub_rejects_oversized_archive_with_business_error`）。
- 边界：未知容器的直接文本节点生成段落块，旧 v14 空缓存升级后重解析不丢字（`parse_epub_collects_direct_text_nodes_in_unknown_containers`、`epub_direct_text_old_cache_rebuilds_and_opens`）。
