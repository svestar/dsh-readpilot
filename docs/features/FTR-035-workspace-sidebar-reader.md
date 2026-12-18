# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`（`useSidebarReader`）；`src/client/modules/sidebar/use-sidebar-resource.ts`（`useSidebarResource`）；`src/client/modules/sidebar/use-sidebar-progress.ts`（`useSidebarProgress`）；`src/client/modules/sidebar/navigation.ts`（`prefillCompanionQuote`、`tocUsesPages`、`sidebarModeFor`）；`src/client/modules/translation/session-state.ts`（`translationEnabledForBook`）；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/SelectionNote.ts`；`src/client/plugin.ts`；`src/host/api.ts`；`src/host/lib/fs-json.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-visual.ts`
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/sidebar-sync.test.ts`；`tests/reader-resource.test.ts`；`tests/sidebar-reader-sync.test.ts`

## 行为

侧栏“阅读”按会话反查书籍，无关联空。默认随主阅读：重排用文字，PDF/EPUB 原版，扫描版强制原版；原版 EPUB iframe/PDF 位图；PDF 翻页同步章节不重置视觉页。

定位：章节 id 与 `chapterFraction` 建锚，扫描版按百分比反推。缓存静态字段：会话缓存未命中取 `open` 进度，命中取最新；进度读轻量 `readingProgress`，不调完整 `state`，失败回退旧值。仅导航后回写广播；待写意图用 token，被动刷新不丢，章节/布局重排定时器，旧定时器不提交旧章，提交后不重写；未测量 EPUB 不写。同书进度刷新扫描 PDF 跟随目标页，未变保留本地页；同书复用详情，换书重开。沿用翻译。目录覆盖正文（`Toc`），按章/页跳转。Tab 声明 `dsh-resource://dsh-readpilot/**`；`openResource` 优先地址。批注：[FTR-055](FTR-055-sidebar-note-locate.md)。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`SidebarReader`|`src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader`|阅读器|
|`prefillCompanionQuote`|`src/client/modules/sidebar/navigation.ts:prefillCompanionQuote`|选段引用|
|`translationEnabledForBook`|`src/client/modules/translation/session-state.ts:translationEnabledForBook`|翻译开关|
|`parseReaderResource`|`src/client/modules/reader/resource.ts:parseReaderResource`|地址读写|

## 约束与失败行为

侧栏单页；原版仅 EPUB/PDF；“问伴读”优先 `insertQuote`；批注复用主存储；反查最近，归档/移出/未配置为空。

## 验收与测试

- 反查/同书复用/地址（`session_book_reverses_companion_mapping`）、（`sidebar_session_sync_reuses_loaded_book_without_reopening`）、（`sidebar_session_progress`）、（`reader_resource_roundtrips_book_chapter_offset`）、（`sidebar_offset_fraction_uses_joined_chapter_text_length`）；Tab/入口/进度事件（`client_assembly_registers_sidebar_reader_tab`）、（`progress_sync_reads_only_well_formed_sidebar_events`）。
- 导航写进度、EPUB 末页 100%（`sidebar_progress_writes_only_after_user_navigation`）、（`sidebar_epub_last_page_percent_reaches_book_end`）。
- 视觉页与目录/模式/引用（`sidebar_pdf_visual_keeps_current_page_when_chapter_updates`）、（`sidebar_scan_pdf_sync`）、（`sidebar_mode_follows_the_main_reader_default`）、（`sidebar_toc_uses_pages_for_pdf_original`）、（`sidebar_companion_quote_uses_native_quote_insertion`）、（`sidebar_companion_quote_falls_back_to_the_draft`）。
- 详情复用、轻量进度、翻页/待写/依赖与未测量（`sidebar_reuses_progress`）、（`sidebar_resource_progress`）、（`reading_progress_slim`）、（`sidebar_pending_progress_kept`）、（`sidebar_progress_tokens`）、（`sidebar_epub_unmeasured`）、（`sidebar_effect_deps`）。
