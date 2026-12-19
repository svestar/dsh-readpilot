# 检索范围与归一化

- **ID：** FTR-066
- **名称：** 检索范围与归一化
- **状态：** active
- **代码：** `src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/provider.ts`（`SearchProvider`、`SearchProviderError`、`createLiteralSearchProvider`、`validateSearchProviderResult`）；`src/host/modules/search/normalize.ts`（`normalizeSearchText`）；`src/host/modules/search/tools.ts`（`reader_search`）；`src/shared/contracts/search.ts`（`SearchScope`、`SearchResult`）
- **测试：** `tests/search-scope.test.ts`；`tests/search-provider.test.ts`

## 行为

`reader_search` 支持 `chapter`、`scope`、`contextChars`、`normalized` 与 `mode`。`chapter` 按章节 id 或精确标题限定；`scope` 取 `book`/`library`，省略按是否提供 `book` 推断；`contextChars` 默认 180、上限 2000；`normalized=true` 忽略空白与标点，命中偏移与来源仍用原文坐标；`mode` 默认 `literal`，语义模式见 [FTR-071](FTR-071-semantic-search.md)。

默认字面量 Provider；可注入 `SearchProvider`，未注入时回退 `createLiteralSearchProvider`。结果返回 `scope`、`normalized`、`provider`、`mode`、可选 `chapterId`，命中统一带 `source`。自带 `fallback` 时透传并 `truncated=true`；自定义 Provider 保留实际 `provider`/`modeOfProvider`，仅内置语义/混合降级改标 `literal`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 范围校验与 Provider 调用 |
| `SearchProvider` | `src/host/modules/search/provider.ts:SearchProvider` | 可插拔检索、错误语义与结果校验 |
| `normalizeSearchText` | `src/host/modules/search/normalize.ts:normalizeSearchText` | 归一化并映射回原文偏移 |

## 约束与失败行为

`chapter` 须同时提供 `book`，否则报 `invalid-search-scope`；显式 `scope` 与 `book` 有无不一致同样报错。章节不存在返回 `chapter-not-found` 与候选。`normalized` 不改原文；归一化后不足 2 字符报 `invalid-query`。非 text 目标见 FTR-068。全库最多扫 20 本，预算/失败书见 FTR-008。Provider 只接收限定范围与预算，以 `limited`/`scanned`/`unreadable` 报告不完整。非语义注入 Provider 抛错按 `retryable` 返回 `search-provider-unavailable` 或 `search-provider-invalid`，不回退字面；语义回退见 FTR-071。Provider 结果校验外层 envelope 与每个 `matches`/`unreadableBooks`：字段类型、非负 offset、`source.location`/标题/jumpUrl 与命中一致、`quote` 非空、命中与 `scanned` 不超 `maxResults`/请求数；书/章须在范围内；`unreadable` 等于 `unreadableBooks.length > 0`。否则报 `search-provider-invalid`。

## 验收与测试

- 正常路径：章节限定、scope 校验、contextChars 与归一化命中，且 offset/quote 保持原文坐标（`search_supports_chapter_scope_context_and_normalization`）。
- 正常路径：注入 Provider 被调用，字面量不运行，记录 Provider 名称（`search_uses_an_injected_provider`）。
- 边界：Provider 普通错误返回 `search-provider-invalid`，不重试（`search_provider_errors_are_not_retryable_by_default`）。
- 边界：Provider 暂时性错误返回 `search-provider-unavailable`，可重试（`search_provider_transient_errors_are_retryable`）。
- 边界：`providerFor` 返回自定义 Provider 自带 fallback 时保留名称、模式与原 fallback，内置降级仍标 literal（`search_provider_for_custom_fallback_keeps_source`）。
- 边界：Provider 返回缺少元数据的结果被拒绝（`search_provider_invalid_results_are_rejected`）。
- 边界：Provider 返回非法 match 或 unreadableBooks 元素被拒绝（`search_provider_rejects_malformed_matches`、`search_provider_rejects_malformed_unreadable_books`）。
- 边界：Provider 返回不一致的 jumpUrl/quote/unreadable 或超限命中/扫描数被拒绝（`search_provider_rejects_invalid_metadata`）。
- 边界：Provider 返回范围外书/章节或标题不一致被拒绝（`search_provider_rejects_out_of_scope_results`）。
