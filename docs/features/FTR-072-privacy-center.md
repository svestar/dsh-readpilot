# AI Provider 隐私中心

- **ID：** FTR-072
- **名称：** AI Provider 隐私中心
- **状态：** active
- **代码：** `src/shared/contracts/privacy.ts`（`PRIVACY_ENDPOINTS`、`PrivacyState`）；`src/host/modules/privacy/service.ts`（`createPrivacyService`）；`src/host/modules/privacy/handlers.ts`（`createPrivacyHandlers`）；`src/host/modules/privacy/index.ts`（`createPrivacyModule`）；`src/host/modules/search/settings.ts`（`createSemanticSearchSettings`）；`src/client/modules/privacy/PrivacyPanel.ts`（`PrivacyPanel`）；`src/client/modules/privacy/use-privacy.ts`（`usePrivacy`）；`src/client/modules/library/panels.ts`（`Setup`）；`src/client/modules/reader/use-reader-panel.ts`（`useReaderPanel`）
- **测试：** `tests/privacy.test.ts`；`tests/privacy-panel.test.ts`；`tests/contract.test.ts`；`tests/config.test.ts`

## 行为

书库“设置”中的“外部服务与隐私”把会离开本机的 AI 能力集中列出：翻译、语义检索与扫描 OCR。每项显示 Provider、数据范围、本机/远程与当前状态；翻译显示译文缓存条目数，语义检索显示索引书数与占用。OCR 未提供时明确显示“未提供”。

启用语义检索需要先同意：第一次点击“启用语义检索”只展开说明，确认“同意并启用”后写入宿主同意时间并开启；停用会关闭检索但保留同意与索引，撤销同意会关闭检索并清空同意记录，索引保留到手动清除。未配置 Provider 时不能同意或启用，面板提示需要配置的键名。

清理入口：译文缓存、语义索引可分别清除；返回清除数量。`privacyState` 只返回 endpoint 的 origin（不含路径、凭据或 Key），语义检索的同意时间持久化在 `semantic-search.json`；索引统计只计入当前书库仍存在的书，删书或删副本后遗留的索引不会显示。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createPrivacyService` | `src/host/modules/privacy/service.ts:createPrivacyService` | 汇总能力、记录同意、启停与清理 |
| `createPrivacyHandlers` | `src/host/modules/privacy/handlers.ts:createPrivacyHandlers` | RPC 端点绑定 |
| `PrivacyPanel` | `src/client/modules/privacy/PrivacyPanel.ts:PrivacyPanel` | 能力列表、同意流程与清理 |
| `usePrivacy` | `src/client/modules/privacy/use-privacy.ts:usePrivacy` | RPC 状态与操作 |
| `Setup` | `src/client/modules/library/panels.ts:Setup` | 设置页容器 |
| `PRIVACY_ENDPOINTS` | `src/shared/contracts/privacy.ts:PRIVACY_ENDPOINTS` | 端点契约 |

## 约束与失败行为

- 未配置 Provider 时 `privacyConsent` 返回 `semantic-search-unconfigured`；未同意时 `privacySetSemantic` 返回 `privacy-consent-required`；非语义能力请求同意返回 `privacy-consent-unsupported`。
- 清理目标只接受 `translation`、`semantic`、`all`，其他值返回 `privacy-invalid-target`。
- 翻译的首次确认仍在阅读栏完成；隐私中心只展示 Provider、范围与缓存，不改变翻译开关。
- 备份不包含译文缓存和语义索引；清理索引不会删除书库、批注或长笔记。

## 验收与测试

- 正常路径：能力清单、Provider、索引与译文缓存统计正确（`privacy_state_lists_capabilities_and_caches`）。
- 正常路径：清理译文与索引返回数量并归零（`privacy_clear_removes_translation_and_semantic_caches`）。
- 边界：未配置 Provider 时能力不可用且状态为空（`privacy_state_reports_unconfigured_semantic_search`）。
- 边界：非法清理目标被拒绝（`privacy_clear_rejects_unknown_target`）。
- 边界：已移除书籍的遗留索引不进入统计，但清理时一并删除（`privacy_stats_ignore_indexes_for_removed_books`）。
- 客户端：未同意时点击启用只显示确认说明，同意后才调用启用（`privacy_panel_asks_for_consent_before_enabling_semantic_search`）；面板渲染能力与清理入口（`privacy_panel_lists_capabilities_and_clear_actions`）；已同意时可撤销同意（`privacy_panel_revokes_consent`）。
