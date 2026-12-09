# 阅读页排版与伴读信息密度

- **ID：** FTR-084
- **名称：** 阅读页排版与伴读信息密度
- **状态：** active
- **代码：** `src/client/modules/toolview/ReceiptToolView.ts`（`ReceiptToolView`、`RECEIPT_TOOL_NAMES`、`receiptKeyResult`、`receiptDetail`）；`src/client/modules/toolview/register.ts`（`registerToolViews`）；`src/client/styles/reader.ts`（`READER_STYLES`）；`src/client/styles/shell.ts`（`SHELL_STYLES`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）；`src/client/styles/panel.ts`（`PANEL_STYLES`）
- **测试：** `tests/tool-receipt-view.test.ts`；`tests/reading-density.test.ts`

## 行为

伴读里动作回执类工具调用不再平铺参数：`reader_goto`、`reader_open_panel`、`reader_select`、`reader_mark`、`reader_note`、`reader_bookmark`、`reader_action` 的卡片默认只占一行，摘要是方法名加关键结果（优先宿主写好的回执 `message`，其次是 `state`），参数与完整结果收进原生 `<details>`，展开后按 JSON 排版，最多 4000 字符；未完成的调用同样只有一行「方法名 · 加载中」。

三栏分隔更明确：目录右边界与伴读左边界用 `--dsw-alias-border-l3`，目录标题下加一条分隔线，与伴读面板头的分隔对齐。配色体系、栅格结构与列宽不变。

正文排版：代码块、行内代码、引用与表格单元格的内边距统一到 `--rp-space-*`，代码块与行内代码圆角保持 `--rp-radius-sm` / `--rp-radius-xs`；标题层级按 em 递减（章节标题 1.6em、h1 1.4em、h2 1.22em、h3 1.08em、h4–h6 1em），章节标题不再被通用 h1 规则压成同级。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `ReceiptToolView` | `src/client/modules/toolview/ReceiptToolView.ts:ReceiptToolView` | 回执类调用的单行摘要与展开区 |
| `registerToolViews` | `src/client/modules/toolview/register.ts:registerToolViews` | 给每个动作工具注册这张卡片 |
| `READER_STYLES` | `src/client/styles/reader.ts:READER_STYLES` | 正文标题层级与代码块内边距 |
| `SHELL_STYLES` | `src/client/styles/shell.ts:SHELL_STYLES` | 目录栏分隔与标题分隔线 |
| `SHELL_CHAT_STYLES` | `src/client/styles/shell-chat.ts:SHELL_CHAT_STYLES` | 伴读栏分隔与表格内边距 |
| `PANEL_STYLES` | `src/client/styles/panel.ts:PANEL_STYLES` | 回执卡片样式 |

## 约束与失败行为

不改 RPC、数据格式、工具 schema 或权限；卡片只读工具调用，不触发写操作。工具结果不是单个文本块时不由本插件接管，行为与既有工具卡一致。段落间距与标题尺寸保持 em：正文字号可调（14–24px），固定像素会让大字号下的层级塌掉。表格沿用 `border-collapse:collapse`：折叠边框下圆角不生效，改成 separate 会让相邻单元格出现双线，因此只统一内边距。正文列 `max-width:760px` 不动：三栏下中间列可用宽度约 710–790px，上限基本不生效，窄屏由左右内边距决定。

## 验收与测试

- 正常路径：回执类调用折叠成一行摘要，参数与结果在展开区（`receipt_tool_view_collapses_args_into_one_summary_line`）。
- 边界：未完成的调用只有一行（`receipt_tool_view_keeps_pending_calls_on_one_line`）。
- 边界：缺少方法名时退回调用块自己的名字，非单文本块结果不接管（`receipt_tool_view_falls_back_to_the_call_name_and_skips_foreign_results`）。
- 正常路径：关键结果优先回执文案（`receipt_key_result_prefers_the_receipt_message`）。
- 边界：展开区保留参数与结果并截断到 4000 字符（`receipt_detail_keeps_args_and_result_and_truncates`）。
- 正常路径：七个动作工具都注册这张卡片（`receipt_tool_names_cover_every_action_tool`）。
- 正常路径：三栏分隔使用更强的边框（`reading_columns_use_the_stronger_divider`）。
- 正常路径：标题层级按级递减（`reader_headings_step_down_by_level`）。
- 正常路径：代码块与引用的内边距用共享令牌（`reader_code_blocks_use_shared_space_tokens`）。
- 正常路径：表格内边距用共享令牌（`reader_tables_use_shared_space_tokens`）。
- 边界：正文列宽度上限保持不变（`reader_column_keeps_its_measure`）。
- 正常路径：回执卡片摘要单行截断（`receipt_tool_card_stays_one_line_until_expanded`）。
