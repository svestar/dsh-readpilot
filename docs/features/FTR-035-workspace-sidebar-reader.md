# 工作区侧边栏阅读

- **ID：** FTR-035
- **名称：** 工作区侧边栏阅读
- **状态：** active
- **代码：** `src/client/modules/sidebar/SidebarReaderView.ts`；`src/client/modules/sidebar/use-sidebar-reader.ts`（`useSidebarReader`）；`src/client/modules/sidebar/use-sidebar-resource.ts`（`useSidebarResource`）；`src/client/modules/sidebar/use-sidebar-progress.ts`（`useSidebarProgress`）；`src/client/modules/sidebar/navigation.ts`（`prefillCompanionQuote`、`tocUsesPages`、`sidebarModeFor`）；`src/client/modules/translation/session-state.ts`（`translationEnabledForBook`）；`src/client/modules/reader/resource.ts`；`src/client/modules/reader/SelectionNote.ts`；`src/client/plugin.ts`；`src/host/api.ts`；`src/host/lib/fs-json.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-visual.ts`
- **测试：** `tests/api-companion.test.ts`；`tests/client-assembly.test.ts`；`tests/progress-sync.test.ts`；`tests/sidebar-reader.test.ts`；`tests/reader-resource.test.ts`

## 行为

工作区对话右侧栏引导页有“阅读”入口，按会话反查关联书籍；无关联书显示空状态。有书时默认与主阅读器一致：本书启用重排用文字，PDF/EPUB 默认原版，扫描版强制原版；两种模式可切换：

- 文字：所有格式走文本重排，复用分页/图片/表格渲染。
- 原版：EPUB 原书 iframe，PDF 页面位图；TXT/Markdown 无原版。PDF 翻页同步章节且不重置视觉页。

打开按已存进度定位：按章节 id 与 `chapterFraction` 建锚点；扫描版 PDF 按百分比反推页码。进度只在用户翻页或跳转后回写广播，主阅读随之重定位；被动打开与落定不写。模式切换先生成锚点。侧栏按资源沿用会话翻译开关，主区从书库清除。顶栏“目录”悬浮覆盖正文区（`Toc`），不改排版；文字按章节跳转，PDF 原版与扫描版按页跳转，再点按钮或遮罩关闭。Tab 类型声明 `dsh-resource://dsh-readpilot/**`；工具卡或外部用 `openResource` 打开地址，优先按地址。批注块内定位见 [FTR-055](FTR-055-sidebar-note-locate.md)。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` | 侧栏阅读器 |
| `prefillCompanionQuote` | `src/client/modules/sidebar/navigation.ts:prefillCompanionQuote` | 选段写入会话输入框 |
| `translationEnabledForBook` | `src/client/modules/translation/session-state.ts:translationEnabledForBook` | 沿用会话翻译开关（FTR-053） |
| `parseReaderResource` / `buildReaderResource` | `src/client/modules/reader/resource.ts:parseReaderResource`；`buildReaderResource` | 解析/生成阅读地址 |

## 约束与失败行为

侧栏单页。原版仅 EPUB/PDF；TXT/Markdown 强制文字。“问伴读”优先 `insertQuote`。划线/批注复用主存储。反查最近；归档、移出或未配置为空。

## 验收与测试

- 正常：会话反查同一本书，未知会话为空（`session_book_reverses_companion_mapping`）。
- 边界：仅用户翻页或跳转后写进度；原版 EPUB 末页为章末 100%（`sidebar_progress_writes_only_after_user_navigation`、`sidebar_epub_last_page_percent_reaches_book_end`）。
- 正常：注册 `dsh-readpilot` 侧栏 Tab 与“阅读”入口（`client_assembly_registers_sidebar_reader_tab`）。
- 正常：进度事件只接受含书/章节/比例/来源的载荷（`progress_sync_reads_only_well_formed_sidebar_events`）。
- 正常：PDF 章节更新保留视觉页，换书重置（`sidebar_pdf_visual_keeps_current_page_when_chapter_updates`）。
- 正常：默认模式跟随重排偏好，扫描版强制原版（`sidebar_mode_follows_the_main_reader_default`）。
- 正常：PDF 原版/扫描版目录按页跳，文本按章节（`sidebar_toc_uses_pages_for_pdf_original`）。
- 正常：“问伴读”优先原生引用，否则退回 `> …` 草稿（`sidebar_companion_quote_uses_native_quote_insertion`、`sidebar_companion_quote_falls_back_to_the_draft`）。
- 正常：资源地址往返生成/解析书、章节与偏移，其他 origin 返回 null（`reader_resource_roundtrips_book_chapter_offset`）。
- 正常：侧栏章节 offset 按整章文本比例（`sidebar_offset_fraction_uses_joined_chapter_text_length`）。
