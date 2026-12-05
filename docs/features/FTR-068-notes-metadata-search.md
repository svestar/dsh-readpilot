# 笔记与元数据检索

- **ID：** FTR-068
- **名称：** 笔记与元数据检索
- **状态：** active
- **代码：** `src/shared/contracts/search.ts`（`SearchTarget`、`SearchHit`、`AnnotationSearchHit`、`LongNoteSearchHit`、`MetadataSearchHit`、`SearchResult`）；`src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/local-sources.ts`（`searchAnnotations`、`searchLongNotes`、`searchMetadata`）；`src/host/modules/search/tools.ts`（`reader_search`）；`src/client/modules/reader/use-search.ts`（`useSearch`）
- **测试：** `tests/search-notes.test.ts`；`tests/search-scope.test.ts`；`tests/tools.test.ts`

## 行为

`reader_search` / `search` 通过 `targets` 选择检索目标：`text`（正文，默认）、`annotations`（批注与书签）、`notes`（长笔记）、`metadata`（书名、作者、标签）。结果统一为带 `kind` 的 `matches` 数组，按 text → annotations → notes → metadata 分组排序；`offset` 与 `limit` 对合并后的列表分页，`truncated` 表示任一目标被截断、书扫描达到上限或分页后仍有剩余。

批注命中包含 `noteId`、`noteKind`、书/章、`quote`、`note`、片段，以及 FTR-067 的 `source`/`locator`/`jumpUrl`；匹配范围是引文、批注文本和书签标签。长笔记命中包含 `noteId`、`noteKind`、书、标题、路径和命中片段，匹配标题与正文。元数据命中包含书、字段（`title`/`author`/`tag`）、值和片段；书名与标签来自书库状态，作者需要解析书籍，解析失败时跳过作者但仍返回书名与标签。

`normalized=true` 对四类目标都忽略空白与标点。`chapter` 只限制批注；长笔记与元数据是书籍级目标，指定章节时不返回命中。UI 搜索面板暂不传 `targets`，仍只搜正文。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchTarget` / `SearchHit` | `src/shared/contracts/search.ts:SearchTarget`；`src/shared/contracts/search.ts:SearchHit` | 目标枚举与四类命中的统一契约 |
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 目标校验、分页、Provider 与本地来源组合 |
| `searchAnnotations` | `src/host/modules/search/local-sources.ts:searchAnnotations` | 批注/书签匹配与来源 |
| `searchLongNotes` | `src/host/modules/search/local-sources.ts:searchLongNotes` | 长笔记标题与正文匹配 |
| `searchMetadata` | `src/host/modules/search/local-sources.ts:searchMetadata` | 书名、作者、标签匹配 |
| `reader_search` | `src/host/modules/search/tools.ts:reader_search` | 暴露 `targets` 与 `offset` |

## 约束与失败行为

`targets` 必须是非空数组且只含四个枚举值，否则返回 `invalid-search-target`；`offset` 必须是非负整数，最大 5000，否则返回 `invalid-search-offset`。未提供本地来源时请求非 text 目标返回 `search-source-unavailable`。book 范围搜索该书的批注/长笔记/元数据；library 范围最多检查 20 本书，超过则 `truncated=true`。`booksScanned`/`booksTotal` 仍描述正文 Provider；请求本地目标时额外返回 `localBooksScanned`/`localBooksTotal`。正文的 Provider 错误语义、结果校验与解析预算见 FTR-066；本地来源读取失败时跳过单条/单本，不中断整个检索。所有字段为新增，旧调用不传 `targets` 时行为与结果形状保持正文语义。

## 验收与测试

- 正常路径：批注与长笔记在同一结果中按目标分组，批注带 noteId、locator 与 source（`search_targets_annotations_and_long_notes`）。
- 正常路径：引文、批注文本和书签标签都可命中（`search_annotations_match_quotes_notes_and_bookmarks`）。
- 正常路径：书名、标签与作者元数据可命中（`search_targets_metadata_fields`）。
- 正常路径：默认只搜正文，未请求的批注不会混入（`search_defaults_to_text_and_keeps_text_hits_only`）。
- 边界：`offset` 分页、`limit` 与 `truncated` 对齐（`search_supports_offset_and_truncation_for_annotations`）。
- 边界：章节范围只限制批注，长笔记不返回（`search_chapter_scope_filters_annotations_and_skips_book_level_targets`）。
- 边界：非法 targets/offset 被拒绝，缺少本地来源时报错（`search_rejects_invalid_targets_and_offset`、`search_local_targets_require_sources`）。
- 正常路径：工具层可执行批注检索且保留 text 默认（`tools_read_bounded`）。
