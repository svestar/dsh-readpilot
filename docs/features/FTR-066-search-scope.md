# 检索范围与归一化

- **ID：** FTR-066
- **名称：** 检索范围与归一化
- **状态：** active
- **代码：** `src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/provider.ts`（`SearchProvider`、`createLiteralSearchProvider`、`validateSearchProviderResult`）；`src/host/modules/search/normalize.ts`（`normalizeSearchText`）；`src/shared/contracts/search.ts`（`SearchScope`、`SearchResult`）
- **测试：** `tests/search-scope.test.ts`；`tests/search-provider.test.ts`；`tests/search-provider-fallback.test.ts`

## 行为

`reader_search` 支持 `chapter`/`scope`/`contextChars`/`normalized`/`mode`：`chapter` 按 id 或精确标题；`scope` 取 `book`/`library`，省略按有无 `book` 推断；`contextChars` 默认 180、上限 2000；`normalized=true` 忽略空白标点，偏移/来源用原文坐标；`mode` 默认 `literal`，语义见 [FTR-071](FTR-071-semantic-search.md)。

支持默认字面量与自定义 `SearchProvider`。结果含 `scope`/`normalized`/`provider`/`mode`/`chapterId`/`source`；正文命中 `kind` 恒为 `text`。只有实际字面正文结果可报 `mode: literal`；仅有 `partial` 降级或保留自定义来源模式时不改标。有 `degradesToLiteral` 且自报 `fallback` 时改标 `literal`，否则留名称与 `modeOfProvider`；`fallback` 透传，`truncated=true`，`cause` 分不可用（初始化失败或可重试错误整体回退）和部分降级。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 范围校验与 Provider 调用 |
| `normalizeSearchText` | `src/host/modules/search/normalize.ts:normalizeSearchText` | 归一化与原文偏移 |

## 约束与失败行为

`chapter` 须配 `book`；范围不符报 `invalid-search-scope`，缺章报 `chapter-not-found`。`normalized` 不改原文，归一化不足 2 字符报 `invalid-query`。非 text 见 FTR-068；全库≤20 本、预算与失败书见 FTR-008。Provider 的 `limited`/`scanned`/`unreadable` 报不全。无 `degradesToLiteral` 的可重试或永久失败报 `search-provider-unavailable`/`search-provider-invalid`；有标记的可重试错误与选择失败走内置字面，选择失败记 `cause: 'unavailable'`。`fallback.cause` 限两种，否则 `search-provider-invalid`。结果校验字段类型、offset、范围、`source`/跳转、quote、上限及 `unreadable`。

## 验收与测试

- 范围与归一化（`search_supports_chapter_scope_context_and_normalization`）、注入 Provider（`search_uses_an_injected_provider`）。
- 普通错误不重试（`search_provider_errors_are_not_retryable_by_default`）、暂时错误可重试（`search_provider_transient_errors_are_retryable`）。
- 自定义 fallback 保留来源（`search_provider_for_custom_fallback_keeps_source`）。
- 元数据缺失/非法/范围外被拒（`search_provider_invalid_results_are_rejected`、`search_provider_rejects_malformed_matches`、`search_provider_rejects_malformed_unreadable_books`、`search_provider_rejects_invalid_metadata`、`search_provider_rejects_out_of_scope_results`）。
- 降级/回退按 `degradesToLiteral`，选择失败仍走字面（`direct_builtin_hybrid_fallback_relabels_literal`、`direct_builtin_semantic_error_falls_back_without_recursion`、`custom_semantic_names_without_degrades_flag_do_not_fall_back`、`custom_degrades_to_literal_provider_falls_back_on_retryable_error`、`provider_for_degrades_to_literal_fallback_relabels_literal`、`provider_for_init_failure_runs_literal_and_relabels_result`）。
- 非法 `fallback.cause` 被拒（`search_provider_rejects_invalid_fallback_cause`）。
- 文本 Provider 的 `kind` 被覆盖时仍按 `text` 解析（`text_search_keeps_custom_provider_hit_kind_text`）。
