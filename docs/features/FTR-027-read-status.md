# 阅读状态与评分

- **ID：** FTR-027
- **名称：** 阅读状态与评分
- **状态：** active
- **代码：** `src/host/modules/library/meta-service.ts`（`createLibraryMetaService`）；`src/host/modules/library/meta-store.ts`（`createLibraryMetaStore`、`normalizeReadStatus`、`normalizeRating`）；`src/host/api.ts`（`state`、`setBookStatus`、`setBookRating`）；`src/client/modules/library/library-utils.ts`（`bookStatus`、`bookRating`、`categoryCounts`）；`src/client/modules/library/LibraryView.ts`（`Library`、`BookCard`、`TagDialog`）
- **测试：** `tests/library-organization.test.ts`

## 行为

书卡与“书籍信息”弹窗维护每本书的阅读状态（想读 / 在读 / 已读完 / 未标记）与评分（1–5 星，可清除）。状态与评分按 `bookId` 存在 `library-meta.json`，与标签同一文件；书卡显示状态徽标和已选星级，弹窗点击状态按钮或星星即时切换，保存时写回。分类栏新增“已读完”，按状态筛选；未标记的书不计入。状态与进度相互独立：进度仍决定最近阅读、在读与未读分类，状态不会因为翻到最后一页自动改变。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createLibraryMetaStore` | `src/host/modules/library/meta-store.ts:createLibraryMetaStore` | 读写 `library-meta.json` 的标签、状态与评分 |
| `normalizeReadStatus` | `src/host/modules/library/meta-store.ts:normalizeReadStatus` | 校验状态取值，仅 `null` 表示清除 |
| `normalizeRating` | `src/host/modules/library/meta-store.ts:normalizeRating` | 校验 1–5 整数评分，仅 `null` 表示清除 |
| `setBookStatus` | `src/host/api.ts:setBookStatus` | 校验书籍并写入状态，返回规整结果 |
| `setBookRating` | `src/host/api.ts:setBookRating` | 校验书籍并写入评分，返回规整结果 |
| `bookStatus` / `bookRating` | `src/client/modules/library/library-utils.ts:bookStatus` | 从映射中取出合法状态与评分 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 已读完分类、书卡徽标与信息弹窗 |

## 约束与失败行为

状态只能是 `want`、`reading`、`done` 或 `null`；评分只能是 1–5 的整数或 `null`；清除必须显式传 `null`，缺失值、空字符串、布尔与数字字符串等其它值由 API 以 `invalid-status` / `invalid-rating` 拒绝，不落盘；评分 `0` 视为非法而不是清除。存储/I/O 失败保留原始错误类型，不包装为 `invalid-*`。状态文件与标签共用：仅文件缺失（ENOENT）或 JSON 无法解析时回退默认值；其他读取 I/O 错误（如 EACCES、EBUSY）向上抛出，写入不会以空映射覆盖已有标签、状态与评分。字段类型错误时对应映射回退为空；单条状态条目非法只跳过该条并保留其余合法条目，不影响标签、书库与其它书。书库路径变化、文件改名或移动会改变 `bookId`，旧状态与评分不会自动跟随。状态不参与排序，也不影响最近阅读时间。写入采用临时文件加原子替换，rename 失败时清理本次临时文件而不残留。

## 验收与测试

- 正常路径：状态与评分写入、读取与清空后文件同步更新（`library_meta_status_and_rating`）。
- 边界/失败：非法状态与非法评分被拒绝，仅 `null` 表示清除（`status_and_rating_validation`）。
- 失败恢复：缺失值、空字符串、布尔与数字字符串不会清除已有状态与评分（`strict_meta_clear_requires_null`）。
- 失败恢复：校验失败映射为 `invalid-*`，存储 I/O 错误保留原始类型（`meta_write_maps_validation_errors`、`meta_write_keeps_storage_errors`）。
- 正常路径：已读完分类筛选与计数，未标记的书不计入（`library_status_filter_and_counts`）。
- 边界/失败：状态文件混入非法状态条目时读取不抛错，跳过非法条目并保留合法状态、标签与评分（`library_meta_skips_invalid_status_entries`）。
- 失败恢复：存在非法状态条目时写入标签或状态不改动原有标签、评分与合法状态（`library_meta_write_keeps_entries_when_status_entry_invalid`）。
- 兼容回退：状态字段不是对象时状态映射回退为空，标签与评分保持不变（`library_meta_invalid_status_container_falls_back`）。
- 失败恢复：读取遇到 EACCES/EBUSY 等瞬时 I/O 错误时向上抛出，后续写入不会用空映射覆盖已有条目（`library_meta_read_io_error_does_not_overwrite_entries`）。
- 失败恢复：原子写 rename 失败时清理临时文件，之后正常写入仍成功（`library_meta_write_cleans_temp_after_failed_rename`）。
