# 设置抽屉排版密度

- **ID：** FTR-086
- **名称：** 设置抽屉排版密度
- **状态：** active
- **代码：** `src/client/styles/settings.ts`（`SETTINGS_STYLES`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）；`src/client/styles/shell.ts`（`SHELL_STYLES`）；`src/client/modules/privacy/PrivacyPanel.ts`（`PrivacyPanel`）；`src/client/modules/privacy/PrivacyConfigForm.ts`（`PrivacyConfigForm`）；`src/client/modules/privacy/IndexBuildView.ts`（`IndexBuildView`）
- **测试：** `tests/settings-drawer.test.ts`；`tests/privacy-panel.test.ts`

## 行为

设置抽屉的阅读、伴读、数据与隐私三个分区共用一套密度。分区之间在淡分隔线上下各留 16px，分区内元素间距 12px，说明文字行高 1.6；表单标签与控件间距 8px，输入框与下拉统一 `--rp-control-md`；同一组的操作按钮排成一行，窄屏换行而不是压缩间距。

隐私分区的每项能力一张卡片：启用语义检索与撤销同意、保存配置、为书库建索引与停止各占一行操作行，缓存与清理放在卡片底部一行。语义检索的 Provider 配置与书库索引收进可折叠的“配置与索引”：启用后展开，已配置但未启用时默认折叠（可手动展开），未配置时先展开表单。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SETTINGS_STYLES` | `src/client/styles/settings.ts:SETTINGS_STYLES` | 抽屉外壳、分区留白、字段间距与下拉高度 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 分区间距、说明行高与隐私列表留白 |
| `SHELL_STYLES` | `src/client/styles/shell.ts:SHELL_STYLES` | 抽屉内表单字段高度与操作行 |
| `PrivacyPanel` | `src/client/modules/privacy/PrivacyPanel.ts:PrivacyPanel` | 启用与撤销同意同组排成一行 |
| `PrivacyConfigForm` | `src/client/modules/privacy/PrivacyConfigForm.ts:PrivacyConfigForm` | 保存按钮排进操作行 |
| `IndexBuildView` | `src/client/modules/privacy/IndexBuildView.ts:IndexBuildView` | 建索引与停止按钮排进操作行 |

## 约束与失败行为

不改 RPC、抽屉宽度、三分区的结构与顺序和配色体系，只复用既有 `--rp-*` 与宿主令牌；隐私分区内部按能力卡片分组，间距与控件高度仍沿用本文件的密度。按钮不再被列向弹性拉成全宽；主操作保留强调色，次要操作保持 secondary，禁用态不变。抽屉以外的备份面板与书库、笔记面板沿用各自原有的字段与下拉高度。

## 验收与测试

- 正常路径：分区间距、说明行高与控件高度统一（`settings_drawer_keeps_partitions_and_controls_airy`）。
- 正常路径：隐私分区的操作按钮都在操作行内（`privacy_panel_groups_actions_into_rows`）。
- 正常路径：配置与索引在启用后展开、未启用时折叠（`privacy_panel_collapses_details_until_semantic_search_is_enabled`）。
