# 阅读态与阅读控制栏

- **ID：** FTR-074
- **名称：** 阅读态与阅读控制栏
- **状态：** active
- **代码：** `src/client/styles/reader.ts`（`READER_STYLES`）；`src/client/styles/tokens.ts`（`TOKEN_STYLES`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）；`src/client/modules/reader/ReaderBar.ts`（`ReaderBar`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/paging.ts`（`pageJumpTarget`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-epub-paging.ts`（`useEpubPaging`）；`src/client/modules/reader/use-reader-preferences.ts`（`useReaderPreferences`）；`src/client/modules/reader/shortcuts.ts`（`readerShortcut`）；`src/client/modules/reader/use-reader-shortcuts.ts`（`useReaderShortcuts`）
- **测试：** `tests/paging.test.ts`；`tests/shortcuts.test.ts`；`tests/styles.test.ts`；`tests/epub-paging.test.ts`；`tests/reader-bar.test.ts`

## 行为

阅读页只常驻正文，翻页、书签、翻译、缩放与操作历史收进贴顶的阅读控制栏，不悬浮覆盖正文。主阅读器与工作区侧栏共用控制栏，直接展示翻页、翻译与历史，主阅读器提供书签，窄时隐藏位置和缩放，并保持单行。

沉浸模式让目录、伴读栏与顶栏让位，正文占满整行，控制栏保持显示；鼠标移入或键盘聚焦时顶栏恢复。按 `I` 或点顶栏按钮切换，换书自动退出，进出都按锚点保持当前页。

页码输入框可直接跳页，文本、EPUB 与 PDF 都可输入页码跳页，非法或越界值失焦回正。视口不超过 760px 时目录改为覆盖正文的抽屉，选中条目后自动收起。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `READER_STYLES` | `src/client/styles/reader.ts:READER_STYLES` | 贴顶控制栏布局、单行与容器查询收敛 |
| `TOKEN_STYLES` | `src/client/styles/tokens.ts:TOKEN_STYLES` | 沉浸模式单列网格与顶栏显隐 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 窄视口目录抽屉与侧栏容器 |
| `ReaderBar` | `src/client/modules/reader/ReaderBar.ts:ReaderBar` | 控制栏内容、页码输入与失焦回正 |
| `ReaderBodyView` | `src/client/modules/reader/ReaderBodyView.ts:ReaderBodyView` | 控制栏挂在正文之前并接三种分页的跳页回调 |
| `pageJumpTarget` | `src/client/modules/reader/paging.ts:pageJumpTarget` | 页码换算页索引并裁剪越界 |
| `useEpubPaging` | `src/client/modules/reader/use-epub-paging.ts:useEpubPaging` | EPUB 跳页直接落到目标页并同步滚动 |
| `useReaderPreferences` | `src/client/modules/reader/use-reader-preferences.ts:useReaderPreferences` | 沉浸开关与换书复位 |
| `readerShortcut` | `src/client/modules/reader/shortcuts.ts:readerShortcut` | `I` 键映射沉浸动作 |

## 约束与失败行为

控制栏在正常文档流中，不参与分页几何；收窄或进出沉浸只触发重新测量并按锚点恢复位置。主阅读器与工作区侧栏都按容器宽度收敛控制栏的次要控件。跳页目标不是有限数时放弃跳转；页码小于 1 或超过总页数时裁剪到边界页。沉浸模式隐藏目录、伴读与顶栏，但控制栏保持显示；退出后布局与页码恢复原状。样式表是注入 `document.head` 的模板字符串，字符串内不得出现反引号，否则模板提前结束、插件无法激活。

## 验收与测试

- 正常路径：页码换算到页索引并裁剪越界值（`page_jump_target`）。
- 正常路径：EPUB 跳页直接落到目标页而不是只翻一页（`epub_jump_lands_on_the_requested_page`）。
- 正常路径：EPUB 逐页翻页仍只走一页（`epub_step_still_turns_one_page`）。
- 正常路径：`I` 键映射到沉浸动作（`reader_shortcuts_map_keys`）。
- 边界：输入框内与带修饰键时不触发快捷键（`reader_shortcuts_ignore_typing_and_modifiers`）。
- 边界：样式字符串不含反引号，模板字面量不会被提前结束（`style_sheets_carry_no_backticks`）。
- 边界：阅读控制栏贴顶排在正文之前，不悬浮覆盖正文（`reader_bar_is_docked_above_the_reading_surface`）。
- 正常路径：翻译、历史与书签直接显示，PDF 原版保留缩放操作组（`reader_bar_shows_translation_and_history_inline`、`reader_bar_main_mode_keeps_actions_in_bar`）。
