# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`）；`src/host/modules/search/index-store.ts`（`buildSemanticIndex`、`loadSemanticIndex`）；`src/host/modules/search/index-build.ts`（`createSemanticIndexBuilder`）；`src/host/modules/search/hybrid.ts`（`createHybridSearchProvider`）；`src/host/modules/search/semantic-config.ts`（`resolveSemanticConfig`）
- **测试：** `tests/semantic-search.test.ts`；`tests/semantic-build.test.ts`

## 行为

`reader_search` 默认走字面检索（`mode=literal`）。`mode=hybrid` 只在字面命中少于 3 条时把语义候选补到结果尾部；`mode=semantic` 才完全使用向量检索。两种模式都需在设置页配置、同意并启用，否则退回字面。

单书检索按需建立或复用索引：章节按 1200 字符、200 字符重叠切块，发送到 OpenAI 兼容的 `/embeddings`，按余弦相似度排序；命中仍带 locator、jumpUrl 与 KnowledgeSource。索引只存模型、contentKey、维度与块偏移，不保存正文；内容或模型变化时重建。

全库检索只使用已有索引，不会为了检索自动把未索引的书发给 Provider；覆盖范围通过 `truncated` 与 `booksScanned`/`booksTotal` 报告。设置页可显式建库索引，顺序处理并显示进度，已有索引跳过。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSemanticSearchProvider` | `src/host/modules/search/semantic.ts:createSemanticSearchProvider` | 查询向量、索引复用/建立与排序 |
| `createSemanticIndexBuilder` | `src/host/modules/search/index-build.ts:createSemanticIndexBuilder` | 顺序建库索引、进度与停止 |
| `createEmbeddingClient` | `src/host/modules/search/embeddings.ts:createEmbeddingClient` | HTTP 调用、超时与向量校验 |
| `resolveSemanticConfig` | `src/host/modules/search/semantic-config.ts:resolveSemanticConfig` | 合并 UI 配置与插件默认值 |
| `buildSemanticIndex` | `src/host/modules/search/index-store.ts:buildSemanticIndex` | 切块、批量向量化与持久化 |

## 约束与失败行为

- Provider 不可达、超时或 429/5xx 时显式回退字面检索，结果带 `fallback.from`（`semantic` 或 `hybrid`）与原因；响应形状、向量维度或数值非法仍报 `search-provider-invalid`，不回退掩盖配置错误。
- 未配置、未同意或停用时，即使请求 `mode=hybrid/semantic` 也返回字面结果，不会报错。
- 单次最多 64 段、单段 8000 字符；每书最多 800 块。
- 索引只保存向量与位置；API Key 只读环境变量，不落盘。
- 删除同内容副本、重新扫描或切换书库后，已不存在书籍的索引会被清理；隐私面板只统计当前书库仍存在的书。

## 验收与测试

- 单书检索返回语义命中、locator 与索引（`semantic_search_indexes_book_and_returns_locators`）。
- 默认：启用语义后省略 `mode` 仍是字面且不调用 Provider（`semantic_is_opt_in_and_defaults_to_literal`）；`mode=hybrid` 在字面稀疏时补充（`hybrid_supplements_sparse_literal_results`）。
- 回退：未启用时不调用 Provider（`semantic_search_falls_back_to_literal_when_disabled`）；暂时故障时回退并带通知（`semantic_provider_failure_falls_back_to_literal_with_notice`）。
- 边界：全库只用已有索引（`library_scope_uses_existing_indexes_only`）；单书书库也不自动建（`single_book_library_does_not_build_index_for_library_scope`）；内容变化重建（`semantic_index_rebuilds_after_content_change`）；删副本与重扫清理（`duplicate_delete_removes_semantic_index`、`rescan_prunes_indexes_for_removed_books`）。
- 失败：非法向量报 `search-provider-invalid`（`malformed_vectors_fail_the_provider_request`）。
- 配置与建索引：保存后立即生效（`semantic_config_from_ui_enables_provider_without_restart`）；改配置撤销同意（`semantic_config_change_revokes_consent_and_disables`）；建索引汇报进度并跳过已有（`semantic_build_indexes_library_and_reports_progress`）；未启用不能建（`semantic_build_requires_enabled_search`）；非法地址被拒绝（`semantic_config_rejects_invalid_endpoint`）。
