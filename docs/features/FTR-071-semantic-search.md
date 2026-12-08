# 可选语义检索

- **ID：** FTR-071
- **名称：** 可选语义检索
- **状态：** active
- **代码：** `src/host/modules/search/semantic.ts`（`createSemanticSearchProvider`）；`src/host/modules/search/embeddings.ts`（`createEmbeddingClient`、`EmbeddingError`、`embeddingEndpointOrigin`、`isLocalEndpoint`）；`src/host/modules/search/index-store.ts`（`chapterChunks`、`buildSemanticIndex`、`loadSemanticIndex`、`semanticIndexStats`、`clearSemanticIndexes`）；`src/host/modules/search/settings.ts`（`createSemanticSearchSettings`）；`src/host/modules/search/service.ts`（`createSearch`）；`src/host/app.ts`（`createApp`）；`index.ts`（`Config`）
- **测试：** `tests/semantic-search.test.ts`

## 行为

`reader_search` 与搜索面板默认仍走字面检索。插件配置提供 `semanticSearchEndpoint`、`semanticSearchModel` 与 `semanticSearchApiKeyEnv`；endpoint 为空、未同意或已在隐私中心停用时，检索结果 `provider` 为 `literal`，行为与 0.7.0 一致。配置、同意并启用后，`provider` 为 `semantic`。

单书检索按需为当前书建立或复用索引：章节按 1200 字符、200 字符重叠切块，文本发送到 OpenAI 兼容的 `/embeddings` endpoint，返回向量按余弦相似度排序；命中仍返回 `bookId`、`chapterId`、`offset`、`snippet`、`locator`、`jumpUrl` 与 `KnowledgeSource`。索引记录模型名、`contentKey`、维度与块偏移，不保存正文；同一书内容或模型变化时整书重建。

全库检索只使用已有且版本匹配的索引，不会为了检索把未索引的书发给 Provider；被跳过的书会体现在 `truncated` 与 `booksScanned`/`booksTotal`。索引建立达到上限或结果被截断时同样标记 `truncated`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSemanticSearchProvider` | `src/host/modules/search/semantic.ts:createSemanticSearchProvider` | 查询向量、索引复用/建立与相似度排序 |
| `createEmbeddingClient` | `src/host/modules/search/embeddings.ts:createEmbeddingClient` | 受控 HTTP 调用、向量校验与超时 |
| `chapterChunks` / `buildSemanticIndex` | `src/host/modules/search/index-store.ts:chapterChunks`；`src/host/modules/search/index-store.ts:buildSemanticIndex` | 切块与按书持久化索引 |
| `loadSemanticIndex` | `src/host/modules/search/index-store.ts:loadSemanticIndex` | 校验模型、内容版本与向量形状 |
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 每次请求选择 Provider 并映射错误 |
| `Config` | `index.ts:Config` | 外部 Provider 配置与默认值 |

## 约束与失败行为

- Provider 不可达、超时或 429/5xx 时显式回退字面检索，结果带 `fallback.from='semantic'` 与原因；响应形状、向量维度或数值非法仍报 `search-provider-invalid`，不回退掩盖配置错误。
- 单次请求最多 64 段、单段 8000 字符；每书索引最多 800 块，超出截断并记录。
- 索引只保存向量与位置；API Key 只读环境变量，不落盘。
- 全库检索不自动建索引，只覆盖已有索引的书。
- 删除同内容副本等使书籍 id 消失的操作会删除对应索引；重新扫描或切换书库后，书库中已不存在的书对应索引会被清理；隐私面板只统计当前书库仍存在的书。

## 验收与测试

- 正常路径：配置并同意后单书检索返回语义命中、locator 与索引文件（`semantic_search_indexes_book_and_returns_locators`）。
- 回退：未启用时仍返回字面结果且不调用 Provider（`semantic_search_falls_back_to_literal_when_disabled`）。
- 边界：全库检索只使用已有索引，不发送未索引书籍的正文（`library_scope_uses_existing_indexes_only`）。
- 边界：书库只有一本书时，全库检索也不会自动建索引（`single_book_library_does_not_build_index_for_library_scope`）。
- 边界：内容变化后按书重建索引（`semantic_index_rebuilds_after_content_change`）。
- 边界：删除同内容副本后对应索引文件被移除（`duplicate_delete_removes_semantic_index`）。
- 边界：重新扫描后，已不在书库中的书对应索引被清理（`rescan_prunes_indexes_for_removed_books`）。
- 失败：语义 Provider 暂时不可用时显式回退字面并带 `fallback`（`semantic_provider_failure_falls_back_to_literal_with_notice`）。
- 失败：非法向量使请求以 `search-provider-invalid` 失败（`malformed_vectors_fail_the_provider_request`）。
