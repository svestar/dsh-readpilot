# 检索范围与归一化

- **ID：** FTR-066
- **名称：** 检索范围与归一化
- **状态：** active
- **代码：** `src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/provider.ts`（`SearchProvider`、`SearchProviderError`、`createLiteralSearchProvider`、`validateSearchProviderResult`）；`src/host/modules/search/normalize.ts`（`normalizeSearchText`）；`src/host/modules/search/tools.ts`（`reader_search`）；`src/shared/contracts/search.ts`（`SearchScope`、`SearchResult`）
- **测试：** `tests/search-scope.test.ts`；`tests/search-provider.test.ts`；`tests/search-provider-fallback.test.ts`

## 行为

`reader_search` 支持 `chapter`/`scope`/`contextChars`/`normalized`/`mode`：`chapter` 按 id 或精确标题；`scope` 取 `book`/`library`，省略按有无 `book` 推断；`contextChars` 默认 180、上限 2000；`normalized=true` 忽略空白标点，偏移/来源用原文坐标；`mode` 默认 `literal`，语义见 [FTR-071](FTR-071-semantic-search.md)。

默认字面量 Provider，可注入 `SearchProvider`（缺省 `createLiteralSearchProvider`）。结果含 `scope`/`normalized`/`provider`/`mode`/可选 `chapterId`，命中带 `source`。自带 `fallback` 透传并 `truncated=true`；`degradesToLiteral` Provider（含直连内置语义/混合）降级改标 literal，其余自定义保留名称与 `modeOfProvider`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 范围校验与 Provider 调用 |
| `SearchProvider` | `src/host/modules/search/provider.ts:SearchProvider` | 可插拔检索、错误语义与结果校验 |
| `normalizeSearchText` | `src/host/modules/search/normalize.ts:normalizeSearchText` | 归一化并映射回原文偏移 |

## 约束与失败行为

`chapter` 须配 `book`，显式 `scope` 与 `book` 有无不符报 `invalid-search-scope`；章节不存在报 `chapter-not-found` 及候选。`normalized` 不改原文，归一化后不足 2 字符报 `invalid-query`。非 text 见 FTR-068；全库≤20 本，预算/失败书见 FTR-008。Provider 仅接收范围与预算，用 `limited`/`scanned`/`unreadable` 报不完整。抛错按 `retryable`：非 `degradesToLiteral` 报 `search-provider-unavailable`/`search-provider-invalid` 不回退；声明 `degradesToLiteral` 的可重试异常回退内置字面；自定义 semantic/hybrid 名无标记不回退。结果校验 envelope 与 `matches`/`unreadableBooks`：字段类型、非负 offset、`source.location`/标题/jumpUrl 一致、`quote` 非空、命中/`scanned` 不超 `maxResults`/请求数、书/章在范围内、`unreadable` 等于 `unreadableBooks.length>0`，否则 `search-provider-invalid`。

## 验收与测试

- 范围与归一化（`search_supports_chapter_scope_context_and_normalization`）。
- 注入 Provider（`search_uses_an_injected_provider`）。
- 普通错误不重试（`search_provider_errors_are_not_retryable_by_default`）；暂时错误可重试（`search_provider_transient_errors_are_retryable`）。
- 自定义 fallback 保留来源（`search_provider_for_custom_fallback_keeps_source`）。
- 元数据缺失/非法元素/不一致/范围外被拒（`search_provider_invalid_results_are_rejected`）（`search_provider_rejects_malformed_matches`、`search_provider_rejects_malformed_unreadable_books`）（`search_provider_rejects_invalid_metadata`）（`search_provider_rejects_out_of_scope_results`）。
- 降级/回退按 `degradesToLiteral`（`direct_builtin_hybrid_fallback_relabels_literal`）（`direct_builtin_semantic_error_falls_back_without_recursion`）（`custom_semantic_names_without_degrades_flag_do_not_fall_back`）（`custom_degrades_to_literal_provider_falls_back_on_retryable_error`）（`provider_for_degrades_to_literal_fallback_relabels_literal`）。
