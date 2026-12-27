# 键盘快捷键

- **ID：** FTR-029
- **名称：** 键盘快捷键
- **状态：** active
- **代码：** `src/client/modules/reader/shortcuts.ts`（`readerShortcut`、`READER_SHORTCUT_DEFAULTS`）；`src/client/modules/reader/use-reader-shortcuts.ts`（`useReaderShortcuts`）；`src/client/modules/reader/register-shortcuts.ts`（`registerShortcuts`）
- **测试：** `tests/shortcuts.test.ts`

## 行为

阅读页获得焦点时支持键盘操作。上一页/下一页：← / →、PageUp / PageDown、空格；`f` 或 Ctrl/Cmd+F 打开书内搜索；`b` 在当前阅读位置切换书签：未设置时添加，当前页已有书签时移除；Esc 优先关闭搜索，没有搜索时清除选段工具条。翻页键只在分页模式生效：PDF 与分页 EPUB 翻页，滚动模式交给浏览器原生滚动；TXT/Markdown 只有分页模式响应。快捷键作用于当前书籍与当前章节，不改变阅读模式或配色。焦点在按钮、summary、链接等可交互元素上时不拦截按键，保留原生激活。长按产生的重复按键事件忽略，不重复翻页、开关沉浸或增删书签。宿主提供 `shortcuts` 服务时，Ctrl/Cmd+F 与 `b` 通过 `ctx.shortcuts.register` 注册，可在快捷键面板改键；普通 `f`、翻页、空格与 Esc 仍由 ReaderPanel 直接处理，避免宿主命令只接受单一默认绑定。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `readerShortcut` | `src/client/modules/reader/shortcuts.ts:readerShortcut` | 把按键与上下文映射为阅读动作，过滤输入态与修饰键 |
| `useReaderShortcuts` | `src/client/modules/reader/use-reader-shortcuts.ts:useReaderShortcuts` | 监听 keydown，分派翻页、搜索、书签与 Esc |

## 约束与失败行为

焦点在 `input`、`textarea`、`select`、`contenteditable` 或按钮、summary、链接等可交互元素时不触发任何快捷键，避免与输入控件和原生按钮冲突。Alt 与 Ctrl/Cmd 组合默认忽略，只保留 Ctrl/Cmd+F；输入法组合期间不响应。滚动阅读模式下 ← / → / PageUp / PageDown 不拦截。书签写入沿用笔记规则，失败时由笔记层提示，不阻断按键。搜索打开后快捷键不抢占焦点，Esc 只关闭搜索而不退出阅读页。扫描版 PDF 的宿主搜索/书签桥接同样被拦截。`shortcuts` 服务不可用或注册冲突时，搜索与书签回退到 ReaderPanel 的默认键；已注册的宿主命令在模态层打开时由宿主阻止执行。

## 验收与测试

- 正常路径：翻页、搜索、书签与 Esc 的优先级映射正确（`reader_shortcuts_map_keys`）。
- 边界：输入态、修饰键、输入法组合与滚动模式下不触发（`reader_shortcuts_ignore_typing_and_modifiers`）。
- 边界：长按重复事件不触发阅读操作（`reader_shortcuts_map_keys`、`reader_shortcuts_skip_interactive_targets_and_held_keys_in_keydown`）。
- 边界：焦点在按钮、summary、链接等可交互元素上时不触发快捷键（`reader_shortcuts_ignore_interactive_targets`、`reader_shortcuts_skip_interactive_targets_in_keydown`）。
- 边界：扫描版 PDF 的宿主搜索/书签桥接被拦截，切回非扫描版后恢复（`reader_shortcuts_block_scan_only_bridge`）。
- 正常路径：宿主命令的六种设备配置都有默认键，搜索用 primary+F、书签用 b（`reader_shortcut_defaults_cover_host_profiles`）。
