# 伴读设置

- **ID：** FTR-061
- **名称：** 伴读设置
- **状态：** active
- **代码：** `src/client/modules/companion/CompanionSettings.ts`（`CompanionSettings`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）；`src/client/modules/companion/use-role.ts`（`useRole`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）；`src/client/modules/companion/role-source.ts`（`roleSourceLabel`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）；`src/client/locale/zh-companion.ts`（`zhCompanion`）；`src/client/locale/en-companion.ts`（`enCompanion`）
- **测试：** `tests/companion-settings.test.ts`；`tests/memory-panel.test.ts`；`tests/role-panel.test.ts`

## 行为

伴读面板头部提供齿轮“伴读设置”，头部下方显示笔记、记忆、角色三枚状态 chip；点击齿轮或任一 chip 打开设置弹窗。弹窗以当前书为上下文，包含：

- 笔记上下文：全局默认开/关；本书跟随/始终开启/始终关闭；当前生效。
- 记忆：同一三态；当前生效区分“开 / 仅读者卡 / 关”；读者卡提示“跟随全局默认”，全局关且本书开时提示只注入本书卡，全局开且本书关时提示只注入读者卡。
- 角色卡：全局默认“默认身份/自定义角色”；本书“跟随全局/使用本书角色”；当前生效来源。
- 自动应用笔记：只有全局开/关。

“管理”跳到长笔记、记忆或角色页；弹窗不编辑卡片正文。生效规则见 FTR-021、FTR-023、FTR-059：本书显式设置优先；记忆读者卡仍只受全局默认控制；角色在本书开关开启且本书卡非空时优先。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `CompanionSettings` | `src/client/modules/companion/CompanionSettings.ts:CompanionSettings` | 三行作用范围、自动应用与状态展示 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 齿轮入口、状态 chip 与设置打开 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 设置弹窗开关状态 |
| `useMemory` / `useRole` | `src/client/modules/companion/use-memory.ts:useMemory`；`src/client/modules/companion/use-role.ts:useRole` | 伴读面板打开时加载状态并提供 setter |
| `roleSourceLabel` | `src/client/modules/companion/role-source.ts:roleSourceLabel` | 角色来源文案 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 设置弹窗、chip 与作用范围行样式 |

## 约束与失败行为

弹窗只在伴读面板打开且有当前书时可用，Esc 或点击背景关闭。记忆与角色状态在伴读面板打开时加载，设置弹窗与 tab 共用同一份状态；加载失败显示在弹窗或对应页面。功能开关不再出现在长笔记显示设置中，不能被本地显示偏好隐藏。开关变更不改变 `companion.json` 形状或 RPC。

## 验收与测试

- 正常路径：三行作用范围与自动应用渲染（`companion_settings_renders_three_scopes_and_auto_apply`）。
- 正常路径：全局与本书切换调用对应 setter（`companion_settings_changes_global_and_book_scopes`）。
- 边界：全局关且本书开时提示只注入本书卡（`companion_settings_explains_book_memory_override`）。
- 边界：全局开且本书关时显示“仅读者卡”并提示只注入读者卡（`companion_settings_shows_reader_only_memory`）。
- 正常路径：角色页设置入口与历史清空确认（`role_panel_opens_settings_and_clears_history`）。
- 边界：记忆卡片在非生效范围禁用（`memory_panel_disables_cards_outside_effective_scope`）。
