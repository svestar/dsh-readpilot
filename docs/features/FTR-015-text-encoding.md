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

UTF-16/UTF-8 BOM 解码失败、UTF-8/GB18030/Big5 全部失败、替换字符出现、控制字符比例超过 1% 时都抛 `ReaderError`（code `invalid-text`）。GB18030 优先于 Big5；短文本可能判为 GB18030，属已知限制。解码结果只进入内存与解析缓存，不覆写源文件；解析缓存按 `mtimeMs`、大小、解析器版本与 `contentKey` 失效，全文指纹失效见 [FTR-045](FTR-045-book-identity.md)；保留时间戳替换也重建章节与搜索索引；旧缓存缺 `contentKey` 时重新解析，书目记录缺省沿用时间戳与大小判断。章节 id 按章序生成（`c001`…）；解析器升级且内容身份一致时（contentKey 优先）重解析前按唯一标题或内容锚点迁移章节 id，并按引文重定位块与偏移；无法消歧时保留并标记 `chapterUnresolved`，批注仅引文唯一归属新章时迁移。同路径 contentKey 变化则保留旧记录并统一标记 `chapterUnresolved`。迁移记录写 `chapterMigrationVersion` 标记保证幂等，失败不阻止打开也不推进缓存版本；`open` 在迁移完成后再经进度写队列读取进度。阅读器遇进度章节缺失或 `chapterUnresolved` 回退首项、提示并保留原进度，不套旧章内比例，切换章节前不覆盖；批注标记后不绑定同 id 新章节。

## 验收与测试

- 解码：GB18030 中文正常（`decode_legacy_chinese`）；非法字节、BOM 失败、替换字符、控制字符超限均报 `invalid-text`（`decode_invalid_text_rejected`、`decode_bom_failure_is_a_business_error`、`decode_replacement_character_rejected`、`decode_excess_control_characters_rejected`）。
- 边界：同大小同时间戳但 `contentKey` 变化时解析缓存重建章节（`parse_cache_reparses_when_content_key_changes`）。
- 边界：旧解析缓存缺少 `contentKey` 时重新解析（`parse_cache_reparses_without_source_content_key`）。
- 边界：旧版本解析缓存源信息未变也重新解析并写回当前版本（`parse_cache_reparses_when_parser_version_changes`）。
- 边界：版本升级迁移进度与批注章节 id，无法消歧时保留并标记（`parser_version_upgrade_migrates_progress_and_notes_chapter_ids`、`ambiguous_chapter_mapping_keeps_records_and_relocates_only_unique_quotes`、`unresolved_colliding_chapter_id_marks_progress_and_notes`）。
- 边界：仅 mtime 变化仍按同内容迁移（`parser_upgrade_migrates_when_content_same_but_mtime_changed`）；同路径内容变化标记旧进度与批注未对应（`same_path_content_change_marks_progress_and_notes_unresolved`）。
- 边界：首次 `open` 返回迁移后进度（`open_reads_progress_after_migration`）；迁移失败保留旧缓存版本并可重试且幂等（`migration_failure_keeps_reading_available_and_retries`）。
- 正常路径：带 BOM 的 UTF-8/UTF-16 文本可解码（由 `decodeText` 的 BOM 分支保证）。
