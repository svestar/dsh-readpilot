# 阅读设置

- **ID：** FTR-032
- **名称：** 阅读设置
- **状态：** active
- **代码：** `src/client/modules/reader/ReaderSettings.ts`（`ReaderSettings`）；`src/client/modules/reader/paging.ts`（`readerCapabilities`）；`src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/ReaderBar.ts`（`ReaderBar`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/lib/preferences.ts`（`readReflowBooks`、`readFontSize`）
- **测试：** `tests/paging.test.ts`；`tests/reader-bar.test.ts`

## 行为

阅读界面顶栏保留工作区、搜索、伴读、目录、设置与“更多”；书签在阅读控制栏，帮助与沉浸收进“更多”；原版/重排、滚动/分页、单页/双页、字号、主题与毛玻璃全部收进设置抽屉的“阅读”分区（见 [FTR-081](FTR-081-settings-drawer.md)）。分区按格式与当前内容模式显示可用项，不可用项禁用并在下方说明原因，例如“PDF 重排暂只支持单页”。

内容模式只对 EPUB/PDF 显示，按书记忆：EPUB/PDF 默认原版，TXT/MD 固定重排。滚动/分页、单页/双页、字号与主题是全局偏好；字号保存在 `dsh-readpilot.font-size`，内容模式保存在 `dsh-readpilot.reflow-books`。阅读控制栏显示翻页、位置、书签、翻译与历史；分页模式提供页码输入，PDF 原版提供缩放。PDF/EPUB 重排时控制栏改用文本分页器的页码与翻页回调，不绑定已停用的原版视觉分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `ReaderSettings` | `src/client/modules/reader/ReaderSettings.ts:ReaderSettings` | 渲染“阅读”分区的排版与外观项 |
| `readerCapabilities` | `src/client/modules/reader/paging.ts:readerCapabilities` | 按格式与内容模式给出可用项 |
| `Header` | `src/client/modules/reader/Header.ts:Header` | 顶栏导航、设置与更多入口 |
| `ReaderBar` | `src/client/modules/reader/ReaderBar.ts:ReaderBar` | 翻页、位置、书签、翻译、历史与缩放 |
| `readReflowBooks` / `saveReflowBooks` | `src/client/lib/preferences.ts:readReflowBooks` | 按书读写原版/重排偏好 |
| `readFontSize` / `saveFontSize` | `src/client/lib/preferences.ts:readFontSize` | 全局字号偏好与夹取 |

## 约束与失败行为

只考虑桌面端，不做移动端抽屉。内容模式只对 EPUB/PDF 生效；TXT/MD 始终重排。PDF 重排固定单页，双页按钮禁用；PDF 原版不提供字号，缩放只在 PDF 原版显示；EPUB 原版不提供字号。分区随设置抽屉关闭，Esc 或点遮罩关闭；无效存储值回退默认（字号 17、内容模式未记录时按格式默认）。切换内容模式、阅读方式、版式或字号时，先按当前位置生成锚点，重建后恢复；具体锚点规则见 FTR-033。

## 验收与测试

- 正常路径：格式与内容模式的能力矩阵正确，PDF 重排禁用双页与缩放、隐藏字号（`reader_capabilities_matrix`）。
- 正常：PDF 重排隐藏缩放，PDF 原版保留缩放（`reader_bar_hides_zoom_for_pdf_reflow`、`reader_bar_main_mode_keeps_actions_in_bar`）。
- 正常路径：字号夹取到 14–24，按书记忆的原版/重排可读写并过滤非法 bookId（`font_size_and_reflow_books_persist`）。
- 正常路径：控制栏按实际渲染器取数据源，重排时绑定文本分页器（`reader_bar_source_uses_text_pager_for_reflow`）。
