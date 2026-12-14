# 伴读设置

- **ID：** FTR-061
- **名称：** 伴读设置
- **状态：** active
- **代码：** `src/client/modules/companion/CompanionSettings.ts`；`src/client/modules/companion/context-scope.ts`（`contextScopeCards`、`memoryScope`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）；`src/client/modules/companion/CompanionGlobalSettings.ts`；`src/client/modules/companion/use-companion-global.ts`；`src/client/modules/reader/ReaderBookView.ts`；`src/client/modules/reader/ReaderPanelView.ts`；`src/client/modules/library/LibraryView.ts`；`src/client/modules/reader/use-reader-panel.ts`；`src/client/modules/companion/role-source.ts`；`src/shared/contracts/companion.ts`（`MemoryPreset`、`memoryPresetOf`、`memoryReaderEnabledForBook`）；`src/host/modules/memory/handlers.ts`（`memory`）
- **测试：** `tests/companion-settings.test.ts`；`tests/conversation-context.test.ts`；`tests/memory-panel.test.ts`；`tests/role-panel.test.ts`；`tests/role.test.ts`；`tests/api-notes.test.ts`

## 行为

胶囊行右侧有齿轮“伴读设置”；整颗胶囊打开面板（见 FTR-079），齿轮打开设置抽屉的“伴读”分区（见 FTR-081）。分区包含：

- 笔记上下文：全局默认开/关；本书跟随/始终开启/始终关闭；当前生效。
- 记忆：设置抽屉只有全局开/关；面板默认“跟随全局”只读显示组合，切“自定义”才展开两行，组合出四态“全局 + 本书 / 仅全局 / 仅本书 / 全部关闭”。
- 角色卡：设置抽屉只有全局“默认身份/自定义角色”；面板三档选来源“跟随全局/默认角色/本书角色”，另有本书“边界提示”开关，关闭后只发卡正文，模型会自认角色，并警示。
- 自动应用笔记：只有全局开/关。

设置只管全局默认；本书覆盖放在面板，折叠行保留“在设置中修改”入口（见 FTR-079）。跟随清掉本书覆盖，自定义把生效值写成显式覆盖。

“管理”跳到长笔记/记忆/角色页；分区不编辑卡片正文。生效规则见 FTR-021/023/059：本书显式优先，记忆按覆盖后跟随全局，角色按三档来源解析。

无书时只显示全局默认，并提示可设置覆盖与编辑卡片。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `CompanionSettings` | `src/client/modules/companion/CompanionSettings.ts:CompanionSettings` | 三张配置卡与自动应用 |
| `contextScopeCards` | `src/client/modules/companion/context-scope.ts:contextScopeCards` | 面板顶部的配置卡 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 设置抽屉开关与分区状态 |

## 约束与失败行为

分区随抽屉可用，换书即关闭。记忆/角色状态在面板或抽屉打开时加载；失败显示在分区或页面。开关不受界面显示偏好影响。开关不改变 `companion.json` 形状；`memory.setBookReader`/`setBookFollow` 写本书记忆覆盖，`role.setBookSource` 写本书来源（inherit 不落盘），`role.setPlayPrompt` 写本书边界提示开关；`memory.mode`、`roles.enabled` 仍是全局默认。

## 验收与测试

- 正常路径：三行作用范围渲染（`companion_settings_renders_three_scopes_and_auto_apply`）。
- 正常路径：各分区调对应全局 setter（`companion_settings_only_changes_global_scopes`）。
- 边界：全局关本书开时提示只注入本书记忆（`companion_settings_explains_book_memory_override`）。
- 边界：全局开本书关显示“仅全局”并提示只注入全局记忆（`companion_settings_shows_reader_only_memory`）。
- 正常路径：记忆默认跟随，只显示跟随说明；切自定义才展开两张卡（`memory_scope_follows_global_by_default`、`memory_scope_custom_shows_two_switches`）。
- 正常路径：角色面板三档来源与本书边界提示开关，关闭时警示无边界与自认角色风险（`role_scope_offers_three_sources_and_play_toggle`）。
- 正常路径：面板里的全局记忆只关本书，全局开关不变（`memory_book_reader_only_affects_one_book`）。
- 正常路径：跟随清掉本书覆盖，自定义写入生效值（`memory_book_follow_clears_and_restores_overrides`）。
- 正常路径：齿轮打开伴读设置（`context_gear_opens_companion_settings`）。
- 边界：记忆卡片在非生效范围禁用（`memory_panel_disables_cards_outside_effective_scope`）。
- 正常路径：库页无书只显示全局默认并调全局 setter（`companion_global_settings_changes_global_defaults`）。
- 正常路径：无书时记忆/角色全局可用（`memory_global_mode_without_book`、`role_global_enabled_without_book`）。
