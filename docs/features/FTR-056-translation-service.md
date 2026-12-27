# 翻译服务与缓存

- **ID：** FTR-056
- **名称：** 翻译服务与缓存
- **状态：** active
- **代码：** `src/shared/contracts/translation.ts`；`src/host/modules/translation/service.ts`（`createTranslationService`）；`src/host/modules/translation/providers.ts`；`src/host/modules/translation/store.ts`；`src/host/api.ts`（`translationProviders`、`translate`、`translationCancel`、`translationCacheClear`）；`src/client/lib/translation-preferences.ts`（`DEFAULT_TRANSLATION_PROVIDER`、`readTranslationProvider`、`saveTranslationProvider`、`readTranslationTarget`、`saveTranslationTarget`、`translationConsentStep`）；`src/client/modules/translation/TranslationControl.ts`（`TranslationControl`）；`src/client/modules/translation/TranslationSettings.ts`（`TranslationSettings`）
- **测试：** `tests/translation.test.ts`；`tests/translation-provider-guard.test.ts`

## 行为

翻译走 Host `translator`，不进伴读会话。未挂载时 Google/Bing 匿名 fallback；模型翻译（`llm`）需宿主 `translator` 与当前伴读会话；冷会话未命中缓存时经 Host `sessionController.resolveAgent` 激活。

设置“阅读”选择目标语言与翻译源（默认 Bing）并可清缓存；源名称本地化，首次翻译前需同意 [FTR-053](FTR-053-translation.md)。偏好持久化，旧 DeepSeek 源迁移为 `llm`。

译文按 provider、语言和源哈希缓存到 `$DSH_HOME/dsh-readpilot/translations.json`，上限 3000 条。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createTranslationService` | `src/host/modules/translation/service.ts:createTranslationService` | translator/匿名 fallback、批量与缓存 |
| `translationProviders` / `translate` / `translationCancel` / `translationCacheClear` | `src/host/api.ts:translationProviders`；`translate`；`translationCancel`；`translationCacheClear` | 可用源列表、翻译请求、取消与清缓存 |
| `normalizeTranslationProvider` / `readTranslationProvider` / `saveTranslationProvider` | `src/client/lib/translation-preferences.ts:normalizeTranslationProvider`；`readTranslationProvider`；`saveTranslationProvider` | 旧源迁移与翻译源偏好 |
| `TranslationControl` | `src/client/modules/translation/TranslationControl.ts:TranslationControl` | 阅读栏开关与设置入口 |
| `TranslationSettings` | `src/client/modules/translation/TranslationSettings.ts:TranslationSettings` | 目标语言、翻译源与清缓存 |

## 约束与失败行为

单段≤4000 字符；客户端每批 80 段，Host 100 段/60000 字符，单段失败只标记该段。`translator` 缺失时匿名 fallback 只接 bing/google；未挂载时 `llm`/未知 provider 不静默回退，报 `translation-unavailable`。网络/空译文报错且不缓存。切换语言/源/章节丢过期请求；`translationCancel` 中止活动请求与未开始批次。缓存串行化；清空递增 epoch，旧写入与过期写回丢弃。

## 验收与测试

- 正常：模型源、会话、缓存命中；冷会话先激活，活会话/缓存不重复激活，激活失败不调用模型（`translation_providers_and_cache`、`translation_model_activates_cold_persisted_session`）。
- 边界：批量单段失败只标记该段，其他完成（`translation_batch_isolates_failures`）。
- 正常：清缓存后同文本重新请求（`translation_cache_clears`）。
- 边界：清缓存与并发写入交错不写回（`translation_cache_clear_wins_over_concurrent_set`）。
- 边界：过期 epoch 写回被丢弃（`translation_cache_set_discards_stale_epoch`）。
- 边界：清缓存后进行中翻译不写回，重译再请求（`translation_cache_clear_discards_in_flight_translation`）。
- 正常：未挂载 translator 时匿名 fallback（`translation_falls_back_without_host_translator`）。
- 边界：未知 provider 报 `translation-unavailable` 且不发请求（`translation_rejects_unknown_provider`）。
- 兼容：旧 DeepSeek 源迁移 `llm`，空值回退 Bing（`translation_provider_preference_migrates_legacy_sources`）。
