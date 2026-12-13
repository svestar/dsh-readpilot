# 阅读态与浮动控件

- **ID：** FTR-074
- **名称：** 阅读态与浮动控件
- **状态：** active
- **代码：** `src/client/styles/reader.ts`（`READER_STYLES`）；`src/client/styles/tokens.ts`（`TOKEN_STYLES`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）；`src/client/modules/reader/ReaderBar.ts`（`ReaderBar`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/paging.ts`（`pageJumpTarget`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-epub-paging.ts`（`useEpubPaging`）；`src/client/modules/reader/use-reader-preferences.ts`（`useReaderPreferences`）；`src/client/modules/reader/shortcuts.ts`（`readerShortcut`）；`src/client/modules/reader/use-reader-shortcuts.ts`（`useReaderShortcuts`）
- **测试：** `tests/paging.test.ts`；`tests/shortcuts.test.ts`；`tests/styles.test.ts`；`tests/epub-paging.test.ts`

## 行为

阅读页只常驻正文，翻页、翻译、缩放与操作历史收进悬浮在阅读区底部的胶囊，不再占用文档流高度。原文与 PDF 整页模式在底部预留胶囊高度，末行与页脚不会被遮住。阅读列变窄时胶囊按容器宽度逐级隐藏历史、位置与缩放，始终保持单行不截断。

沉浸模式让目录、伴读栏与顶栏全部让位，正文占满整行；鼠标移入或键盘聚焦时顶栏与胶囊恢复。按 `I` 或点顶栏按钮切换，换书自动退出，进出都按锚点保持当前页。

页码输入框可直接跳页，文本、EPUB 与 PDF 都接受目标页码，回车提交；越界或非法输入在失焦时回正到当前页。视口不超过 760px 时目录改为覆盖正文的抽屉，选中条目后自动收起。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `READER_STYLES` | `src/client/styles/reader.ts:READER_STYLES` | 胶囊绝对定位、单行与容器查询收敛 |
| `TOKEN_STYLES` | `src/client/styles/tokens.ts:TOKEN_STYLES` | 沉浸模式单列网格与顶栏显隐 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 窄视口目录抽屉 |
| `ReaderBar` | `src/client/modules/reader/ReaderBar.ts:ReaderBar` | 胶囊内容、页码输入与失焦回正 |
| `ReaderBodyView` | `src/client/modules/reader/ReaderBodyView.ts:ReaderBodyView` | 胶囊挂在正文之后并接三种分页的跳页回调 |
| `pageJumpTarget` | `src/client/modules/reader/paging.ts:pageJumpTarget` | 页码换算页索引并裁剪越界 |
| `useEpubPaging` | `src/client/modules/reader/use-epub-paging.ts:useEpubPaging` | EPUB 跳页直接落到目标页并同步滚动 |
| `useReaderPreferences` | `src/client/modules/reader/use-reader-preferences.ts:useReaderPreferences` | 沉浸开关与换书复位 |
| `readerShortcut` | `src/client/modules/reader/shortcuts.ts:readerShortcut` | `I` 键映射沉浸动作 |
| `ReaderBookView` | `src/client/modules/reader/ReaderBookView.ts:ReaderBookView` | 窄视口选中目录后收起 |

## 约束与失败行为

胶囊不参与分页几何：分页仍按容器实测宽度推导，收窄或进出沉浸只触发重新测量并按锚点恢复位置。正文底部按 `--rp-reader-bar-clearance` 统一预留间距，原版与 PDF 整页模式因此不会把末行压在胶囊下面。跳页目标不是有限数时放弃跳转；页码小于 1 或超过总页数时裁剪到边界页。沉浸模式只隐藏目录与伴读而不卸载，退出后布局与页码恢复原状。样式表是注入 `document.head` 的模板字符串，字符串内不得出现反引号，否则模板提前结束、插件无法激活。

## 验收与测试

- 正常路径：页码换算到页索引并裁剪越界值（`page_jump_target`）。
- 正常路径：EPUB 跳页直接落到目标页而不是只翻一页（`epub_jump_lands_on_the_requested_page`）。
- 正常路径：EPUB 逐页翻页仍只走一页（`epub_step_still_turns_one_page`）。
- 正常路径：`I` 键映射到沉浸动作（`reader_shortcuts_map_keys`）。
- 边界：输入框内与带修饰键时不触发快捷键（`reader_shortcuts_ignore_typing_and_modifiers`）。
- 边界：样式字符串不含反引号，模板字面量不会被提前结束（`style_sheets_carry_no_backticks`）。
- 边界：正文底部为浮动胶囊预留间距，末行不被遮住（`reading_surfaces_leave_room_for_the_floating_bar`）。
