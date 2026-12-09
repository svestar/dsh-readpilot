# 整理态

- **ID：** FTR-081
- **名称：** 整理态
- **状态：** active
- **代码：** `src/client/modules/organize/OrganizeView.ts`（`OrganizeView`、`ORGANIZE_TABS`）；`src/client/styles/organize.ts`（`ORGANIZE_STYLES`）；`src/client/modules/reader/ReaderBookView.ts`（`ReaderBookView`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/library/LibraryView.ts`（`Library`）
- **测试：** `tests/organize-mode.test.ts`

## 行为

阅读页顶栏新增“整理”入口，把批注与书签、长笔记、书库整理升为顶层视图：整理态以覆盖层叠在阅读画布之上，三个页签分别是批注、长笔记与书库，页签内容复用既有的笔记面板、长笔记面板与书库视图。

进入整理态不销毁阅读位置：正文组件保持挂载，覆盖层绝对定位、不参与正文网格，返回阅读态时页码、滚动位置与锚点都不需要恢复。批注条目点击后先回到阅读态再跳到原文；书库卡片点击后打开该书并回到阅读态。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `OrganizeView` | `src/client/modules/organize/OrganizeView.ts:OrganizeView` | 整理态头部、页签切换与返回阅读 |
| `ORGANIZE_TABS` | `src/client/modules/organize/OrganizeView.ts:ORGANIZE_TABS` | 页签顺序：批注、长笔记、书库 |
| `ORGANIZE_STYLES` | `src/client/styles/organize.ts:ORGANIZE_STYLES` | 覆盖层绝对定位与头部布局 |
| `ReaderBookView` | `src/client/modules/reader/ReaderBookView.ts:ReaderBookView` | 在正文画布内叠加整理态并接好跳转 |
| `useReaderPanel` | `src/client/modules/reader/use-reader-panel.ts:useReaderPanel` | 整理态开关、页签与换书复位 |
| `Header` | `src/client/modules/reader/Header.ts:Header` | 顶栏“整理”入口 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 书库页签；没有设置入口时不再渲染按钮 |

## 约束与失败行为

整理态只覆盖阅读画布，不改动任何 RPC、数据格式或工具 schema；批注、长笔记与书库仍走既有接口。打开整理态会收起搜索与伴读面板里的内容层，避免同一份笔记挂载两次；换书或离开阅读页自动关闭。长笔记页签打开时沿用既有的列表轮询与草稿读取。整理态里的书库不提供书库设置入口，书库路径与备份仍在书库页的“设置”里。样式只复用既有 `--rp-*` 与宿主令牌。

## 验收与测试

- 正常路径：三个页签切换并渲染对应内容（`organize_view_switches_between_marks_long_notes_and_library`）。
- 正常路径：整理态头部提供返回阅读入口（`organize_view_returns_to_reading_from_its_own_header`）。
- 边界：覆盖层绝对定位，不改动正文网格（`organize_overlay_covers_the_canvas_without_reflowing`）。
