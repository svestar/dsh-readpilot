# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`）；`src/host/modules/search/index-store.ts`（`buildSemanticIndex`）；`src/host/modules/search/index-build.ts`（`createSemanticIndexBuilder`）；`src/host/modules/search/hybrid.ts`（`createHybridSearchProvider`）；`src/host/modules/search/semantic-config.ts`
- **测试：** `tests/semantic-search.test.ts`；`tests/semantic-build.test.ts`

## 行为

`reader_search` 默认字面检索（`mode=literal`）；`mode=hybrid` 在字面命中少于 3 条时补充语义候选，`mode=semantic` 完全走向量。两者都需配置、同意并启用且同意匹配当前配置，否则退回字面。

单书检索按需建索引：章节按 1200/200 字符切块（跳过空白块），经 `/embeddings` 向量化排序；命中带 locator、jumpUrl 与 KnowledgeSource。章节限定检索缺少索引时只外发该章节且不落盘。索引只存模型、contentKey、维度与块偏移；内容或模型变化时重建。

全库检索只用已有索引，不自动外发未索引的书；覆盖范围见 `truncated` 与 `booksScanned`/`booksTotal`。设置页可建库索引，顺序处理并跳过已有。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSemanticSearchProvider` | `src/host/modules/search/semantic.ts:createSemanticSearchProvider` | 查询向量、索引复用/建立与排序 |
| `createSemanticIndexBuilder` | `src/host/modules/search/index-build.ts:createSemanticIndexBuilder` | 单实例建库、进度与停止 |
| `createEmbeddingClient` | `src/host/modules/search/embeddings.ts:createEmbeddingClient` | HTTP 调用、超时与向量校验 |
| `resolveSemanticConfig` | `src/host/modules/search/semantic-config.ts:resolveSemanticConfig` | 合并 UI 配置与插件默认值 |
| `buildSemanticIndex` | `src/host/modules/search/index-store.ts:buildSemanticIndex` | 切块、批量向量化与持久化 |

## 约束与失败行为

- 不可达、超时或 429/5xx 时回退字面，结果带 `fallback.from`（`semantic`/`hybrid`）与原因；响应形状、维度或数值非法报 `search-provider-invalid`，不用回退掩盖错误。
- 未配置、未同意、停用或配置变化后同意失效时，请求 hybrid/semantic 仍返回字面。
- 单次最多 64 段、单段 8000 字符；每书最多 800 块。
- 索引只保存向量与位置；API Key 只读环境变量，不落盘。
- 删副本、重扫或切换书库后，失效索引会被清理；隐私面板只统计现存书籍。

## 验收与测试

- 单书检索返回命中、locator 与索引（`semantic_search_indexes_book_and_returns_locators`）。
- 默认：省略 `mode` 仍是字面且不调用 Provider（`semantic_is_opt_in_and_defaults_to_literal`）；`mode=hybrid` 在字面稀疏时补充（`hybrid_supplements_sparse_literal_results`）。
- 回退：未启用时不调用 Provider（`semantic_search_falls_back_to_literal_when_disabled`）；暂时故障回退并带通知（`semantic_provider_failure_falls_back_to_literal_with_notice`）。
- 边界：全库只用已有索引（`library_scope_uses_existing_indexes_only`）；单书书库不自动建（`single_book_library_does_not_build_index_for_library_scope`）；章节检索只外发该章节且不落盘（`chapter_scope_embeds_only_requested_chapter_without_persisting`）；内容变化重建（`semantic_index_rebuilds_after_content_change`）；删副本与重扫清理（`duplicate_delete_removes_semantic_index`、`rescan_prunes_indexes_for_removed_books`）。
- 失败：非法向量或重复/越界索引均报 `search-provider-invalid`（`malformed_vectors_fail_the_provider_request`、`invalid_embedding_indexes_fail_the_provider_request`）。
- 配置与建索引：保存即生效（`semantic_config_from_ui_enables_provider_without_restart`）；改配置撤销同意（`semantic_config_change_revokes_consent_and_disables`）；建索引汇报进度（`semantic_build_indexes_library_and_reports_progress`）；未启用不能建（`semantic_build_requires_enabled_search`）；非法地址被拒绝（`semantic_config_rejects_invalid_endpoint`）。
