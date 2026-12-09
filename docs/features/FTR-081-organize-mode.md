# 整理态与设置抽屉

- **ID：** FTR-081
- **名称：** 整理态与设置抽屉
- **状态：** active
- **代码：** `src/client/modules/organize/OrganizeView.ts`（`OrganizeView`、`ORGANIZE_TABS`）；`src/client/styles/organize.ts`（`ORGANIZE_STYLES`）；`src/client/modules/settings/SettingsDrawer.ts`（`SettingsDrawer`、`SETTINGS_PARTITIONS`）；`src/client/styles/settings.ts`（`SETTINGS_STYLES`）；`src/client/modules/translation/TranslationSettings.ts`（`TranslationSettings`）；`src/client/modules/notes/LongNotesDisplaySettings.ts`（`LongNotesDisplaySettings`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/library/LibraryView.ts`（`Library`）
- **测试：** `tests/organize-mode.test.ts`；`tests/settings-drawer.test.ts`

## 行为

顶栏“整理”入口把批注与书签、长笔记、书库整理升为顶层视图：整理态以覆盖层叠在阅读画布上，页签复用既有视图。正文保持挂载，返回时页码与锚点不变；批注条目先回阅读态再跳原文。

设置收敛为顶栏“设置”打开的侧边抽屉，分阅读、伴读、数据与隐私三分区，分别放排版外观与翻译、本书或全局作用范围、外部服务与缓存。抽屉只占右侧一栏；伴读胶囊行齿轮与阅读栏“译”也打开它。

顶栏按功能分组并加组间分隔，“整理”“设置”“伴读”带文字标签，其余图标有 `title` 与 `aria-label`，窄屏只隐藏文字。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `OrganizeView` | `src/client/modules/organize/OrganizeView.ts:OrganizeView` | 整理态头部与页签 |
| `ORGANIZE_STYLES` | `src/client/styles/organize.ts:ORGANIZE_STYLES` | 覆盖层绝对定位 |
| `SettingsDrawer` | `src/client/modules/settings/SettingsDrawer.ts:SettingsDrawer` | 抽屉外壳与分区 |
| `SETTINGS_STYLES` | `src/client/styles/settings.ts:SETTINGS_STYLES` | 贴边侧栏与分区字段 |
| `TranslationSettings` | `src/client/modules/translation/TranslationSettings.ts:TranslationSettings` | 翻译设置项 |
| `LongNotesDisplaySettings` | `src/client/modules/notes/LongNotesDisplaySettings.ts:LongNotesDisplaySettings` | 长笔记显示开关 |
| `ReaderBookView` | `src/client/modules/reader/ReaderBookView.ts:ReaderBookView` | 叠加整理态与跳转 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 整理态与抽屉开关 |
| `Header` | `src/client/modules/reader/Header.ts:Header` | 顶栏分组与设置入口 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 书库页签 |

## 约束与失败行为

两者都不改动 RPC、数据格式或工具 schema。打开整理态会收起搜索与伴读内容层并停用阅读页按键；换书或离页自动关闭。整理态里的书库不提供设置入口。抽屉 Esc 或点遮罩关闭，打开时才加载记忆与角色状态。顶栏顺序不变，点击区 32px，组内 6px、组间 12px，空组不渲染。样式只复用既有 `--rp-*` 与宿主令牌。

## 验收与测试

- 正常：整理态页签切换并渲染内容（`organize_view_switches_between_marks_long_notes_and_library`）。
- 正常：整理态头部提供返回入口（`organize_view_returns_to_reading_from_its_own_header`）。
- 边界：覆盖层不改正文网格（`organize_overlay_covers_the_canvas_without_reflowing`）。
- 边界：整理态打开时停用阅读页按键（`organize_mode_suspends_reader_shortcuts_while_open`）。
- 正常：顶栏分组并给易误认入口文字标签（`header_groups_actions_and_labels_the_confusable_buttons`）。
- 边界：顶栏间距与点击区（`header_action_groups_keep_spacing_and_a_32px_hit_area`）。
- 正常：抽屉分区切换（`settings_drawer_switches_between_three_partitions`）。
- 正常：抽屉可从标题栏与遮罩关闭（`settings_drawer_closes_from_its_header_and_backdrop`）。
- 边界：抽屉只占右侧一栏（`settings_drawer_keeps_the_reading_surface_visible`）。
- 正常：阅读分区含翻译与长笔记（`settings_drawer_reader_partition_holds_translation_and_long_notes_display`）。
