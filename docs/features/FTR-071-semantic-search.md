# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`）；`src/host/modules/search/index-store.ts`（`buildSemanticIndex`）；`src/host/modules/search/index-build.ts`（`createSemanticIndexBuilder`）；`src/host/modules/search/hybrid.ts`（`createHybridSearchProvider`）；`src/host/modules/search/semantic-config.ts`
- **测试：** `tests/semantic-search.test.ts`；`tests/semantic-build.test.ts`；`tests/semantic-index-races.test.ts`

## 行为
未配置/未同意字面；`hybrid` 少3条补语义；`semantic` 全向量；1200/200切块走 `/embeddings` 排序含定位，限章不落盘，全库仅已有索引
索引存向量/位置与模型/contentKey/指纹/维度/偏移，变重建；`truncated`/扫描；跳过写入计 `skipped`
## 接口与代码映射
见代码字段
## 约束与失败行为
失败/超时/5xx/设置失败回退带 `fallback.from`；非法 `fallback`/响应报 `search-provider-invalid`；失效字面
≤64段/≤8000字、每书≤800块；Key 读环境；`status.error` 仅安全码含 `pdf-too-many-pages`，内部留日志
统计现存；prune 失效不写；`indexed+skipped+failed=done`，嵌入失败停，取消停用不计

## 验收与测试
- （`semantic_search_indexes_book_and_returns_locators`）（`semantic_is_opt_in_and_defaults_to_literal`）（`hybrid_supplements_sparse_literal_results`）（`semantic_search_falls_back_to_literal_when_disabled`）（`semantic_provider_failure_falls_back_to_literal_with_notice`）（`malformed_vectors_fail_the_provider_request`）（`invalid_embedding_indexes_fail_the_provider_request`）
- （`library_scope_uses_existing_indexes_only`）（`single_book_library_does_not_build_index_for_library_scope`）（`chapter_scope_embeds_only_requested_chapter_without_persisting`）
- （`semantic_index_rebuilds_after_content_change`）（`duplicate_delete_removes_semantic_index`）（`rescan_prunes_indexes_for_removed_books`）（`semantic_index_rebuilds_when_provider_changes_with_same_model`）（`semantic_build_reindexes_when_provider_changes_with_same_model`）（`legacy_semantic_index_without_fingerprint_is_rejected`）
- （`semantic_config_from_ui_enables_provider_without_restart`）（`semantic_config_change_revokes_consent_and_disables`）（`semantic_build_indexes_library_and_reports_progress`）（`semantic_build_requires_enabled_search`）（`semantic_config_rejects_invalid_endpoint`）
- （`in_flight_index_build_does_not_write_after_delete`）（`in_flight_index_build_does_not_write_after_clear`）（`clear_race_blocks_index_write`）（`delete_race_blocks_index_write`）（`prune_cancels_in_flight_build`）（`builder_does_not_count_skipped_write`）（`delete_race_during_remove_blocks_index_write`）（`clear_race_during_remove_blocks_index_write`）（`prune_race_during_remove_blocks_index_write`）（`builder_skips_books_removed_from_library_during_build`）（`remove_failures_still_invalidate_inflight_builds`）（`prune_scan_failures_still_invalidate_active_builds`）（`builder_counts_failed_and_cancelled_books_once`）（`builder_skips_book_deleted_after_membership_check`）（`search_skips_build_for_removed_book`）（`prune_before_build_blocks_write`）（`membership_failure_keeps_literal`）（`build_error_sanitized`）
- （`settings_read_fallback`）（`pdf_build_error_safe`）（`fallback_validated`）（`invalid_fallback_rejected`）
