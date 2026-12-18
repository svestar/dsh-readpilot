# 错误契约与本地化

- **ID：** FTR-058
- **名称：** 错误契约与本地化
- **状态：** active
- **代码：** `src/host/lib/errors.ts`（`PluginError`、`ReaderError`、`errorRetryable`）；`src/host/http.ts`（`failure`）；`src/host/modules/reading/media.ts`（`jsonFailure`）；`src/shared/contract.ts`（`RpcError`）；`src/client/lib/helpers.ts`（`messageOf`）；`src/client/lib/rpc.ts`（`createRpc`、`codedError`）；`src/client/locale/errors.ts`（`zhErrors`、`enErrors`）；`src/client/locale/zh.ts`、`src/client/locale/en.ts`（合并错误字典）
- **测试：** `tests/client-rpc.test.ts`；`tests/lib.test.ts`；`tests/rpc-route.test.ts`

## 行为

Host 错误通过 RPC 的 `error.code` 暴露稳定错误码，客户端不按中文 message 匹配。`messageOf(error, t)` 优先用当前 UI 翻译 `error.<code>`，命中返回当前文案，否则回退原始 message。错误码覆盖全域。

RPC 失败信封带布尔 `retryable`，未声明默认 `false`。可重试宿主错误（如 `workspace-unavailable`、`workspace-bind-failed`、`translation-failed`）标记 `true`；客户端连接失败与无效响应也标记 `true`，其余 `false`。客户端把该字段附到抛出的 Error 供重试前读。

客户端错误也带 code：`client-offline`（离线）、`client-connect-failed`（连接失败）、`client-invalid-response`（无效响应）、`client-request-failed`（请求失败）、`client-invalid-state`（状态为空）、`export-empty`（空导出）；共用 `messageOf`。

映射使用**当前 UI 语言**而非工作区语言：英文 UI 打开中文工作区时错误为英文，Agent 上下文仍按工作区语言。未知 code 保留 Host message。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `messageOf` | `src/client/lib/helpers.ts:messageOf` | 按 code 选 UI 文案，缺失回退 |
| `createRpc` | `src/client/lib/rpc.ts:createRpc` | 保留 code/retryable；补客户端码 |
| `PluginError` / `ReaderError` | `src/host/lib/errors.ts:PluginError`；`src/host/lib/errors.ts:ReaderError` | 携带 code/retryable |
| `errorRetryable` | `src/host/lib/errors.ts:errorRetryable` | 读取 retryable，缺省 false |
| `RpcError` | `src/shared/contract.ts:RpcError` | RPC 失败信封 |
| `zhErrors` / `enErrors` | `src/client/locale/errors.ts:zhErrors`；`enErrors` | 错误码中英文文案 |
| `zh` / `en` | `src/client/locale/zh.ts:zh`；`en` | 合并错误字典 |

## 约束与失败行为

错误码是跨端契约，新增 Host 错误须用 `ReaderError`/`PluginError` 或带 `code` 的既有错误，不可依赖 message。HTTP 层对业务错误返回 400 并保留 code/retryable/message；内部异常返回 500，code 回退 `plugin-error`（媒体回退 `media-error`），只给通用 message，不泄露路径。客户端映射不改 RPC envelope 或 Host 兼容性。`retryable` 为新增字段，旧客户端忽略；Host 总返回布尔值，缺省 `false`，媒体 JSON 错误同字段。本地化只按 `code` 选文案。`messageOf` 无 `t` 时保持旧行为，供会话恢复等按文本判断；资源打开失败仍返回原始 message。

已映射 code 用简短文案，不显示 ID、上限或 HTTP 状态，避免 Host 中文参数进入英文 UI；细节可读原始 message。中英字典 key 一致并覆盖全部 Host 错误码。

## 验收与测试

- 正常：RPC 失败保留 code/retryable 并可翻译（`client_rpc_unwraps_the_envelope_and_keeps_error_codes`）。
- 正常：业务错误 400 保留字段，可重试 `retryable=true`（`rpc_route_preserves_business_error_code_and_retryable`；`rpc_route_reports_retryable_errors`）。
- 边界：内部异常 500、通用 message 与 `plugin-error`，不泄露（`rpc_route_reports_internal_failures_without_leaking_details`）。
- 媒体：内部异常 500 不泄露路径，业务错误 400（`media_route_internal_errors_do_not_leak_details`）。
- 边界：缺省 `retryable` 按 `false`（`lib_error_retryable_defaults_and_overrides`）。
- 边界：未知/无 code 回退 message（`client_error_message_uses_the_current_ui_language`）。
- 一致性：中英字典 key 一致、`error.` 开头并覆盖 Host 错误码（`client_error_dictionaries_cover_the_same_codes`；`client_error_dictionaries_cover_host_codes`）。
