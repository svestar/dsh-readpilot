# ADR-020：书籍身份使用内容指纹与持久索引

- **状态：** accepted
- **日期：** 2026-11-10
- **范围：** FTR-045

## 背景

`bookId` 由路径 SHA-1 生成，路径一变，批注、进度、会话、长笔记和记忆就和新书对不上。直接改用内容哈希为主 ID 需迁移 0.3 数据，风险高；不迁移又会在移动书库时丢关联。

## 决策

1. 保留现有路径生成的 `bookId`，新增内容指纹 `contentKey`：EPUB、TXT、MD 按全文 SHA-256，PDF 按文件大小 + 首尾 64 KiB 的 SHA-256（小文件读全文）。
2. 在 `$DSH_HOME/dsh-readpilot/library-index.json` 持久化 `bookId`、`contentKey`、路径与文件元数据。
3. 扫描时优先按路径匹配；旧路径不存在但 `contentKey` 命中时复用旧 `bookId`，把路径更新为新位置。
4. 同一路径内容变化保留 `bookId`，只更新 `contentKey`；内容相同、路径不同的文件标记 `duplicateOf`，不自动合并。只有精确 `contentKey` 决定内容相等与副本关系；旧采样键只用于旧索引记录的改名/移动迁移，不参与主副本判定。调和分两遍：先解析全部 `bookId` 并迁移路径/指纹、暂存原 `duplicateOf`；再按当前精确 `contentKey` 重建主副本，重建时保留未扫描侧旧关系（双向），最终仅当双方本轮确认内容不同才清空。主记录改名而副本留在原路径时保持原主副本关系。
5. 副本由用户选择删除，删除前二次确认；删副本移除文件与索引，删主时若剩余副本无批注、进度、会话、标签、评分或长笔记，则提升为主并沿用原 `bookId`；有数据拒绝。
6. 索引缺失、损坏或版本不符时从空索引重建（其他 I/O 错误上抛）；读取内容失败的文件跳过，不阻塞其余书库。
7. EPUB 与 TXT/MD 指纹改为全量 SHA-256 后仍保留旧首尾采样键作为兼容回退：扫描仅在传入旧索引且候选无同路径/精确记录、存在待迁移旧记录时按需计算旧键（只按大小匹配、允许跨格式改名，超过 `MAX_LEGACY_KEY_BYTES` 跳过并记入 `legacyKeysSkipped`），改名/移动且精确键无匹配时用旧键命中旧索引记录、复用 `bookId` 并写回新键，但不用旧键建立或继承副本关系；旧备份恢复在精确匹配失败后按旧键匹配目标 EPUB/TXT/MD（可跨格式、跳过副本），不限文件大小（只读首尾固定块），仅唯一候选迁移，多候选跳过并在可选 `ambiguous` 报告。索引与备份格式保持 1，旧文件无须迁移；新记录和新备份只写全量键。

## 备选方案

- 用内容哈希直接作为 `bookId`：改名后可复用，但需要迁移所有既有数据，并与 0.3 数据不兼容。
- 用书名/作者作为身份：无需读取文件，但同名书、合集和多版本会产生歧义。
- 自动合并同内容副本：实现简单，但会把用户明确保留的两份书悄悄合成一份，且副本数据归属不明确。
- 不做索引、每次扫描重建：无法在移动后复用旧 ID，批注仍会丢。

## 后果

收益：改名、移动目录后保留批注/进度/长笔记关联；同内容副本可见且不丢文件；0.3 已有 `bookId` 不变。

代价：EPUB、TXT、MD 每次扫描全文读取，PDF 仍读首尾块且采样有理论碰撞；索引需持久化与清理；删除不可恢复；删主仅提升无数据副本，副本数据不迁移；同路径替换内容仍沿用旧 `bookId`，可能误认同一本书。

验证：内容指纹、改名复用、副本删除、主记录删除后的 ID 提升、副本有数据拒绝删除（`content_key_ignores_path_and_changes_with_content`、`rename_reuses_book_id`、`duplicate_content_is_marked`、`rename_preserves_book_id_and_notes`、`duplicate_copy_can_be_deleted`、`delete_primary_promotes_copy_and_keeps_notes`、`duplicate_with_user_data_cannot_delete`）；指纹算法与旧键迁移（`epub_content_key_hashes_full_content`、`text_content_key_hashes_full_content`、`legacy_epub_index_record_keeps_book_id_after_rename`、`legacy_text_index_record_keeps_book_id_after_rename`、`legacy_sampled_collision_does_not_create_duplicates`、`legacy_path_migration_preserves_duplicate_without_primary_flip`、`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`、`legacy_primary_rename_with_copy_in_place_keeps_roles`、`replaced_primary_content_clears_dependent_duplicate`、`legacy_key_skipped_for_oversized_file`、`legacy_text_rename_to_markdown_keeps_book_id`、`unscanned_legacy_duplicate_keeps_relation_until_rescan`、`unscanned_side_keeps_duplicate_relation_both_directions`、`scanned_content_change_clears_duplicate_relation`、`large_markdown_middle_change_rebuilds_cache_and_search`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_matches_legacy_sampled_cross_format_text_target`、`backup_restore_matches_legacy_sampled_large_file`、`backup_restore_skips_ambiguous_legacy_text_key_candidates`、`backup_panel_reports_ambiguous_restore_results`）；真实文件移动与 UI 弹窗仍需手动回归。
