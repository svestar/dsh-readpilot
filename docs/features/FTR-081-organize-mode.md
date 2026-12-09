# 整理态与设置抽屉

- **ID：** FTR-081
- **名称：** 整理态与设置抽屉
- **状态：** active
- **代码：** `src/client/modules/organize/OrganizeView.ts`（`OrganizeView`、`ORGANIZE_TABS`）；`src/client/styles/organize.ts`（`ORGANIZE_STYLES`）；`src/client/modules/settings/SettingsDrawer.ts`（`SettingsDrawer`、`SETTINGS_PARTITIONS`）；`src/client/styles/settings.ts`（`SETTINGS_STYLES`）；`src/client/modules/translation/TranslationSettings.ts`（`TranslationSettings`）；`src/client/modules/notes/LongNotesDisplaySettings.ts`（`LongNotesDisplaySettings`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/library/LibraryView.ts`（`Library`）
- **测试：** `tests/organize-mode.test.ts`；`tests/settings-drawer.test.ts`

## 行为

顶栏“整理”入口把批注与书签、长笔记、书库整理升为顶层视图：整理态以覆盖层叠在阅读画布上，三个页签复用既有笔记、长笔记与书库视图。正文保持挂载、覆盖层不参与正文网格，返回时页码、滚动位置与锚点不变；批注条目先回阅读态再跳原文，书库卡片打开后回到阅读态。

设置收敛为顶栏齿轮打开的侧边抽屉，分阅读、伴读、数据与隐私三分区：阅读分区含排版外观、翻译设置与长笔记显示；伴读分区有书时是本书作用范围，无书只显示全局默认；数据与隐私分区列出外部服务、同意、缓存与索引。抽屉只占右侧一栏，正文可见。伴读胶囊行齿轮与阅读栏“译”（正文内翻译不可用时）都打开同一抽屉。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `OrganizeView` | `src/client/modules/organize/OrganizeView.ts:OrganizeView` | 整理态头部、页签与返回 |
| `ORGANIZE_STYLES` | `src/client/styles/organize.ts:ORGANIZE_STYLES` | 覆盖层绝对定位 |
| `SettingsDrawer` | `src/client/modules/settings/SettingsDrawer.ts:SettingsDrawer` | 抽屉外壳、分区与关闭 |
| `SETTINGS_STYLES` | `src/client/styles/settings.ts:SETTINGS_STYLES` | 贴边侧栏与分区字段 |
| `TranslationSettings` | `src/client/modules/translation/TranslationSettings.ts:TranslationSettings` | 目标语言、翻译源与清缓存 |
| `LongNotesDisplaySettings` | `src/client/modules/notes/LongNotesDisplaySettings.ts:LongNotesDisplaySettings` | 长笔记导出工具开关 |
| `ReaderBookView` | `src/client/modules/reader/ReaderBookView.ts:ReaderBookView` | 叠加整理态并接好跳转 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 整理态与抽屉的开关与分区 |
| `Header` | `src/client/modules/reader/Header.ts:Header` | 顶栏“整理”与设置入口 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 书库页签；无设置入口时不渲染 |

## 约束与失败行为

两者都不改动 RPC、数据格式或工具 schema。打开整理态会收起搜索与伴读面板内容层，避免同一份笔记挂载两次，并停用阅读页按键与宿主命令；换书或离开阅读页自动关闭；长笔记页签沿用既有轮询与草稿。整理态里的书库不提供设置入口，书库路径与备份仍在书库页。抽屉 Esc 或点遮罩关闭；长笔记显示偏好仍写本地存储；抽屉打开时才加载记忆与角色状态。样式只复用既有 `--rp-*` 与宿主令牌。

## 验收与测试

- 正常路径：整理态三个页签切换并渲染对应内容（`organize_view_switches_between_marks_long_notes_and_library`）。
- 正常路径：整理态头部提供返回阅读入口（`organize_view_returns_to_reading_from_its_own_header`）。
- 边界：整理态覆盖层绝对定位，不改动正文网格（`organize_overlay_covers_the_canvas_without_reflowing`）。
- 边界：整理态打开时停用阅读页按键（`organize_mode_suspends_reader_shortcuts_while_open`）。
- 正常路径：抽屉在三个分区之间切换（`settings_drawer_switches_between_three_partitions`）。
- 正常路径：抽屉可从标题栏与遮罩关闭（`settings_drawer_closes_from_its_header_and_backdrop`）。
- 边界：抽屉只占右侧一栏，正文保持可见（`settings_drawer_keeps_the_reading_surface_visible`）。
- 正常路径：阅读分区含翻译与长笔记显示项（`settings_drawer_reader_partition_holds_translation_and_long_notes_display`）。
