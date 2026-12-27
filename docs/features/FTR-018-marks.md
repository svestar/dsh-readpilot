# 批注与书签

- **ID：** FTR-018
- **名称：** 批注与书签
- **状态：** active
- **代码：** `src/host/modules/notes/store.ts`（`validateNewNote`、`normalizeNote`、`createNotesStore`）；`src/client/modules/notes/use-notes.ts`（`useNotes`）；`src/client/modules/reader/SelectionNote.ts`（`SelectionToolbar`、`NoteDialog`）；`src/client/modules/reader/use-selection-dismiss.ts`（`useSelectionDismiss`）；`src/client/modules/reader/use-reader-find.ts`（`useReaderFind`）；`src/client/modules/sidebar/use-sidebar-reader.ts`（`useSidebarReader`）；`src/client/modules/notes/NotesBodyView.ts`（`NotesBody`）；`src/client/modules/notes/bookmark-label.ts`（`bookmarkContext`）；`src/client/modules/notes/bookmark-current.ts`（`bookmarkTarget`、`findCurrentBookmark`）
- **测试：** `tests/marks.test.ts`；`tests/notes.test.ts`；`tests/reader-bar.test.ts`；`tests/selection-toolbar.test.ts`；`tests/selection-dismiss.test.ts`；`tests/data-corruption.test.ts`；`tests/notes-stale-reload.test.ts`

## 行为

选中正文后五色栏可创建空正文 `kind:'annotation'` 批注（划线）。点“批注”编辑正文、颜色或删除，空正文仍为纯划线。`note` 存批注正文，`annotation` 只存书签页码。工具栏按选区挂 `document.body`；译文不显示；点外部（含 iframe）关闭，再划显示。保存/删除后刷新。切书/卸载失效待完成选区编辑；保存前校验编辑书，旧书选区不入新书。PDF 划线合并同页相邻/重叠矩形，避免断口叠色；PDF 页码取目录同页项，否则取不晚于目标页的最近章节。控制栏书签按钮按页切换：无书签保存 `kind:'bookmark'`，同页已有则移除并显示激活态，增删可撤销；标签沿用章节标题与 PDF 页码。侧栏笔记分批注/书签：批注显示颜色、引文与正文，书签显示章节与页码可跳转；标签按书签章节解析。标记 `chapterUnresolved` 的批注保留但不绘制、不跳转，列表显示章节无法对应；撤销保留标记。

## 接口与代码映射

`createNotesStore` 存于单书 JSON，`validateNewNote` 校验新批注；UI 读写见“代码”。

## 约束与失败行为

颜色只接受 `yellow|green|blue|pink|purple`，非法值报错。旧记录缺 `kind`/`color` 按 `annotation`/`yellow` 读取，旧 `highlight`/`note` 归一为 `annotation` 且正文取 `note` 或 `annotation`，不主动改写文件；备份恢复先限定原始形状（`note`/`annotation` 仅字符串，`kind`/`color` 限合法值）再校验归一化结果，上述旧形状仍接受，类型错误按 `data-corrupt` 拒绝。书签标签非空，入口用章节标题，更新空白标签报 `invalid-note` 并保留原标签。批注正文最多 4000 字，与引用共用锚点。正文为空仍保留颜色与划线；书签只记章节与偏移，不画高亮。批注文件损坏时报 `data-corrupt` 且不覆盖原文件，不当空数组重置。

## 验收与测试

- 正常：多色批注、编辑颜色与正文、创建书签区分（`highlight_and_bookmark_lifecycle`）。
- 正常：正文为空的批注保持合法并显示为划线（`annotation_with_empty_note_is_a_highlight`）。
- 正常：PDF 书签按当前页所属目录章节显示章节名（`bookmark_uses_pdf_outline_chapter`）。
- 正常：PDF 划线矩形不重叠、相邻项合并（`pdf_highlight_rects_do_not_overlap`、`pdf_highlight_rects_merge_overlap`）。
- 边界：PDF 页码映射到不晚于目标页的最近章节（`pdf_chapter_maps_page_to_preceding_toc_entry`）。
- 正常：当前页书签显示移除态，再次点击移除并可撤销（`current_bookmark_matches_page_and_pdf_label`、`reader_bar_marks_current_page_bookmark`）。
- 边界：书签标签使用自身章节/页码，不随当前阅读页变化（`bookmark_label_stays_with_its_chapter`）。
- 边界：选区含译文时不显示批注与划线入口（`selection_toolbar_hides_note_and_highlight_for_translation`）。
- 边界：关闭工具栏后再划词不恢复提示词子菜单（`selection_toolbar_resets_preset_menu_after_dismiss`）。
- 边界：点击工具栏外清空选区，卸载时移除监听（`selection_dismiss_clears_on_outside_pointerdown_and_detaches_on_cleanup`）。
- 失败：批注文件 JSON 损坏时读取与添加报错，原文件不被覆盖（`notes_corrupt_file_fails_add_and_leaves_bytes_untouched`）。
- 边界：无法对应的批注显示章节无法对应而不显示同 id 新章节（`notes_body_shows_unresolved_chapter_label`）。
- 边界：空白书签标签更新被拒，划线仍可清空正文（`bookmark_update_keeps_label_nonempty`）。
- 边界：旧书选区 RPC 迟到不打开新书编辑框（`stale_open_note_editor_is_discarded_after_switching_book`）。
