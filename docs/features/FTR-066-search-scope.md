# 检索范围与归一化

- **ID：** FTR-066
- **名称：** 检索范围与归一化
- **状态：** active
- **代码：** `src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/provider.ts`（`SearchProvider`、`SearchProviderError`、`createLiteralSearchProvider`、`validateSearchProviderResult`）；`src/host/modules/search/normalize.ts`（`normalizeSearchText`）；`src/host/modules/search/tools.ts`（`reader_search`）；`src/shared/contracts/search.ts`（`SearchScope`、`SearchResult`）
- **测试：** `tests/search-scope.test.ts`；`tests/search-provider.test.ts`；`tests/search-provider-fallback.test.ts`

## 行为

`reader_search` 支持 `chapter`/`scope`/`contextChars`/`normalized`/`mode`：`chapter` 按 id 或精确标题；`scope` 取 `book`/`library`，省略按有无 `book` 推断；`contextChars` 默认 180、上限 2000；`normalized=true` 忽略空白标点，偏移/来源用原文坐标；`mode` 默认 `literal`，语义见 [FTR-071](FTR-071-semantic-search.md)。

默认字面量 Provider，可注入 `SearchProvider`。结果含 `scope`/`normalized`/`provider`/`mode`/可选 `chapterId`，命中带 `source`。任何 Provider（含自定义）声明 `degradesToLiteral` 且自报 `fallback` 即改标 `literal`，否则留名称与 `modeOfProvider`；`fallback` 透传且 `truncated=true`，`cause` 分 `unavailable`（初始化失败或可重试异常整体回退）与 `partial`（自报部分降级，缺省即此）。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 范围校验与 Provider 调用 |
| `normalizeSearchText` | `src/host/modules/search/normalize.ts:normalizeSearchText` | 归一化与原文偏移 |

## 约束与失败行为

`chapter` 须配 `book`；`scope` 与 `book` 不符报 `invalid-search-scope`，缺章报 `chapter-not-found`。`normalized` 不改原文，归一化后不足 2 字符报 `invalid-query`。非 text 见 FTR-068；全库≤20 本、预算与失败书见 FTR-008。Provider 只拿范围与预算，以 `limited`/`scanned`/`unreadable` 报不全。抛错按 `retryable`：无 `degradesToLiteral` 报 `search-provider-unavailable`/`search-provider-invalid`；有标记的可重试异常与选择失败改走内置字面并标 `literal`，选择失败记 `cause: 'unavailable'`；自定义语义/混合名无标记不回退。`fallback.cause` 仅 `unavailable`/`partial`，否则 `search-provider-invalid`。结果校验字段类型、offset、`source.location`/标题/jumpUrl 一致、`quote` 非空、上限与范围、`unreadable` 与清单一致。

## 验收与测试

- 范围与归一化（`search_supports_chapter_scope_context_and_normalization`）、注入 Provider（`search_uses_an_injected_provider`）。
- 普通错误不重试（`search_provider_errors_are_not_retryable_by_default`）、暂时错误可重试（`search_provider_transient_errors_are_retryable`）。
- 自定义 fallback 保留来源（`search_provider_for_custom_fallback_keeps_source`）。
- 元数据缺失/非法/范围外被拒（`search_provider_invalid_results_are_rejected`、`search_provider_rejects_malformed_matches`、`search_provider_rejects_malformed_unreadable_books`、`search_provider_rejects_invalid_metadata`、`search_provider_rejects_out_of_scope_results`）。
- 降级/回退按 `degradesToLiteral`，选择失败仍走字面（`direct_builtin_hybrid_fallback_relabels_literal`、`direct_builtin_semantic_error_falls_back_without_recursion`、`custom_semantic_names_without_degrades_flag_do_not_fall_back`、`custom_degrades_to_literal_provider_falls_back_on_retryable_error`、`provider_for_degrades_to_literal_fallback_relabels_literal`、`provider_for_init_failure_runs_literal_and_relabels_result`）。
- 非法 `fallback.cause` 被拒（`search_provider_rejects_invalid_fallback_cause`）。
