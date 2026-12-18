# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`（`useSidebarReader`）；`src/client/modules/sidebar/use-sidebar-resource.ts`（`useSidebarResource`）；`src/client/modules/sidebar/use-sidebar-progress.ts`（`useSidebarProgress`）；`src/client/modules/sidebar/navigation.ts`（`prefillCompanionQuote`、`tocUsesPages`、`sidebarModeFor`）；`src/client/modules/translation/session-state.ts`（`translationEnabledForBook`）；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/SelectionNote.ts`；`src/client/plugin.ts`；`src/host/api.ts`；`src/host/lib/fs-json.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-visual.ts`
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/sidebar-sync.test.ts`；`tests/reader-resource.test.ts`

## 行为

侧栏“阅读”按会话反查书籍，无关联为空。默认跟随主阅读：本书重排用文字，PDF/EPUB 原版，扫描版强制原版；文字全格式重排，复用分页/图片/表格；原版 EPUB iframe/PDF 位图，TXT/MD 无原版，PDF 翻页同步章节不重置视觉页。

打开按已存定位：章节 id 与 `chapterFraction` 建锚，扫描版按百分比反推页；复用详情缓存静态字段，进度取 `sessionBook`/`state` 最新值。仅用户翻页/跳转后回写广播，主阅读跟随；被动打开与落定不写；待写意图跨章节/布局保留，稳定后按目标章提交。同书切换/刷新复用详情不重开 `open`；换书重开。切模式先生成锚点；未测量 EPUB 进度/锚点按章首 0，已测量单页为章末。沿用翻译开关。顶栏“目录”覆盖正文（`Toc`），不改排版；文字按章节、PDF 原版/扫描版按页跳转，点关闭。Tab 声明 `dsh-resource://dsh-readpilot/**`；工具卡/外部 `openResource` 打开，优先地址。批注见 [FTR-055](FTR-055-sidebar-note-locate.md)。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` | 阅读器 |
| `prefillCompanionQuote` | `src/client/modules/sidebar/navigation.ts:prefillCompanionQuote` | 选段引用 |
| `translationEnabledForBook` | `src/client/modules/translation/session-state.ts:translationEnabledForBook` | 翻译开关 |
| `parseReaderResource` / `buildReaderResource` | `src/client/modules/reader/resource.ts:parseReaderResource`；`buildReaderResource` | 地址读写 |

## 约束与失败行为

侧栏单页；原版仅 EPUB/PDF，TXT/MD 文字；“问伴读”优先 `insertQuote`；划线/批注复用主存储；反查最近，归档/移出/未配置为空。

## 验收与测试

- 反查/同书复用（`session_book_reverses_companion_mapping`、`sidebar_session_sync_reuses_loaded_book_without_reopening`）。
- 仅导航写进度；EPUB 末页 100%（`sidebar_progress_writes_only_after_user_navigation`、`sidebar_epub_last_page_percent_reaches_book_end`）。
- Tab/入口（`client_assembly_registers_sidebar_reader_tab`）；进度事件（`progress_sync_reads_only_well_formed_sidebar_events`）。
- PDF 换章留视觉页（`sidebar_pdf_visual_keeps_current_page_when_chapter_updates`）。
- 默认模式（`sidebar_mode_follows_the_main_reader_default`）；目录按页（`sidebar_toc_uses_pages_for_pdf_original`）。
- 引用/草稿（`sidebar_companion_quote_uses_native_quote_insertion`、`sidebar_companion_quote_falls_back_to_the_draft`）。
- 地址往返（`reader_resource_roundtrips_book_chapter_offset`）；offset 比例（`sidebar_offset_fraction_uses_joined_chapter_text_length`）。
- 详情复用、翻页不回写旧页、跨变化提交、未测量不写（`sidebar_reuses_progress`、`sidebar_resource_progress`、`sidebar_pending_progress_kept`、`sidebar_epub_unmeasured`）。
