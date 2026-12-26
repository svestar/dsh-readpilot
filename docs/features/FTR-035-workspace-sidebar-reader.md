# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`；`src/client/modules/sidebar/use-sidebar-resource.ts`；`src/client/modules/sidebar/use-sidebar-progress.ts`；`src/client/modules/sidebar/navigation.ts`；`src/client/modules/translation/session-state.ts`；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/SelectionNote.ts`；`src/client/plugin.ts`；`src/host/api.ts`；`src/host/lib/fs-json.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-visual.ts`；`src/client/modules/reader/screen.ts`（`openProgressTarget`）
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/sidebar-sync.test.ts`；`tests/reader-resource.test.ts`；`tests/sidebar-reader-sync.test.ts`；`tests/sidebar-progress-intent.test.ts`；`tests/progress-precision.test.ts`；`tests/sidebar-pdf-book-switch.test.ts`；`tests/client-request-races.test.ts`；`tests/reader-progress-recovery.test.ts`；`tests/sidebar-target-regressions.test.ts`

## 行为

会话反查书。随主：重排文字或原版翻页保视觉。锚：章/`chapterFraction`、扫描百分比/PDF 精度。显式资源地址优先于进度；原版 PDF 跳章、同书换地址与会话跟随同步视觉页。未命中 `open` 取新，`readingProgress` 失败用旧。仅导航写：目标书/章/位，旧渲染留提交；失败取消/离书丢弃；滚轮标记累计按书隔离；防抖不重写；未测/未知页不写；切书清旧、未知页不截，到达夹页目标。刷新跟目标页，未变留本地；复用详情，换书重开；未对应/缺失退首项、不套旧比例；迟到响应不越书清锁；Tab `dsh-resource://` 优先；批注 [FTR-055](FTR-055-sidebar-note-locate.md)。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`SidebarReader`|`src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader`|阅读器|

## 约束与失败行为

单页；原版仅EPUB/PDF；未知章不跨章；伴读优先 `insertQuote`；批注复用；反查最近，归档/移出/未配置；换书丢旧章响应。

## 验收与测试

- （`session_book_reverses_companion_mapping`）（`sidebar_session_sync_reuses_loaded_book_without_reopening`）（`sidebar_session_progress`）（`reader_resource_roundtrips_book_chapter_offset`）
- （`sidebar_progress_writes_only_after_user_navigation`）（`sidebar_epub_last_page_percent_reaches_book_end`）（`sidebar_target_chapter_ignores_stale_render`）（`sidebar_resource_failure`）（`sidebar_scan_pdf_progress_roundtrips_large_page_count`）（`sidebar_turn_unknown_chapter`）（`sidebar_stale_chapter_response_is_discarded`）
- （`sidebar_ignores_unresolved_or_missing_progress_chapter`）（`host_progress_unlocks`）（`sidebar_progress_unlocks`）（`late_state_keeps_lock`）
- （`sidebar_pdf_visual_keeps_current_page_when_chapter_updates`）
- 边界：显式章优先于进度，无显式章按进度页，同章不用旧进度页；同页多目录项保留显式章，原版 PDF 跳章/同书换地址/切重排同步或清视觉页（`sidebar_explicit_pdf_chapter_wins_over_saved_progress`、`sidebar_pdf_without_explicit_chapter_still_uses_saved_progress_page`、`sidebar_explicit_pdf_chapter_ignores_progress_page_within_the_same_chapter`、`sidebar_pdf_same_book_chapter_jump_keeps_original_visual_chapter`、`sidebar_same_book_explicit_chapter_update_moves_pdf_visual`、`sidebar_same_page_toc_explicit_chapter_update_keeps_target`、`sidebar_original_pdf_resource_update_to_reflow_keeps_target_chapter`、`sidebar_session_follow_pdf_progress_keeps_target_chapter`）。
