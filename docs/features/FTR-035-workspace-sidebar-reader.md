# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`；`src/client/modules/sidebar/use-sidebar-resource.ts`；`src/client/modules/sidebar/use-sidebar-progress.ts`；`src/client/modules/sidebar/navigation.ts`；`src/client/modules/translation/session-state.ts`；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/SelectionNote.ts`；`src/client/plugin.ts`；`src/host/api.ts`；`src/host/lib/fs-json.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-visual.ts`；`src/client/modules/reader/screen.ts`（`openProgressTarget`）
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/sidebar-sync.test.ts`；`tests/reader-resource.test.ts`；`tests/sidebar-reader-sync.test.ts`；`tests/sidebar-progress-intent.test.ts`；`tests/progress-precision.test.ts`；`tests/sidebar-pdf-book-switch.test.ts`；`tests/client-request-races.test.ts`；`tests/reader-progress-recovery.test.ts`

## 行为

会话反查书。随主：重排文字/PDF/EPUB/扫描原版，翻页保视觉。锚：章/`chapterFraction`、扫描百分比、PDF 精度。未命中 `open` 取新，`readingProgress` 失败用旧。仅导航写：目标定书/章/位，旧渲染留提交；失败/取消/离书丢弃；滚轮标记/累计按书隔离；防抖不重写；未测/未知页不写；切书清旧，未知页不截，到达夹页/目标。刷新跟目标页，未变留本地；复用详情，换书重开；未对应/缺失退首项提示，不套旧比例/页；Tab `dsh-resource://` 优先；批注 [FTR-055](FTR-055-sidebar-note-locate.md)。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`SidebarReader`|`src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader`|阅读器|

## 约束与失败行为

单页；原版仅EPUB/PDF；未知章不跨章；伴读优先 `insertQuote`；批注复用；反查最近，归档/移出/未配置；换书丢弃旧章响应。

## 验收与测试

- （`session_book_reverses_companion_mapping`）（`sidebar_session_sync_reuses_loaded_book_without_reopening`）（`sidebar_session_progress`）（`reader_resource_roundtrips_book_chapter_offset`）（`sidebar_offset_fraction_uses_joined_chapter_text_length`）（`client_assembly_registers_sidebar_reader_tab`）（`progress_sync_reads_only_well_formed_sidebar_events`）
- （`sidebar_progress_writes_only_after_user_navigation`）（`sidebar_epub_last_page_percent_reaches_book_end`）（`sidebar_target_chapter_ignores_stale_render`）（`sidebar_resource_failure`）（`sidebar_jump_before_count`）（`sidebar_scan_pdf_progress_roundtrips_large_page_count`）（`sidebar_turn_unknown_chapter`）（`sidebar_stale_chapter_response_is_discarded`）
- （`sidebar_ignores_unresolved_or_missing_progress_chapter`）（`host_progress_unlocks_chapter`）（`sidebar_progress_unlocks_chapter`）
- （`sidebar_pdf_visual_keeps_current_page_when_chapter_updates`）（`sidebar_mode_follows_the_main_reader_default`）（`sidebar_toc_uses_pages_for_pdf_original`）（`sidebar_companion_quote_uses_native_quote_insertion`）（`sidebar_companion_quote_falls_back_to_the_draft`）
- （`sidebar_reuses_progress`）（`sidebar_resource_progress`）（`reading_progress_slim`）（`sidebar_pending_progress_kept`）（`sidebar_progress_tokens`）（`sidebar_epub_unmeasured`）（`sidebar_effect_deps`）
- （`sidebar_pdf_switch_jump`）（`sidebar_pdf_intent_clamp`）（`sidebar_pdf_pending_jump_clamp`）
