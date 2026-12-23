# 文本编码

- **ID：** FTR-015
- **名称：** 文本编码
- **状态：** active
- **代码：** `src/host/modules/reading/formats.ts`（`decodeText`、`decodeStrict`、`assertReadableText`）；`src/host/modules/reading/parse.ts`（`createBookParser`）；`src/host/modules/reading/chapter-migration.ts`（`buildChapterMapping`、`migrateChapterReferences`）；`src/host/modules/reading/open.ts`（`createReadingOpen`）；`src/host/modules/reading/service.ts`（`createReadingService`）；`src/host/modules/reading/progress-store.ts`（`readingProgressEntry`）
- **测试：** `tests/formats.test.ts`；`tests/parse-cache.test.ts`；`tests/chapter-migration.test.ts`

## 行为

TXT/MD 读取原始字节后按 BOM 和严格解码器判定编码：UTF-8 BOM、UTF-16LE/BE BOM 优先；否则依次尝试 UTF-8、GB18030、Big5，全部使用 `fatal: true`。解码成功后再检查替换字符和异常控制字符比例；任何候选失败都不会回退到宽松 UTF-8，也不会把乱码写入解析缓存。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `decodeText` | `src/host/modules/reading/formats.ts:decodeText` | 按 BOM/严格候选解码文本 |
| `decodeStrict` | `src/host/modules/reading/formats.ts:decodeStrict` | 使用 `TextDecoder(..., { fatal: true })` |
| `assertReadableText` | `src/host/modules/reading/formats.ts:assertReadableText` | 拒绝替换符与异常控制字符 |
| `createBookParser` | `src/host/modules/reading/parse.ts:createBookParser` | 按源信息、`contentKey` 与解析器版本校验缓存并重解析 |

## 约束与失败行为

UTF-16/UTF-8 BOM 解码失败、UTF-8/GB18030/Big5 全部失败、替换字符出现、控制字符比例超过 1% 时都抛 `ReaderError`（code `invalid-text`），消息说明编码或非纯文本原因。GB18030 优先于 Big5；短文本可能仍被判为 GB18030，属已知限制。解码结果只进入内存与解析缓存，不覆写源文件；解析缓存按 `mtimeMs`、大小、解析器版本与 `contentKey` 失效，文本格式按全文内容指纹（见 [FTR-045](FTR-045-book-identity.md)）失效，保留时间戳的同大小替换也会重建章节与搜索索引；旧缓存缺 `contentKey` 时重新解析，书目记录缺省沿用时间戳与大小判断。章节 id 按章序生成（`c001`…）；解析器版本升级且源信息未变时，重解析前按唯一标题或内容锚点建立旧到新映射，迁移 `progress.json` 章节 id 与批注章节 id 并按引文重定位块与偏移；无法消歧时保留原记录并标记 `chapterUnresolved`，批注仅引文唯一归属新章时迁移。迁移记录写 `chapterMigrationVersion` 标记保证重试幂等，失败不推进缓存版本；`open` 在迁移完成后再经进度写队列读取进度。阅读器遇到进度章节缺失或 `chapterUnresolved` 时回退首项、提示并保留原进度，不套用旧章内比例，用户切换章节前不覆盖；批注标记后不绑定同 id 新章节。

## 验收与测试

- 正常路径：GB18030 中文 txt 解码为“第一章”（`decode_legacy_chinese`）。
- 边界：无法被 UTF-8/GB18030/Big5 解码的字节以业务错误 `invalid-text` 拒绝（`decode_invalid_text_rejected`）。
- 边界：BOM 标记后无法解码的文本以业务错误 `invalid-text` 拒绝（`decode_bom_failure_is_a_business_error`）。
- 边界：解码文本含替换字符 U+FFFD 时以业务错误 `invalid-text` 拒绝（`decode_replacement_character_rejected`）。
- 边界：解码文本控制字符比例超过 1% 时以业务错误 `invalid-text` 拒绝（`decode_excess_control_characters_rejected`）。
- 边界：同大小同时间戳但 `contentKey` 变化时解析缓存重建章节（`parse_cache_reparses_when_content_key_changes`）。
- 边界：旧解析缓存缺少 `contentKey` 时重新解析（`parse_cache_reparses_without_source_content_key`）。
- 边界：旧版本解析缓存源信息未变也重新解析并写回当前版本（`parse_cache_reparses_when_parser_version_changes`）。
- 边界：版本升级迁移进度与批注章节 id，无法消歧时保留并标记（`parser_version_upgrade_migrates_progress_and_notes_chapter_ids`、`ambiguous_chapter_mapping_keeps_records_and_relocates_only_unique_quotes`、`unresolved_colliding_chapter_id_marks_progress_and_notes`）。
- 边界：首次 `open` 返回迁移后进度（`open_reads_progress_after_migration`）；迁移失败保留旧缓存版本并可重试且幂等（`migration_failure_keeps_cache_version_and_retries`）。
- 正常路径：带 BOM 的 UTF-8/UTF-16 文本可解码（由 `decodeText` 的 BOM 分支保证）。
