# 检索范围与归一化

- **ID：** FTR-066
- **名称：** 检索范围与归一化
- **状态：** active
- **代码：** `src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/search/provider.ts`（`SearchProvider`、`SearchProviderError`、`createLiteralSearchProvider`、`validateSearchProviderResult`）；`src/host/modules/search/normalize.ts`（`normalizeSearchText`）；`src/host/modules/search/tools.ts`（`reader_search`）；`src/shared/contracts/search.ts`（`SearchScope`、`SearchResult`）
- **测试：** `tests/search-scope.test.ts`；`tests/search-provider.test.ts`

## 行为

`reader_search` 支持 `chapter`、`scope`、`contextChars` 与 `normalized`。`chapter` 按章节 id 或精确标题限定；`scope` 取 `book` 或 `library`，省略时按是否提供 `book` 推断；`contextChars` 控制片段前后上下文，默认 180、上限 2000；`normalized=true` 时忽略空白与标点后匹配，`offset`/`locator`/`source.quote` 仍使用原文章节坐标。

默认字面量 Provider；可注入 `SearchProvider`，未注入时回退 `createLiteralSearchProvider`。结果返回 `scope`、`normalized`、`provider`、可选 `chapterId`，命中统一带 `source`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createSearch` | `src/host/modules/search/service.ts:createSearch` | 范围校验与 Provider 调用 |
| `SearchProvider` / `validateSearchProviderResult` | `src/host/modules/search/provider.ts:SearchProvider`；`src/host/modules/search/provider.ts:validateSearchProviderResult` | 可插拔检索、错误语义与结果校验 |
| `normalizeSearchText` | `src/host/modules/search/normalize.ts:normalizeSearchText` | 归一化并映射回原文偏移 |

## 约束与失败行为

`chapter` 必须同时提供 `book`，否则返回 `invalid-search-scope`；显式 `scope: 'library'` 与 `book` 同时提供、或 `scope: 'book'` 缺少 `book` 时同样报错。章节不存在返回 `chapter-not-found` 与候选。`normalized` 只用去空白/标点后的文本匹配，不改变原文；归一化后不足 2 字符返回 `invalid-query`。非 text 目标见 FTR-068。全库仍最多扫描 20 本书，预算与失败书清单见 FTR-008。Provider 只接收已限定范围和预算；必须通过 `limited`/`scanned`/`unreadable` 报告不完整结果。Provider 抛错时按 `retryable` 标记返回 `search-provider-unavailable`（可重试）或 `search-provider-invalid`（不可重试），不回退字面量；只有未配置 Provider 时才使用字面量实现。Provider 结果会校验外层 envelope 及每个 `matches`/`unreadableBooks` 元素：字段类型、非负 offset、`source.location` 与命中一致、`matches` 不超过 `maxResults`、`scanned` 不超过请求书数；结果书/章必须属于请求范围，`unreadableBooks` 同理；source 标题与 match 一致，`jumpUrl` 若存在须一致，`quote` 去空白后不得为空；`unreadable` 必须等于 `unreadableBooks.length > 0`。否则返回 `search-provider-invalid`。

## 验收与测试

- 正常路径：章节限定、scope 校验、contextChars 与归一化命中，且 offset/quote 保持原文坐标（`search_supports_chapter_scope_context_and_normalization`）。
- 正常路径：注入的 Provider 被调用，字面量实现不运行，结果记录 Provider 名称（`search_uses_an_injected_provider`）。
- 边界：Provider 普通错误返回 `search-provider-invalid`，不重试（`search_provider_errors_are_not_retryable_by_default`）。
- 边界：Provider 标记为暂时性错误返回 `search-provider-unavailable`，可重试（`search_provider_transient_errors_are_retryable`）。
- 边界：Provider 返回缺少元数据的结果被拒绝（`search_provider_invalid_results_are_rejected`）。
- 边界：Provider 返回非法 match 或 unreadableBooks 元素被拒绝（`search_provider_rejects_malformed_matches`、`search_provider_rejects_malformed_unreadable_books`）。
- 边界：Provider 返回不一致的 jumpUrl/quote/unreadable 或超限命中/扫描数被拒绝（`search_provider_rejects_invalid_metadata`）。
- 边界：Provider 返回范围外书/章节或标题不一致被拒绝（`search_provider_rejects_out_of_scope_results`）。
