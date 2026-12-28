# 文本编码

- **ID：** FTR-015
- **名称：** 文本编码
- **状态：** active
- **代码：** `src/host/modules/reading/formats.ts`（`decodeText`、`decodeStrict`、`assertReadableText`）；`src/host/modules/reading/parse.ts`（`createBookParser`）；`src/host/modules/reading/chapter-migration.ts`（`buildChapterMapping`、`migrateChapterReferences`）；`src/host/modules/reading/chapter-mapping.ts`（`buildChapterMapping`）；`src/host/modules/reading/chapter-progress.ts`（`remapChapterFraction`）；`src/host/modules/reading/open.ts`（`createReadingOpen`）；`src/host/modules/reading/service.ts`（`createReadingService`）；`src/host/modules/reading/progress-store.ts`（`readingProgressEntry`）
- **测试：** `tests/formats.test.ts`；`tests/parse-cache.test.ts`；`tests/chapter-migration.test.ts`；`tests/legacy-cache-migration.test.ts`；`tests/chapter-migration-progress.test.ts`；`tests/chapter-migration-epub.test.ts`

## 行为

TXT/MD 以 BOM 优先（UTF-8/UTF-16LE/BE），否则严格尝试 UTF-8、GB18030、Big5（`fatal: true`），检查替换/控制符。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `decodeText` | `src/host/modules/reading/formats.ts:decodeText` | 按 BOM/严格候选解码文本 |
| `decodeStrict` | `src/host/modules/reading/formats.ts:decodeStrict` | 使用 `TextDecoder(..., { fatal: true })` |
| `assertReadableText` | `src/host/modules/reading/formats.ts:assertReadableText` | 拒绝替换符与异常控制字符 |
| `createBookParser` | `src/host/modules/reading/parse.ts:createBookParser` | 按源信息、`contentKey` 与解析器版本校验缓存并重解析 |

## 约束与失败行为

失败或替换/控制符超 1% 报 `invalid-text`；GB18030 先于 Big5（短文本见已知限制）；缓存规则见 [FTR-045](FTR-045-book-identity.md)。章节 id 按序（`c001`…）；升级按标题/内容锚迁移、重定位引文；歧义标 `chapterUnresolved`、仅唯一时迁移。同 id/标题/正文重复章保留；合并或标题页并入后按旧文偏移重算 `chapterFraction`/`percent`。无键同文/补字可迁移，补字须升级、源不变且旧文按映射有序保留；内容键变、同 stat 替换或缺键源变标未对应。写 `chapterMigrationVersion`；失败可读、缓存不推进；`open` 先迁移后取进度；缺失/歧义进度回退首项、提示并保留，不套比例、切换前不覆盖；标记批注不绑新章。

## 验收与测试

- 解码：中文（`decode_legacy_chinese`）；非法字节、BOM 失败、替换/超限字符报 `invalid-text`（`decode_invalid_text_rejected`、`decode_replacement_character_rejected`、`decode_excess_control_characters_rejected`）；UTF-8/16 BOM 可读。
- 缓存：`contentKey` 变则重建（`parse_cache_reparses_when_content_key_changes`）；替换未对应（`same_path_content_change_marks_progress_and_notes_unresolved`、`legacy_cache_without_content_key_marks_changed_references_unresolved`）。
- 无键升级：同文/补字可迁移（`legacy_cache_without_content_key_same_content_migrates_references`、`legacy_cache_without_content_key_parser_upgrade_adds_text_and_migrates`）；源变、片段/围栏缺或文换未对应（`legacy_cache_without_content_key_parser_upgrade_with_changed_source_stays_unresolved`、`legacy_cache_without_content_key_same_stat_partial_overlap_stays_unresolved`、`legacy_cache_without_content_key_parser_upgrade_fence_artifacts_stay_unresolved`、`legacy_cache_without_content_key_fence_leading_block_change_stays_unresolved`、`legacy_cache_without_content_key_swapped_chapter_bodies_stay_unresolved`）。
- 升级：同 id/标题/正文重复章保留（`parser_upgrade_identical_duplicate_chapters_stay_resolved`）；标题页合并重算比例/百分比（`epub_title_page_merge_recomputes_progress_fraction`）；`open` 返回进度（`open_reads_progress_after_migration`）。
