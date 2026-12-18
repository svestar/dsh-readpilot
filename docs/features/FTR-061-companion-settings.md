# 伴读设置

- **ID：** FTR-061
- **名称：** 伴读设置
- **状态：** active
- **代码：** `src/client/modules/companion/CompanionSettings.ts`；`src/client/modules/companion/context-scope.ts`（`contextScopeCards`、`memoryScope`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）；`src/client/modules/companion/CompanionGlobalSettings.ts`；`src/client/modules/companion/use-companion-global.ts`；`src/client/modules/reader/ReaderBookView.ts`；`src/client/modules/reader/ReaderPanelView.ts`；`src/client/modules/library/LibraryView.ts`；`src/client/modules/reader/use-reader-panel.ts`；`src/client/modules/companion/role-source.ts`；`src/shared/contracts/companion.ts`（`MemoryPreset`、`memoryPresetOf`、`memoryReaderEnabledForBook`）；`src/host/modules/memory/handlers.ts`（`memory`）
- **测试：** `tests/companion-settings.test.ts`；`tests/conversation-context.test.ts`；`tests/memory-panel.test.ts`；`tests/role-panel.test.ts`；`tests/role.test.ts`；`tests/api-notes.test.ts`

## 行为

齿轮打开伴读设置抽屉（面板 FTR-079），分区含：

- 笔记：全局默认开/关；本书跟随/始终开/关；当前生效。
- 记忆：抽屉仅全局开/关；面板默认跟随，切自定义展开两行，组合四态。
- 角色卡：抽屉为全局默认身份/自定义角色与角色框架提示；面板三档来源与本书提示，首开初始化，关闭警示。
- 自动应用：只有全局开/关。

设置只管全局默认；本书覆盖在面板，跟随清覆盖，自定义写覆盖。

“管理”跳长笔记/记忆/角色页；分区不编辑正文。生效规则见 FTR-021/023/059。

无书仅显示全局默认。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `CompanionSettings` | `src/client/modules/companion/CompanionSettings.ts:CompanionSettings` | 三张配置卡与自动应用 |
| `contextScopeCards` | `src/client/modules/companion/context-scope.ts:contextScopeCards` | 顶部配置卡 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 抽屉开关与分区状态 |

## 约束与失败行为

分区随抽屉可用，换书关闭；记忆/角色状态打开时加载，失败就地显示；开关不受界面偏好。`memory.setBookReader`/`setBookFollow` 写本书覆盖，`role.setBookSource` 写本书来源（inherit 不落盘），`role.setPlayPrompt` 带 bookId 写本书值（首开初始化）、不带写全局；`memory.mode`、`roles.enabled` 为全局默认。

设置缺失/损坏返回独立默认结构，不共享嵌套对象；其他读 I/O 错误上抛不写回。

## 验收与测试

- 作用范围与自动应用渲染（`companion_settings_renders_three_scopes_and_auto_apply`）。
- 各分区调全局 setter（`companion_settings_only_changes_global_scopes`）。
- 全局关本书开只注入本书记忆（`companion_settings_explains_book_memory_override`）。
- 全局开本书关显示“仅全局”并只注入全局（`companion_settings_shows_reader_only_memory`）。
- 记忆默认跟随，自定义两卡（`memory_scope_follows_global_by_default`、`memory_scope_custom_shows_two_switches`）。
- 角色面板三档来源与本书提示及关闭警示（`role_scope_offers_three_sources_and_play_toggle`）。
- 抽屉角色提示调全局 setter（`companion_settings_renders_global_boundary_prompt_row`）。
- 面板全局记忆只关本书，全局不变（`memory_book_reader_only_affects_one_book`）。
- 跟随清覆盖，自定义写值（`memory_book_follow_clears_and_restores_overrides`）。
- 齿轮打开伴读设置（`context_gear_opens_companion_settings`）。
- 记忆卡片在非生效范围禁用（`memory_panel_disables_cards_outside_effective_scope`）。
- 库页无书显默认并调 setter（`companion_global_settings_changes_global_defaults`）。
- 无书记忆/角色全局可用（`memory_global_mode_without_book`、`role_global_enabled_without_book`）。
- 读取 I/O 错误抛错不覆盖设置（`companion_settings_read_io_error_rejects_without_overwrite`）。
- 缺失/损坏回退默认值（`companion_settings_missing_or_corrupt_file_uses_defaults`）。
- 默认结构独立，修改返回值不污染（`companion_settings_default_copies_are_independent`）。
