# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`）；`src/host/modules/search/index-store.ts`（`buildSemanticIndex`）；`src/host/modules/search/index-build.ts`（`createSemanticIndexBuilder`）；`src/host/modules/search/hybrid.ts`（`createHybridSearchProvider`）；`src/host/modules/search/semantic-config.ts`
- **测试：** `tests/semantic-search.test.ts`；`tests/semantic-build.test.ts`

## 行为

`reader_search` 默认字面；`hybrid` 不足 3 条补语义；`semantic` 全向量；需配置同意否则退字面。
单书：1200/200 字符切块（跳空白）经 `/embeddings` 排序，含 locator、jumpUrl、KnowledgeSource；章节限定只发该章不落盘。索引记模型、contentKey、指纹、维度、块偏移，变则重建。
全库仅用已有索引；范围：`truncated`、`booksScanned`/`booksTotal`；建库跳过已有，跳过写入计 `skipped`。

## 接口与代码映射

`src/host/modules/search/semantic.ts:createSemanticSearchProvider`、`src/host/modules/search/index-build.ts:createSemanticIndexBuilder`、`src/host/modules/search/embeddings.ts:createEmbeddingClient`、`src/host/modules/search/semantic-config.ts:resolveSemanticConfig`、`src/host/modules/search/index-store.ts:buildSemanticIndex`

## 约束与失败行为

- 失败/超时/429/5xx 回退带 `fallback.from`/原因；非法响应 `search-provider-invalid`；未配置/未同意/停用/失效返字面。
- 单次≤64 段、单段≤8000 字符、每书≤800 块；索引存向量/位置/指纹，API Key 只读环境变量。
- 删副本/重扫/切库清索引，统计只计现存书；增删清同队列，清理后失效 generation，prune 首尾失效活跃构建，清理期间不写回；`indexed+skipped+failed=done`。

## 验收与测试

- 检索：索引、默认字面、回退、混合、非法向量（`semantic_search_indexes_book_and_returns_locators`）（`semantic_is_opt_in_and_defaults_to_literal`）（`hybrid_supplements_sparse_literal_results`）（`semantic_search_falls_back_to_literal_when_disabled`）（`semantic_provider_failure_falls_back_to_literal_with_notice`）（`malformed_vectors_fail_the_provider_request`）（`invalid_embedding_indexes_fail_the_provider_request`）。
- 范围：全库索引、单书库、章节限定（`library_scope_uses_existing_indexes_only`）（`single_book_library_does_not_build_index_for_library_scope`）（`chapter_scope_embeds_only_requested_chapter_without_persisting`）。
- 维护：重建、清理（`semantic_index_rebuilds_after_content_change`）（`duplicate_delete_removes_semantic_index`）（`rescan_prunes_indexes_for_removed_books`）（`semantic_index_rebuilds_when_provider_changes_with_same_model`）（`semantic_build_reindexes_when_provider_changes_with_same_model`）（`legacy_semantic_index_without_fingerprint_is_rejected`）。
- 配置：生效/撤销/端点、进度（`semantic_config_from_ui_enables_provider_without_restart`）（`semantic_config_change_revokes_consent_and_disables`）（`semantic_build_indexes_library_and_reports_progress`）（`semantic_build_requires_enabled_search`）（`semantic_config_rejects_invalid_endpoint`）。
- 并发：清理跳过、计 skipped（`in_flight_index_build_does_not_write_after_delete`）（`in_flight_index_build_does_not_write_after_clear`）（`clear_race_blocks_index_write`）（`delete_race_blocks_index_write`）（`prune_cancels_in_flight_build`）（`builder_does_not_count_skipped_write`）（`delete_race_during_remove_blocks_index_write`）（`clear_race_during_remove_blocks_index_write`）（`prune_race_during_remove_blocks_index_write`）。
