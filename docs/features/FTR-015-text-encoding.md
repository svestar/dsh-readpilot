# 文本编码

- **ID：** FTR-015
- **名称：** 文本编码
- **状态：** active
- **代码：** `src/host/modules/reading/formats.ts`（`decodeText`、`decodeStrict`、`assertReadableText`）；`src/host/modules/reading/parse.ts`（`createBookParser`）；`src/host/modules/reading/chapter-migration.ts`（`buildChapterMapping`、`migrateChapterReferences`）；`src/host/modules/reading/open.ts`（`createReadingOpen`）；`src/host/modules/reading/service.ts`（`createReadingService`）；`src/host/modules/reading/progress-store.ts`（`readingProgressEntry`）
- **测试：** `tests/formats.test.ts`；`tests/parse-cache.test.ts`；`tests/chapter-migration.test.ts`；`tests/legacy-cache-migration.test.ts`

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

UTF BOM/UTF-8/GB18030/Big5 解码失败或替换/控制字符超 1% 报 `invalid-text`。GB18030 先于 Big5；短文本归属为已知限制。解码只入内存/缓存；缓存按 `mtimeMs`、大小、解析器版本与 `contentKey` 失效（指纹见 [FTR-045](FTR-045-book-identity.md)）；保留时间戳替换也重建章节与索引；旧缓存缺 `contentKey` 重解析，书目记录回退时间戳与大小。章节 id 按章序生成（`c001`…）；解析升级按唯一标题/内容锚点迁移章节 id，按引文重定位块与偏移；无法消歧则保留并标 `chapterUnresolved`，批注仅引文唯一归属新章时迁移。无键旧缓存同当前解析文本一致时迁移；仅解析升级、源信息未变且旧正文按实际章节映射有序整体保留时才容忍补字；内容键变、同 stat 内容替换或缺键且源信息变时保留并标 `chapterUnresolved`。迁移写 `chapterMigrationVersion` 保证幂等；失败不阻止打开且不推进缓存；`open` 迁移完成后再读进度。进度章节缺失或 `chapterUnresolved` 时回退首项、提示并保留原进度，不套旧章内比例，切换章节前不覆盖；批注标记后不绑定同 id 新章节。

## 验收与测试

- 解码：中文正常（`decode_legacy_chinese`）；非法字节、BOM 失败、替换字符与超限控制字符均报 `invalid-text`（`decode_invalid_text_rejected`、`decode_replacement_character_rejected`、`decode_excess_control_characters_rejected`）。
- 边界：同 stat 但 `contentKey` 变化时重建缓存（`parse_cache_reparses_when_content_key_changes`）。
- 同 stat 内容替换标未对应（`same_path_content_change_marks_progress_and_notes_unresolved`、`legacy_cache_without_content_key_marks_changed_references_unresolved`）。
- 缺内容键旧缓存：同内容或升级补字可迁移（`legacy_cache_without_content_key_same_content_migrates_references`、`legacy_cache_without_content_key_parser_upgrade_adds_text_and_migrates`）；源信息变、仅片段保留、围栏泄漏块缺失或正文互换仍标未对应（`legacy_cache_without_content_key_parser_upgrade_with_changed_source_stays_unresolved`、`legacy_cache_without_content_key_same_stat_partial_overlap_stays_unresolved`、`legacy_cache_without_content_key_parser_upgrade_fence_artifacts_stay_unresolved`、`legacy_cache_without_content_key_fence_leading_block_change_stays_unresolved`、`legacy_cache_without_content_key_swapped_chapter_bodies_stay_unresolved`）。
- `open` 返回迁移后进度（`open_reads_progress_after_migration`）。
- 正常路径：带 BOM 的 UTF-8/UTF-16 可解码（`decodeText` 的 BOM 分支）。
