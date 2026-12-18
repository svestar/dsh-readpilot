# 错误契约与本地化

- **ID：** FTR-058
- **名称：** 错误契约与本地化
- **状态：** active
- **代码：** `src/host/lib/errors.ts`（`PluginError`、`ReaderError`、`errorRetryable`）；`src/host/http.ts`（`failure`）；`src/host/modules/reading/media.ts`（`jsonFailure`）；`src/shared/contract.ts`（`RpcError`）；`src/client/lib/helpers.ts`（`messageOf`）；`src/client/lib/rpc.ts`（`createRpc`、`codedError`）；`src/client/locale/errors.ts`（`zhErrors`、`enErrors`）；`src/client/locale/zh.ts`、`src/client/locale/en.ts`（合并错误字典）
- **测试：** `tests/client-rpc.test.ts`；`tests/lib.test.ts`；`tests/rpc-route.test.ts`

## 行为

Host 错误通过 RPC `error.code` 暴露稳定错误码，客户端不按 message 匹配；`messageOf(error, t)` 优先翻译 `error.<code>`，缺失回退原始 message。RPC 失败信封带布尔 `retryable`（缺省 `false`）；`workspace-unavailable`、`workspace-bind-failed`、`translation-failed` 及客户端连接/无效响应为 `true`，其余 `false`。客户端错误也带 code，共用 `messageOf`；映射按**当前 UI 语言**，未知 code 保留原文。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `messageOf` | `src/client/lib/helpers.ts:messageOf` | 按 code 选文案 |
| `createRpc` | `src/client/lib/rpc.ts:createRpc` | 保留 code/retryable |
| `PluginError` / `ReaderError` | `src/host/lib/errors.ts:PluginError`；`src/host/lib/errors.ts:ReaderError` | 携带 code/retryable |
| `errorRetryable` | `src/host/lib/errors.ts:errorRetryable` | 读 retryable |
| `RpcError` | `src/shared/contract.ts:RpcError` | 失败信封 |
| `zhErrors` / `enErrors` | `src/client/locale/errors.ts:zhErrors`；`enErrors` | 错误文案 |

## 约束与失败行为

错误码是跨端契约，新增错误用 `ReaderError`/`PluginError`，不依赖 message。`NoteFileError` 继承 `PluginError`；笔记、PDF 与阅读格式校验（`invalid-pdf`、`invalid-epub`、`invalid-text`、`book-too-large`）抛 `ReaderError` 并保留 code/message。HTTP 业务错误 400 保留字段；内部异常 500 回退 `plugin-error`（媒体 `media-error`），只给通用 message、不泄露路径；`ENOENT` 等 Node code 不当业务错误。客户端不改 envelope，`retryable` 恒布尔。本地化只按 `code`；`messageOf` 无 `t` 保持旧行为，资源打开失败保留原 message。已映射 code 用简短文案，不含 ID/状态码；中英 key 一致并覆盖 Host 码。原子写失败清理临时文件。

## 验收与测试

- RPC 保留 code/retryable 可翻译（`client_rpc_unwraps_the_envelope_and_keeps_error_codes`）。
- 业务错误 400 保留字段，可重试 `retryable=true`（`rpc_route_preserves_business_error_code_and_retryable`；`rpc_route_reports_retryable_errors`）。
- `NoteFileError` 与笔记/PDF 校验保留业务 code（`lib_note_file_error_is_a_plugin_error`；`rpc_route_preserves_note_business_error_codes`；`rpc_route_and_media_preserve_pdf_validation_error_code`）。
- 阅读格式校验经 HTTP 映射 400 保留 code/message（`rpc_route_preserves_reading_format_validation_errors`）。
- 内部异常 500 通用不泄露（`rpc_route_reports_internal_failures_without_leaking_details`）。
- 媒体内部 500 不泄露、业务 400，封面 404/400/500（`media_route_internal_errors_do_not_leak_details`；`media_route_cover_maps_missing_and_internal_errors_through_http`）。
- 缺省 `retryable=false`（`lib_error_retryable_defaults_and_overrides`）；未知 code 回退 message（`client_error_message_uses_the_current_ui_language`）。
- 字典 key 一致并覆盖 Host/领域码（`client_error_dictionaries_cover_the_same_codes`；`client_error_dictionaries_cover_host_codes`；`lib_domain_error_codes_have_localized_entries`）。
- JSON 原子写失败清理临时文件（`lib_fs_json_cleans_up_temp_file_after_failed_rename`）。
