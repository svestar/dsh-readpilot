# 伴读设置

- **ID：** FTR-061
- **名称：** 伴读设置
- **状态：** active
- **代码：** `src/client/modules/companion/CompanionSettings.ts`（`CompanionSettings`）；`src/client/modules/companion/CompanionGlobalSettings.ts`（`CompanionGlobalSettings`）；`src/client/modules/companion/use-companion-global.ts`（`useCompanionGlobal`）；`src/client/modules/companion/ChatPanel.ts`（`ChatPanel`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/library/LibraryView.ts`（`Library`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）；`src/client/modules/companion/use-role.ts`（`useRole`）；`src/client/modules/companion/role-source.ts`（`roleSourceLabel`）
- **测试：** `tests/companion-settings.test.ts`；`tests/memory-panel.test.ts`；`tests/role-panel.test.ts`；`tests/role.test.ts`；`tests/api-notes.test.ts`

## 行为

伴读面板头部有齿轮“伴读设置”与笔记、记忆、角色三枚状态 chip；chip 只展示状态，齿轮打开弹窗。书页弹窗包含：

- 笔记上下文：全局默认开/关；本书跟随/始终开启/始终关闭；当前生效。
- 记忆：同一三态；当前生效区分“开 / 仅读者卡 / 关”；读者卡跟随全局默认，全局关本书开只注入本书卡，全局开本书关只注入读者卡。
- 角色卡：全局默认“默认身份/自定义角色”；本书“跟随全局/使用本书角色”；当前生效来源。
- 自动应用笔记：只有全局开/关。

“管理”跳到长笔记、记忆或角色页；弹窗不编辑卡片正文。生效规则见 FTR-021/023/059：本书显式优先；读者卡只受全局默认控制；角色需本书开关开启且本书卡非空。

库页也提供“伴读设置”入口；没有当前书时只显示全局默认，不显示本书列，并提示打开一本书后可设置本书覆盖与编辑卡片。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `CompanionSettings` | `src/client/modules/companion/CompanionSettings.ts:CompanionSettings` | 三行作用范围、自动应用与状态展示 |
| `ChatPanel` | `src/client/modules/companion/ChatPanel.ts:ChatPanel` | 齿轮入口与设置打开；状态 chip 只读 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 设置弹窗开关状态 |
| `useMemory` / `useRole` | `src/client/modules/companion/use-memory.ts:useMemory`；`src/client/modules/companion/use-role.ts:useRole` | 伴读面板打开时加载状态并提供 setter |
| `roleSourceLabel` | `src/client/modules/companion/role-source.ts:roleSourceLabel` | 角色来源文案 |
| `CompanionGlobalSettings` / `useCompanionGlobal` | `src/client/modules/companion/CompanionGlobalSettings.ts:CompanionGlobalSettings`；`src/client/modules/companion/use-companion-global.ts:useCompanionGlobal` | 无书全局默认入口与全局 setter |

## 约束与失败行为

书页弹窗只在伴读面板打开且有当前书时可用，关闭伴读面板或换书时关闭；库页入口只显示全局默认。Esc 或点击背景关闭。记忆/角色状态在伴读面板打开时加载，设置页与 tab 共用；失败显示在弹窗或页面。功能开关不再出现在长笔记显示设置中，不能被本地显示偏好隐藏。开关变更不改变 `companion.json` 形状或 RPC。

## 验收与测试

- 正常路径：三行作用范围与自动应用渲染（`companion_settings_renders_three_scopes_and_auto_apply`）。
- 正常路径：全局与本书切换调用对应 setter（`companion_settings_changes_global_and_book_scopes`）。
- 边界：全局关且本书开时提示只注入本书卡（`companion_settings_explains_book_memory_override`）。
- 边界：全局开且本书关时显示“仅读者卡”并提示只注入读者卡（`companion_settings_shows_reader_only_memory`）。
- 正常：顶部 chip 只读，齿轮打开设置（`chat_panel_summary_is_read_only_and_gear_opens_settings`）。
- 边界：记忆卡片在非生效范围禁用（`memory_panel_disables_cards_outside_effective_scope`）。
- 正常路径：库页无书入口只显示全局默认并调用全局 setter（`companion_global_settings_changes_global_defaults`）。
- 正常路径：无书时记忆/角色全局动作可用（`memory_global_mode_without_book`、`role_global_enabled_without_book`）。
