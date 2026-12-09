# 宿主快捷键注册降级

- **ID：** FTR-078
- **名称：** 宿主快捷键注册降级
- **状态：** active
- **代码：** `src/client/modules/reader/register-shortcuts.ts`（`registerShortcuts`）；`src/client/modules/reader/shortcut-bridge.ts`（`hostShortcutFailures`、`recordHostShortcutFailure`、`hostShortcutFailureLines`）；`src/client/modules/reader/shortcuts.ts`（`shortcutBlocked`）；`src/client/modules/help/HelpManual.ts`（`HelpManual`）
- **测试：** `tests/shortcut-panel.test.ts`；`tests/shortcuts.test.ts`

## 行为

宿主快捷键命令 `dsh-readpilot.search` 与 `dsh-readpilot.bookmark` 注册失败，或宿主没有 `shortcuts` 服务时，失败原因登记到 `hostShortcutFailures`，控制台告警保留。快捷键面板把对应宿主命令标为不可用并给出原因，宿主拒绝时带上宿主的错误文本；帮助手册「快捷键」主题同步列出没有注册成功的命令。

按键不会因为注册失败而失效：失败命令不在已注册集合里，Ctrl/Cmd+F 与 `b` 回到插件内处理。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `registerShortcuts` | `src/client/modules/reader/register-shortcuts.ts:registerShortcuts` | 注册宿主命令，成功与失败都登记状态并返回清理函数 |
| `hostShortcutFailures` | `src/client/modules/reader/shortcut-bridge.ts:hostShortcutFailures` | 未注册成功的宿主命令与原因 |
| `recordHostShortcutFailure` | `src/client/modules/reader/shortcut-bridge.ts:recordHostShortcutFailure` | 登记一条失败原因 |
| `hostShortcutFailureLines` | `src/client/modules/reader/shortcut-bridge.ts:hostShortcutFailureLines` | 生成帮助手册里的失败说明行 |
| `shortcutBlocked` | `src/client/modules/reader/shortcuts.ts:shortcutBlocked` | 决定按键归宿主命令还是插件内处理 |
| `HelpManual` | `src/client/modules/help/HelpManual.ts:HelpManual` | 在「快捷键」主题下列出失败命令 |

## 约束与失败行为

- 注册仍放在 `ctx.effect`，成功与失败都返回清理函数，卸载时清除登记。
- 不改变宿主命令的 id、默认键、regions 与 resolve 契约；失败只影响标注与按键归属。
- 失败原因只用于界面展示，不写回宿主，不改变任何 RPC、工具 schema 或权限。
- 扫描版仍按既有规则屏蔽搜索与书签，与宿主注册状态无关。

## 验收与测试

- 正常路径：宿主命令未注册时搜索与书签回退到插件内处理（`reader_shortcuts_fall_back_when_the_host_command_is_missing`）。
- 边界：注册被拒或宿主缺服务时面板把宿主命令标为不可用并给出原因，插件内按键仍可用（`shortcut_panel_marks_unregistered_host_commands`）。
- 正常路径：帮助手册为每条失败命令生成一行说明（`host_shortcut_failure_lines_report_every_failure`）。
