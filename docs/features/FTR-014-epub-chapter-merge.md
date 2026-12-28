# EPUB 章节合并

- **ID：** FTR-014
- **名称：** EPUB 章节合并
- **状态：** active
- **代码：** `src/host/modules/reading/formats/epub/index.ts`（`parseEpub`、`isTitleOnly`）；`src/host/api.ts`（`open`）；`src/host/modules/reading/open.ts`（`skip`）
- **测试：** `tests/epub.test.ts`

## 行为

EPUB 的 spine 是文件清单，不总是逻辑章节：封面、书名页或只有标题的短页常单独成为一个 spine 项。解析时，某项章节字数不超过 60（按各块文本以空行拼接计数），且没有超过 40 字的 `p` 块时，视为标题页（引用、表格等块不套用这项长段落过滤）。连续标题页依次并入其后的首个非 `skip` 章节：

- 保留该项的章节槽位与 id，供旧进度/笔记锚点继续解析；
- 把标题页的块前置合并到下一章，下一章成为实际阅读章节；
- 标题页标记 `skip`，`open` 返回的目录和 `reader_open` 工具不显示它；
- 标题页自身在目录中有非泛化标题时，用它命名合并后的章节；`封面`、`Cover`、`Title Page`、`目录` 等泛化标题不覆盖正文标题。

这样不会出现“点第一章只看到一页标题，翻页就跳下一章”，也不会改写 EPUB 原文件或解压资源。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseEpub` | `src/host/modules/reading/formats/epub/index.ts:parseEpub` | 解析 spine，识别标题页并把块合并到下一章 |
| `isTitleOnly` | `src/host/modules/reading/formats/epub/index.ts:isTitleOnly` | 按章节字数与 `p` 块长度判断标题页 |
| `open` | `src/host/api.ts:open` | 过滤 `skip` 章节，返回可见目录 |

## 约束与失败行为

标题页判定按章节字数与长 `p` 块过滤，过长的页面或存在超过 40 字 `p` 块的页面不合并。标题页槽位保留，旧 `chapterId` 仍能定位；但该槽位不再出现在目录中。旧缓存升级时，标题页上的旧引用按 [FTR-015](FTR-015-text-encoding.md) 迁移到吸收其正文的可见章节；只有未迁移或无法消歧的记录仍留在 `skip` 槽位，可打开但不能从目录跳转。合并后的章节 `chars` 包含标题页文字；`skip` 槽位 `chars` 设为 0，避免全书字数重复统计。解析缓存版本随规则变化递增，旧缓存会自动重建；不修改源 EPUB。

## 验收与测试

- 正常路径：标题页被标记 `skip`，下一章包含标题页文字并保留正文标题（`parse_epub_merges_title_only_spine_page`）。
- 边界：标题页可见文字超过 60 字时不合并（`parse_epub_keeps_title_page_over_char_limit`）。
- 边界：标题页含超过 40 字 `p` 块时不合并（`parse_epub_keeps_title_page_with_long_paragraph`）。
- 正常路径：标题页自身有非泛化目录标题时，合并后的章节使用该标题（`parse_epub_uses_title_page_toc_title`）。
- 正常路径：普通 EPUB 的目录、块顺序与字数保持原行为（`parse_epub_nav_toc`）。
