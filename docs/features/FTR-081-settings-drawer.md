# 设置抽屉与顶栏入口

- **ID：** FTR-081
- **名称：** 设置抽屉与顶栏入口
- **状态：** active
- **代码：** `src/client/modules/settings/SettingsDrawer.ts`（`SettingsDrawer`、`SETTINGS_PARTITIONS`）；`src/client/styles/settings.ts`（`SETTINGS_STYLES`）；`src/client/modules/translation/TranslationSettings.ts`（`TranslationSettings`）；`src/client/modules/notes/LongNotesDisplaySettings.ts`（`LongNotesDisplaySettings`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/header-layout.test.ts`；`tests/settings-drawer.test.ts`

## 行为

设置收敛为一个侧边抽屉，分阅读、伴读、数据与隐私三分区，放排版外观与翻译、作用范围与外部服务；分区页签单独成行，用分隔线与下方设置项区分，滚动时不动；抽屉只占右侧一栏，阅读栏“译”与伴读胶囊行齿轮也打开它。设置里的“管理”直接切到伴读栏对应页签：长笔记、记忆与角色都在伴读栏里，不再另开顶层视图。

顶栏从工作区、搜索、伴读、书签、目录、沉浸阅读到帮助、设置全部平铺，图标加文字，窄屏只隐藏文字；帮助与设置是常驻入口，书籍页与书库页都直接列出，不再有“更多”菜单与整理入口。扫描版 PDF 隐藏搜索与书签。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SettingsDrawer` | `src/client/modules/settings/SettingsDrawer.ts:SettingsDrawer` | 抽屉外壳与分区 |
| `SETTINGS_PARTITIONS` | `src/client/modules/settings/SettingsDrawer.ts:SETTINGS_PARTITIONS` | 三分区顺序 |
| `SETTINGS_STYLES` | `src/client/styles/settings.ts:SETTINGS_STYLES` | 贴边侧栏与分区字段 |
| `TranslationSettings` | `src/client/modules/translation/TranslationSettings.ts:TranslationSettings` | 翻译设置项 |
| `LongNotesDisplaySettings` | `src/client/modules/notes/LongNotesDisplaySettings.ts:LongNotesDisplaySettings` | 长笔记显示开关 |
| `Header` | `src/client/modules/reader/Header.ts:Header` | 顶栏平铺入口 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 抽屉开关与当前分区 |
| `ReaderPanelView` | `src/client/modules/reader/ReaderPanelView.ts:ReaderPanelView` | 组装抽屉内容与“管理”跳转 |

## 约束与失败行为

不改 RPC、数据格式与工具 schema。抽屉 Esc 或点遮罩关闭，打开时才加载记忆与角色；换书自动关闭。顶栏点击区 32px、间距 8px、无分隔线，工作区带边框，窄屏只隐藏文字标签。样式只复用既有令牌。

## 验收与测试

- 正常：顶栏平铺帮助与设置、无“更多”菜单（`header_lists_flat_actions_with_help_and_settings`）。
- 正常：书库页保留帮助与设置（`header_keeps_help_and_settings_on_the_library_page`）。
- 边界：扫描版 PDF 隐藏搜索与书签（`header_hides_search_and_bookmark_for_scanned_pdf`）。
- 边界：顶栏密度、跳转入口边框与无分隔线（`header_styles_stay_compact_and_border_free`）。
- 正常：抽屉分区切换，页签行与设置项用分隔线区分（`settings_drawer_switches_between_three_partitions`）。
- 正常：抽屉从标题栏与遮罩关闭（`settings_drawer_closes_from_its_header_and_backdrop`）。
- 边界：抽屉只占右栏（`settings_drawer_keeps_the_reading_surface_visible`）。
- 正常：阅读分区含翻译与长笔记（`settings_drawer_reader_partition_holds_translation_and_long_notes_display`）。
