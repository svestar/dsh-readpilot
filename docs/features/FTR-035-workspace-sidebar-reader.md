# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`；`src/client/modules/sidebar/use-sidebar-resource.ts`；`src/client/modules/sidebar/use-sidebar-progress.ts`；`src/client/modules/sidebar/navigation.ts`；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/screen.ts`（`openProgressTarget`）
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/sidebar-sync.test.ts`；`tests/reader-resource.test.ts`；`tests/sidebar-reader-sync.test.ts`；`tests/sidebar-progress-intent.test.ts`；`tests/progress-precision.test.ts`；`tests/sidebar-pdf-book-switch.test.ts`；`tests/client-request-races.test.ts`；`tests/reader-progress-recovery.test.ts`；`tests/sidebar-target-regressions.test.ts`；`tests/sidebar-follow-navigation.test.ts`

## 行为

会话反查书；随主重排/原版翻页保视觉。锚：章/`chapterFraction`、扫描百分比/PDF 精度。显式地址优先；PDF 跳章/换址/跟随同步视觉页。`open` 未命中取新，`readingProgress` 失败用旧。仅导航写：目标书/章/位，旧渲染留提交；失败/离书丢弃；滚轮按书隔离；防抖不重写；未测/未知页不写；切书清旧、未知页不截，到达夹页目标。刷新跟目标页，未变留本地；复用详情，换书重开；未对应/缺失退首项、不套旧比例；迟到响应不越书清锁；Tab `dsh-resource://` 优先；批注见 [FTR-055](FTR-055-sidebar-note-locate.md)。跟随有用户导航或同书待写意图则丢弃响应；RPC 成功才清意图。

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
- 边界：显式章优先进度，无显式章按进度页，同章不用旧页；同页多目录留显式章；PDF 跳章/换址/切重排同步/清视觉（`sidebar_explicit_pdf_chapter_wins_over_saved_progress`、`sidebar_pdf_without_explicit_chapter_still_uses_saved_progress_page`、`sidebar_explicit_pdf_chapter_ignores_progress_page_within_the_same_chapter`、`sidebar_pdf_same_book_chapter_jump_keeps_original_visual_chapter`、`sidebar_same_book_explicit_chapter_update_moves_pdf_visual`、`sidebar_same_page_toc_explicit_chapter_update_keeps_target`、`sidebar_original_pdf_resource_update_to_reflow_keeps_target_chapter`、`sidebar_session_follow_pdf_progress_keeps_target_chapter`）（`sidebar_session_follow_ignores_stale_refresh_after_chapter_navigation`）（`sidebar_session_follow_keeps_pdf_page_while_progress_write_is_in_flight`）（`sidebar_session_follow_pdf_moves_visual_to_new_book_progress`）。
