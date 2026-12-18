# 快捷键面板

- **ID：** FTR-077
- **名称：** 快捷键面板
- **状态：** active
- **代码：** `src/client/modules/shortcuts/ShortcutPanel.ts`（`ShortcutPanel`）；`src/client/modules/shortcuts/shortcut-catalog.ts`（`SHORTCUT_COMMANDS`、`shortcutCommandStates`）；`src/client/modules/shortcuts/shortcut-panel-store.ts`（`openShortcutPanel`、`publishShortcutPanel`）；`src/client/modules/reader/shortcuts.ts`（`readerShortcut`）；`src/client/modules/reader/use-reader-shortcuts.ts`（`useReaderShortcuts`）；`src/client/modules/reader/register-shortcuts.ts`（`registerShortcuts`）
- **测试：** `tests/shortcut-panel.test.ts`；`tests/shortcuts.test.ts`

## 行为

阅读页按 `?` 打开快捷键面板。面板列出全部命令（书内搜索、书签、沉浸、翻页、关闭搜索、清除选区、面板自身与两个宿主命令）、每个命令的按键和当前可用状态；不可用的命令标出原因：扫描版没有文本层（含宿主搜索与书签命令）、滚动模式不翻页、当前没有打开的搜索或选区。面板打开期间阅读页不再处理按键，关闭交给宿主弹窗的 Esc 与关闭按钮。

翻页命令带「打开设置」，面板底部有「阅读设置」；点击后关闭面板并打开阅读设置抽屉，可直接切换滚动与分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `ShortcutPanel` | `src/client/modules/shortcuts/ShortcutPanel.ts:ShortcutPanel` | 面板结构：按键、命令、状态与设置跳转 |
| `SHORTCUT_COMMANDS` | `src/client/modules/shortcuts/shortcut-catalog.ts:SHORTCUT_COMMANDS` | 命令清单、按键与对应设置 |
| `shortcutCommandStates` | `src/client/modules/shortcuts/shortcut-catalog.ts:shortcutCommandStates` | 按当前上下文算出每个命令的可用状态与原因 |
| `openShortcutPanel` | `src/client/modules/shortcuts/shortcut-panel-store.ts:openShortcutPanel` | 打开面板 |
| `publishShortcutPanel` | `src/client/modules/shortcuts/shortcut-panel-store.ts:publishShortcutPanel` | 阅读页发布当前可用状态与设置入口 |
| `readerShortcut` | `src/client/modules/reader/shortcuts.ts:readerShortcut` | 把 `?` 映射为打开面板 |
| `useReaderShortcuts` | `src/client/modules/reader/use-reader-shortcuts.ts:useReaderShortcuts` | 监听按键、发布状态并打开面板 |
| `registerShortcuts` | `src/client/modules/reader/register-shortcuts.ts:registerShortcuts` | 把面板注册到 `shell.overlay` |

## 约束与失败行为

- 面板注册在 `shell.overlay`，不依赖主面板是否挂载；没有阅读页状态时 `?` 打不开面板。
- 焦点在输入框、`contenteditable`，或带 Ctrl/Cmd、Alt 与输入法组合期间不触发。
- 不改变既有按键行为、RPC 与工具 schema；离开阅读页或阅读面板卸载时面板关闭。
- 设置入口只在阅读页提供；宿主快捷键设置由宿主自己管理，面板只标注命令是否已注册。

## 验收与测试

- 正常路径：命令清单覆盖插件内按键与两个宿主命令（`shortcut_panel_lists_every_command`）。
- 正常路径：可用状态随扫描版、滚动模式、搜索与选区变化（`shortcut_panel_marks_current_availability`）。
- 边界：扫描版 PDF 同时把宿主搜索与书签命令标为不可用（`shortcut_panel_disables_host_commands_on_scanned_pdf`）。
- 边界：没有阅读页状态时打不开，重复打开不重复通知，离开阅读页自动关闭（`shortcut_panel_store_opens_closes_and_publishes`）。
- 正常路径：`?` 打开面板，输入态与修饰键下不触发（`reader_shortcuts_open_the_panel_with_question_mark`）。
