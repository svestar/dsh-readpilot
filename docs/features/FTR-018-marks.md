# 批注与书签

- **ID：** FTR-018
- **名称：** 批注与书签
- **状态：** active
- **代码：** `src/host/modules/notes/store.ts`（`validateNewNote`、`createNotesStore`）；`src/client/modules/notes/use-notes.ts`（`useNotes`）；`src/client/modules/reader/SelectionNote.ts`（`SelectionToolbar`、`NoteDialog`）；`src/client/modules/reader/use-selection-dismiss.ts`（`useSelectionDismiss`）；`src/client/modules/reader/use-reader-find.ts`（`useReaderFind`）；`src/client/modules/sidebar/use-sidebar-reader.ts`（`useSidebarReader`）；`src/client/modules/notes/NotesBodyView.ts`（`NotesBody`）；`src/client/modules/notes/bookmark-label.ts`（`bookmarkContext`）；`src/client/modules/notes/bookmark-current.ts`（`bookmarkTarget`、`findCurrentBookmark`）；`src/client/modules/reader/ReaderBar.ts`（`ReaderBar`）
- **测试：** `tests/marks.test.ts`；`tests/reader-bar.test.ts`；`tests/selection-toolbar.test.ts`；`tests/selection-dismiss.test.ts`

## 行为

选中正文后浮动栏提供五色；点击颜色创建正文为空的 `kind:'annotation'` 批注（即划线）。点“批注”编辑正文、颜色或删除；正文为空仍保持纯划线。`note` 保存批注正文，`annotation` 只保存书签页码。工具栏按选区定位并重测，挂 `document.body`；译文选区不显示；点击外部（含 EPUB iframe）关闭，再次划词只显示。保存/删除后刷新正文与右栏；失败保留原批注并提示。PDF 划线按文本项几何合并同页相邻/重叠矩形，避免断口或叠色。控制栏书签按钮按当前页切换：无书签时保存 `kind:'bookmark'`，同页已有书签时移除，按钮显示激活态与对应提示，添加/移除均可撤销；标签沿用章节标题与 PDF 页码标签。侧栏“笔记”按“批注、书签”分组：批注显示颜色点、引文与正文，书签显示章节名与页码并可跳转；标签按书签章节解析。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNotesStore` | `src/host/modules/notes/store.ts:createNotesStore` | 同一 JSON 中保存 annotation/bookmark |
| `validateNewNote` | `src/host/modules/notes/store.ts:validateNewNote` | 校验批注正文、颜色与书签标签 |
| `useNotes` | `src/client/modules/notes/use-notes.ts:useNotes` | 加载批注/书签、切换书签、创建批注、编辑正文与颜色 |
| `SelectionToolbar` | `src/client/modules/reader/SelectionNote.ts:SelectionToolbar` | 五种颜色入口 |
| `useSelectionDismiss` | `src/client/modules/reader/use-selection-dismiss.ts:useSelectionDismiss` | 点击外部清空选区 |
| `NotesBody` | `src/client/modules/notes/NotesBodyView.ts:NotesBody` | 批注/书签分组列表 |
| `ReaderBar` | `src/client/modules/reader/ReaderBar.ts:ReaderBar` | 当前页书签切换按钮 |

## 约束与失败行为

颜色只接受 `yellow|green|blue|pink|purple`，非法值报错。旧记录缺 `kind`/`color` 时按 `annotation`/`yellow` 读取；`highlight`/`note` 兼容，不迁移。书签必须非空标签；入口使用章节标题。批注正文最多 4000 字；引用与正文共用锚点。删除共用接口。正文为空仍保留颜色与划线；书签只记章节与偏移，不画高亮。

## 验收与测试

- 正常：创建多色批注、编辑颜色与正文、创建书签并区分（`highlight_and_bookmark_lifecycle`）。
- 正常：正文为空的批注保持合法并显示为划线（`annotation_with_empty_note_is_a_highlight`）。
- 正常：PDF 书签按当前页所属目录章节显示章节名（`bookmark_uses_pdf_outline_chapter`）。
- 正常：PDF 混排划线矩形不重叠、相邻项合并（`pdf_highlight_rects_do_not_overlap`、`pdf_highlight_rects_merge_overlap`）。
- 正常：当前页书签入口显示移除态，再次点击移除并可撤销（`current_bookmark_matches_page_and_pdf_label`、`reader_bar_marks_current_page_bookmark`）。
- 边界：书签标签使用自身章节/页码，不随当前阅读页变化（`bookmark_label_stays_with_its_chapter`）。
- 边界：选区包含译文时不显示批注与划线入口（`selection_toolbar_hides_note_and_highlight_for_translation`）。
- 边界：关闭工具栏后再次划词不恢复提示词子菜单（`selection_toolbar_resets_preset_menu_after_dismiss`）。
- 边界：点击工具栏外清空选区，卸载时移除监听（`selection_dismiss_clears_on_outside_pointerdown_and_detaches_on_cleanup`）。
