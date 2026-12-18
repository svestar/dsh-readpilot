# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`）；`src/host/modules/search/index-store.ts`（`buildSemanticIndex`）；`src/host/modules/search/index-build.ts`（`createSemanticIndexBuilder`）；`src/host/modules/search/hybrid.ts`（`createHybridSearchProvider`）；`src/host/modules/search/semantic-config.ts`
- **测试：** `tests/semantic-search.test.ts`；`tests/semantic-build.test.ts`

## 行为

`reader_search` 默认字面（`mode=literal`）；`mode=hybrid` 在字面命中少于 3 条时补充语义候选，`mode=semantic` 完全走向量。需配置、同意启用且同意匹配当前配置，否则退回字面。

单书检索按需建索引：章节按 1200/200 字符切块（跳过空白块），经 `/embeddings` 向量化排序；命中带 locator、jumpUrl 与 KnowledgeSource。章节限定缺索引时只外发该章节且不落盘。索引记录模型、contentKey、配置指纹、维度与块偏移；内容、模型、Provider 配置变化或旧索引缺指纹时重建。

全库只用已有索引，不外发未索引的书；范围见 `truncated` 与 `booksScanned`/`booksTotal`。设置页顺序建库并跳过已有。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSemanticSearchProvider` | `src/host/modules/search/semantic.ts:createSemanticSearchProvider` | 查询与排序 |
| `createSemanticIndexBuilder` | `src/host/modules/search/index-build.ts:createSemanticIndexBuilder` | 建库、进度与停止 |
| `createEmbeddingClient` | `src/host/modules/search/embeddings.ts:createEmbeddingClient` | HTTP 与校验 |
| `resolveSemanticConfig` | `src/host/modules/search/semantic-config.ts:resolveSemanticConfig` | 合并配置 |
| `buildSemanticIndex` | `src/host/modules/search/index-store.ts:buildSemanticIndex` | 切块与持久化 |

## 约束与失败行为

- 不可达、超时或 429/5xx 回退字面，带 `fallback.from` 与原因；响应非法报 `search-provider-invalid`。
- 未配置、未同意、停用或同意失效时仍返回字面。
- 单次最多 64 段、单段 8000 字符；每书最多 800 块。
- 索引只存向量、位置与配置指纹；API Key 只读环境变量，不落盘。
- 删副本、重扫或切换书库后清理失效索引；统计只计现存书。
- 写入、删除、清空共用队列，清理后构建不写回。

## 验收与测试

- 检索与排序（`semantic_search_indexes_book_and_returns_locators`）（`semantic_is_opt_in_and_defaults_to_literal`）（`hybrid_supplements_sparse_literal_results`）（`semantic_search_falls_back_to_literal_when_disabled`）（`semantic_provider_failure_falls_back_to_literal_with_notice`）。
- 范围与重建（`library_scope_uses_existing_indexes_only`）（`single_book_library_does_not_build_index_for_library_scope`）（`chapter_scope_embeds_only_requested_chapter_without_persisting`）（`semantic_index_rebuilds_after_content_change`）（`duplicate_delete_removes_semantic_index`）（`rescan_prunes_indexes_for_removed_books`）。
- 非法输入（`malformed_vectors_fail_the_provider_request`）（`invalid_embedding_indexes_fail_the_provider_request`）。
- 配置与建索引（`semantic_config_from_ui_enables_provider_without_restart`）（`semantic_config_change_revokes_consent_and_disables`）（`semantic_build_indexes_library_and_reports_progress`）（`semantic_build_requires_enabled_search`）（`semantic_config_rejects_invalid_endpoint`）。
- 指纹与并发（`semantic_index_rebuilds_when_provider_changes_with_same_model`）（`semantic_build_reindexes_when_provider_changes_with_same_model`）（`legacy_semantic_index_without_fingerprint_is_rejected`）（`in_flight_index_build_does_not_write_after_delete`）（`in_flight_index_build_does_not_write_after_clear`）。
