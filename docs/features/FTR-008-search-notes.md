# 检索与笔记

- **ID：** FTR-008
- **名称：** 检索与笔记
- **状态：** active
- **代码：** `src/host/modules/notes/store.ts`（`createNotesStore`）；`src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/notes/notes-handlers.ts`（`createNotesHandlers`、`handleNotes`）；`src/host/register-tools.ts`（`registerTools`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/NotesBodyView.ts`（`NotesBody`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/reader/use-reader-find.ts`（`useReaderFind`）
- **测试：** `tests/notes.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

头部搜索：输入关键词调用 `search`，列出章节标题与命中片段；点击结果加载章节并滚到命中块。笔记由 `createNotesStore` 按书存入 `$DSH_HOME/dsh-readpilot/notes/<bookId>.json`；选中正文点“批注”填写保存；记录含章节、块索引、字符偏移、原文、正文与颜色，正文为空即划线。右栏“笔记”列出当前书批注（长笔记见 [FTR-020](FTR-020-long-notes.md)），点击跳回原文；删除后立即从列表移除；引文在正文高亮，点击可编辑、改色或删除，见 [FTR-012](FTR-012-note-highlight.md)。书签标题在虚拟与非虚拟列表一致，优先自定义标签，其次章节标题。模型通过 `reader_note` 的 `add`/`list`/`update`/`delete` 用同一存储。长笔记见 [FTR-020](FTR-020-long-notes.md)，本功能只覆盖批注与标记。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNotesStore` | `src/host/modules/notes/store.ts:createNotesStore` | 按书读写并校验字段与 bookId |
| `handleNotes` | `src/host/modules/notes/notes-handlers.ts:handleNotes` | 处理 list/add/update/delete RPC |
| `search` | `src/host/modules/search/service.ts:createSearch` | 返回章节与字符偏移命中 |
| `registerTools` | `src/host/register-tools.ts:registerTools` | 注册 `reader_search` 与 `reader_note` |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 搜索状态、提交、关闭、重置 |
| `SearchPanel` / `SearchAllDialog` / `NotesBody` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel`；`src/client/modules/notes/SearchPanelView.ts:SearchAllDialog`；`src/client/modules/notes/NotesBodyView.ts:NotesBody` | 搜索结果、全量弹窗与笔记列表 |

## 约束与失败行为

同一笔记文件读改写按路径串行（`enqueueWrite`），并发新增或更新不互相覆盖，见 [ADR-013](../decisions/ADR-013-write-serialization.md)。笔记只写自身数据目录；`bookId` 限 `[A-Za-z0-9_-]{1,64}` 防路径穿越；`quote`/`note` 各 ≤4000 字符，`blockIndex`/`offset` 为非负整数。搜索默认字面量，范围/归一化见 [FTR-066](FTR-066-search-scope.md)；普通查询默认 20 条、上限 50 条；截断时显示“更多条目”，弹窗以 `limit: 0` 加载当前书全部命中；全库检索最多扫描 20 本，结果带 `booksScanned`/`booksTotal`，截断或解析失败分别标记 `truncated`/`unreadable` 并列出 `unreadableBooks`。笔记不存在时删除返回 `false`，更新报错；文件损坏或非数组报错而非静默清空。笔记跳转依赖章节加载；失败保留位置并报错。

## 验收与测试

- 正常路径：新建笔记写入对应文件，含 id、章节、块、偏移与时间戳（`add_creates_record_on_disk`）。
- 正常路径：列表按创建时间倒序，更新删除后同步（`list_returns_newest_first`、`update_changes_note_and_quote_only`）。
- 边界：不同书籍的笔记互相隔离（`books_are_isolated`）。
- 正常路径：普通查询截断时 `limit: 0` 返回全部命中（`search_all_returns_all_matches`）。
- 边界：全库检索遇到解析失败时返回 `unreadable=true` 和具体失败书 `unreadableBooks`（`library_search_reports_unreadable_books`）。
- 边界：并发新增 5 条笔记仍保留全部记录，不覆盖（`concurrent_adds_keep_every_note`）。
- 正常路径：书签标题在虚拟与非虚拟列表都优先显示自定义标签（`notes_body_bookmark_title_prefers_custom_label`）。
