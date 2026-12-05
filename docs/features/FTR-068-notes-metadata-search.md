# 笔记与元数据检索

- **ID：** FTR-068
- **名称：** 笔记与元数据检索
- **状态：** active
- **代码：** `src/shared/contracts/search.ts`（`SearchHit`、`LocalSkippedSource`、`SearchResult`）；`src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/local-sources.ts`（`searchAnnotations`、`searchLongNotes`、`searchMetadata`）；`src/host/modules/search/tools.ts`（`reader_search`）
- **测试：** `tests/search-notes.test.ts`；`tests/search-local-failures.test.ts`；`tests/search-scope.test.ts`；`tests/tools.test.ts`

## 行为

`reader_search` / `search` 用 `targets` 选择 `text`（默认）、`annotations`、`notes`、`metadata`。结果统一为带 `kind` 的 `matches`，按目标顺序分组；`offset`/`limit` 对合并列表分页，`truncated` 表示存在未返回结果。结果完整性由 `truncated` 与 `localSkipped` 共同判断。

批注命中带 `noteId`、`noteKind`、书/章、引文/批注、片段与 `source`/`locator`/`jumpUrl`，匹配引文、批注和书签标签；长笔记命中带 `noteId`、`noteKind`、书、标题、路径与片段，匹配标题和正文；元数据命中带书、字段（`title`/`author`/`tag`）、值与片段，作者仅在书名/标签未命中时解析。

`normalized=true` 对四类目标都忽略空白与标点。`chapter` 只限制批注；长笔记与元数据指定章节时不返回。

本地结果带实际检查书数 `localBooksScanned`/`localBooksTotal` 与 `localTruncated`；批注来源解析、长笔记读取、作者解析或书库元数据读取失败不中断检索，失败项进入 `localSkipped`，同一本书可因不同原因出现多条。书库元数据失败只缺标签。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 目标校验、分页与来源组合 |
| `searchAnnotations` / `searchLongNotes` / `searchMetadata` | `src/host/modules/search/local-sources.ts:searchAnnotations`；`src/host/modules/search/local-sources.ts:searchLongNotes`；`src/host/modules/search/local-sources.ts:searchMetadata` | 批注、长笔记与元数据匹配 |
| `reader_search` | `src/host/modules/search/tools.ts:reader_search` | 暴露 `targets` 与 `offset` |

## 约束与失败行为

`targets` 只能取 text/annotations/notes/metadata 且非空，否则 `invalid-search-target`；`offset` 必须是非负整数且不超过 5000，否则 `invalid-search-offset`。非 text 目标缺本地来源返回 `search-source-unavailable`。book 范围搜索该书；library 最多检查 20 本书，超过则 `truncated=true`。本地目标额外返回 `localBooksScanned`/`localBooksTotal`、`localTruncated` 与 `localSkipped`；`booksScanned`/`booksTotal` 仍描述正文 Provider。正文语义见 FTR-066；本地失败只跳过并登记。

## 验收与测试

- 正常路径：四类命中按目标分组，默认只搜正文；批注与长笔记带 noteId，批注带 locator/source，引文/批注文本/书签标签与书名/标签/作者可命中（`search_targets_annotations_and_long_notes`、`search_defaults_to_text_and_keeps_text_hits_only`、`search_annotations_match_quotes_notes_and_bookmarks`、`search_targets_metadata_fields`、`metadata_search_defers_author_parse_and_reports_parse_failures`）。
- 正常路径：`offset` 分页与 `truncated` 对齐，`localBooksScanned` 反映实际检查书数（`search_supports_offset_and_truncation_for_annotations`、`local_books_scanned_reports_actual_work`）。
- 边界：章节范围只限制批注，长笔记不返回（`search_chapter_scope_filters_annotations_and_skips_book_level_targets`）。
- 边界：非法 targets/offset、缺少本地来源被拒绝（`search_rejects_invalid_targets_and_offset`、`search_local_targets_require_sources`）。
- 边界：批注/长笔记读取、作者解析、批注来源解析与书库元数据失败进入 `localSkipped`（`local_search_reports_skipped_annotation_sources`、`local_search_reports_skipped_long_note_files`、`annotations_report_source_parse_failures`、`metadata_continues_when_library_meta_fails`）。
- 正常路径：工具层可执行批注检索且保留 text 默认（`tools_read_bounded`）。
