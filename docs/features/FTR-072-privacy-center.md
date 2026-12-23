# AI Provider 隐私中心

- **ID：** FTR-072
- **名称：** AI Provider 隐私中心
- **状态：** active
- **代码：** `src/shared/contracts/privacy.ts`（`PRIVACY_ENDPOINTS`、`PrivacyState`）；`src/host/modules/privacy/service.ts`（`createPrivacyService`）；`src/client/modules/privacy/PrivacyPanel.ts`（`PrivacyPanel`）；`src/client/modules/privacy/PrivacyConfigForm.ts`（`PrivacyConfigForm`）；`src/client/modules/privacy/IndexBuildView.ts`（`IndexBuildView`）；`src/client/modules/privacy/use-privacy.ts`（`usePrivacy`）
- **测试：** `tests/privacy.test.ts`；`tests/privacy-panel.test.ts`；`tests/contract.test.ts`；`tests/config.test.ts`

## 行为

设置抽屉的“数据与隐私”分区把翻译、语义检索与 OCR 各放一张卡片：标题行右侧是状态标签（已同意/未同意、已启用/未启用），说明里给 Provider、数据范围与本机/远程；重点操作紧跟说明，Provider 配置与书库索引收进可折叠区块，缓存与清理放在卡片底部，宿主标记不可用的能力不出卡片。翻译已同意时可“取消同意”，撤销后立即关闭双语并清空同意记录，下次翻译重新征求同意。

“语义检索（实验）”默认关闭，关闭时搜索只走字面；启用后仍需在搜索面板勾选“语义补充（实验）”才会使用混合检索，纯语义只供显式实验。配置表单可填写 endpoint、模型与 Key 环境变量并保存，立即生效；修改任一项会停用检索并撤销同意。`privacyState` 的 `endpoint` 只给 origin，`endpointUrl` 给去掉凭据、查询与 hash 的完整地址供回填。启用语义检索需要先同意；停用保留同意与索引，撤销同意只清空同意记录。

“书库索引（实验）”顺序处理全部受支持的书，显示已处理/新建/跳过/失败数量并支持停止；已有且内容版本一致的索引跳过。清理入口可分别清除译文缓存与语义索引并返回数量；索引统计只计入当前书库仍存在的书，构建中快照保持 `running`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createPrivacyService` | `src/host/modules/privacy/service.ts:createPrivacyService` | 能力、同意、配置、建索引与清理 |
| `PRIVACY_ENDPOINTS` | `src/shared/contracts/privacy.ts:PRIVACY_ENDPOINTS` | RPC 端点契约 |
| `PrivacyPanel` | `src/client/modules/privacy/PrivacyPanel.ts:PrivacyPanel` | 面板组合 |
| `PrivacyConfigForm` | `src/client/modules/privacy/PrivacyConfigForm.ts:PrivacyConfigForm` | Provider 配置表单 |
| `IndexBuildView` | `src/client/modules/privacy/IndexBuildView.ts:IndexBuildView` | 建索引进度与停止 |
| `usePrivacy` | `src/client/modules/privacy/use-privacy.ts:usePrivacy` | RPC、轮询与状态刷新 |

## 约束与失败行为

- 未配置（缺少 endpoint 或 model）时同意/启用返回 `semantic-search-unconfigured`；未同意启用返回 `privacy-consent-required`；非语义能力请求同意返回 `privacy-consent-unsupported`。
- 语义检索是实验能力：仅搜索请求显式带 `mode=hybrid/semantic` 才使用。
- 保存配置时非空 endpoint 必须是 http(s) URL，否则返回 `semantic-search-invalid-endpoint`；未启用或未同意时建索引返回 `semantic-disabled`。
- 清理目标只接受 `translation`、`semantic`、`all`，其他值返回 `privacy-invalid-target`；清理或改配置先停止运行中的索引任务。
- 翻译同意在阅读栏完成，隐私分区仅取消同意；备份不含译文缓存和语义索引。

## 验收与测试

- 正常路径：能力、Provider、索引与译文缓存统计正确（`privacy_state_lists_capabilities_and_caches`）；清理译文与索引返回数量并归零（`privacy_clear_removes_translation_and_semantic_caches`）。
- 边界：未配置时能力不可用（`privacy_state_reports_unconfigured_semantic_search`）；缺少模型名同样视为未配置（`privacy_state_reports_missing_model_as_unconfigured`）；非法清理目标被拒绝（`privacy_clear_rejects_unknown_target`）；遗留索引不进入统计（`privacy_stats_ignore_indexes_for_removed_books`）。
- 客户端：未同意时只显示确认说明（`privacy_panel_asks_for_consent_before_enabling_semantic_search`）；能力与清理入口渲染（`privacy_panel_lists_capabilities_and_clear_actions`）；状态标签（`privacy_panel_shows_capability_status`）；可撤销同意（`privacy_panel_revokes_consent`）；翻译同意可取消（`privacy_panel_revokes_translation_consent`）；保存配置（`privacy_panel_saves_provider_config`）；启动建索引（`privacy_panel_starts_library_index_build`）。
