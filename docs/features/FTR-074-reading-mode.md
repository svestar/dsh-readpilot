# 阅读态与阅读控制栏

- **ID：** FTR-074
- **名称：** 阅读态与阅读控制栏
- **状态：** active
- **代码：** `src/client/styles/reader.ts`（`READER_STYLES`）；`src/client/styles/tokens.ts`（`TOKEN_STYLES`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）；`src/client/modules/reader/ReaderBar.ts`（`ReaderBar`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/paging.ts`（`pageJumpTarget`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-epub-paging.ts`（`useEpubPaging`）；`src/client/modules/reader/use-reader-preferences.ts`（`useReaderPreferences`）；`src/client/modules/reader/shortcuts.ts`（`readerShortcut`）；`src/client/modules/reader/use-reader-shortcuts.ts`（`useReaderShortcuts`）
- **测试：** `tests/paging.test.ts`；`tests/shortcuts.test.ts`；`tests/styles.test.ts`；`tests/epub-paging.test.ts`；`tests/reader-bar.test.ts`

## 行为

阅读页常驻正文，翻页、书签、翻译、缩放与历史收进贴顶控制栏，不悬浮覆盖正文。主阅读器与侧栏共用，展示翻页、翻译与历史，主阅读器有书签，窄时隐藏位置和缩放并保持单行。

沉浸让目录、伴读与顶栏让位，正文占满，控制栏保持；鼠标移入或键盘聚焦恢复顶栏。按 `I` 或点按钮切换，换书退出，进出按锚点保持当前页。

页码输入框可跳页，文本、EPUB 与 PDF 均支持，非法或越界值失焦回正。视口不超过 760px 时目录改为覆盖正文抽屉，选中后收起。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `READER_STYLES` | `src/client/styles/reader.ts:READER_STYLES` | 控制栏布局与容器收敛 |
| `TOKEN_STYLES` | `src/client/styles/tokens.ts:TOKEN_STYLES` | 沉浸网格与顶栏显隐 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 窄视口目录与侧栏容器 |
| `ReaderBar` | `src/client/modules/reader/ReaderBar.ts:ReaderBar` | 控制栏与页码输入 |
| `ReaderBodyView` | `src/client/modules/reader/ReaderBodyView.ts:ReaderBodyView` | 挂控制栏与分页跳页 |
| `pageJumpTarget` | `src/client/modules/reader/paging.ts:pageJumpTarget` | 页码换算裁剪 |
| `useEpubPaging` | `src/client/modules/reader/use-epub-paging.ts:useEpubPaging` | EPUB 跳页滚动 |
| `useReaderPreferences` | `src/client/modules/reader/use-reader-preferences.ts:useReaderPreferences` | 沉浸开关与换书复位 |
| `readerShortcut` | `src/client/modules/reader/shortcuts.ts:readerShortcut` | `I` 键映射沉浸 |

## 约束与失败行为

控制栏在文档流，不参与分页几何；收窄或进出沉浸只重测并按锚点恢复位置。两侧阅读器按容器宽度收敛次要控件。页码非有限或越界时裁剪/放弃。沉浸隐藏目录、伴读与顶栏，控制栏保持；退出恢复。样式表为注入 `document.head` 的模板字符串，不得含反引号，否则插件无法激活。

## 验收与测试

- 正常：页码换算与越界裁剪（`page_jump_target`）。
- 正常：EPUB 跳页到目标页（`epub_jump_lands_on_the_requested_page`）。
- 正常：EPUB 逐页只走一页（`epub_step_still_turns_one_page`）。
- 正常：`I` 键映射到沉浸动作（`reader_shortcuts_map_keys`）。
- 边界：输入框与修饰键不触发快捷键（`reader_shortcuts_ignore_typing_and_modifiers`）。
- 边界：样式不含反引号（`style_sheets_carry_no_backticks`）。
- 边界：控制栏贴顶排在正文前，不悬浮覆盖（`reader_bar_is_docked_above_the_reading_surface`）。
- 正常：翻译/历史/书签直显，PDF 原版保留缩放（`reader_bar_shows_translation_and_history_inline`、`reader_bar_main_mode_keeps_actions_in_bar`）。
- 正常：EPUB 边界翻页失败恢复状态（`epub_chapter_turn_failure_restores_state`）。
- 正常：EPUB 滚动跟踪与恢复比例（`epub_scroll_mode_tracks_and_restores_fraction`）。
- 边界：窄屏媒体查询含全部移动覆盖（`panel_narrow_media_query_keeps_mobile_overrides_inside`）。
