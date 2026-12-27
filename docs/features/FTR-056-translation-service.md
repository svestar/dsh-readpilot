# 翻译服务与缓存

- **ID：** FTR-056
- **名称：** 翻译服务与缓存
- **状态：** active
- **代码：** `src/shared/contracts/translation.ts`；`src/host/modules/translation/service.ts`（`createTranslationService`）；`src/host/modules/translation/providers.ts`；`src/host/modules/translation/store.ts`；`src/host/api.ts`（`translationProviders`、`translate`、`translationCancel`、`translationCacheClear`）；`src/client/lib/translation-preferences.ts`（`DEFAULT_TRANSLATION_PROVIDER`、`readTranslationProvider`、`saveTranslationProvider`、`readTranslationTarget`、`saveTranslationTarget`、`translationConsentStep`）；`src/client/modules/translation/TranslationControl.ts`（`TranslationControl`）；`src/client/modules/translation/TranslationSettings.ts`（`TranslationSettings`）
- **测试：** `tests/translation.test.ts`；`tests/translation-provider-guard.test.ts`

## 行为

翻译走 Host `translator`，不经过伴读会话。未挂载时 Google/Bing 用匿名 fallback；模型翻译（`llm`）需要宿主 `translator` 与当前伴读会话。

设置“阅读”分区只选择目标语言与翻译源（默认 Bing）并可清缓存；源名称跟随 UI 语言，首次翻译前的同意见 [FTR-053](FTR-053-translation.md)。偏好持久化，旧 DeepSeek 源迁移为 `llm`。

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

单段最多 4000 字符；客户端每次分批 80 段，Host 单次上限 100 段、60000 字符，单段失败只标记该段。`translator` 缺失时匿名 fallback 只接 bing/google（默认 bing）；模型源（`llm`）需要会话，未挂载 translator 时 `llm` 与未知 provider 不静默回退，报 `translation-unavailable`。网络或空译文报错，不写缓存。切换语言/源或章节时丢弃过期请求；`translationCancel` 中止当前活动请求与未开始批次。缓存读写串行化，清空后旧写入不复活；清空递增 epoch，进行中翻译写回前校验 epoch，过期即丢弃。

## 验收与测试

- 正常：列出匿名与付费模型源，模型源携带会话，首次翻译写缓存、再译命中缓存（`translation_providers_and_cache`）。
- 边界：批量中单段失败只返回该段错误，其他段完成（`translation_batch_isolates_failures`）。
- 正常：清除缓存后同文本重新请求翻译（`translation_cache_clears`）。
- 边界：清缓存与并发写入交错不写回旧条目（`translation_cache_clear_wins_over_concurrent_set`）。
- 边界：写回携带过期 epoch 时被丢弃（`translation_cache_set_discards_stale_epoch`）。
- 边界：清缓存后进行中翻译完成不写回，再次翻译重新请求（`translation_cache_clear_discards_in_flight_translation`）。
- 正常：宿主未挂载 translator 时匿名 fallback 仍可翻译（`translation_falls_back_without_host_translator`）。
- 边界：未知 provider 报 `translation-unavailable` 且不发请求（`translation_rejects_unknown_provider`）。
- 兼容：旧 DeepSeek 源迁移为 `llm`，空值回退 Bing（`translation_provider_preference_migrates_legacy_sources`）。
