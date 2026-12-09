# RPC 耗时日志

- **ID：** FTR-083
- **名称：** RPC 耗时日志
- **状态：** active
- **代码：** `src/client/lib/rpc.ts`（`createRpc`、`readRpcTimings`、`RPC_TIMING_KEY`）
- **测试：** `tests/rpc-timing.test.ts`

## 行为

浏览器侧每次 RPC 调用都能记录方法名与往返耗时，用来归因「打开大 PDF 时是哪两个方法慢」。开关默认关闭：只有 `localStorage` 的 `dsh-readpilot.rpc-log` 为 `1` 时，创建调用器才装上计时包装；关闭时返回的仍是原来的调用器，不计时也不打日志。

开启后每次调用往 console 打一行 `[dsh-readpilot] rpc <方法名> <毫秒>ms ok|failed`，成功与失败都记录，方法名是调用方传入的名字（例如 `notes.list`）。最近 50 条记录留在内存里，`readRpcTimings()` 读出（最新在末尾），同一读取函数挂在 `window.dshReadpilotRpcTimings` 上，浏览器控制台可以直接看。浏览器网络面板里 RPC 只有 `POST /api/dsh-readpilot`，看不到方法名，归因只能靠这份日志。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createRpc` | `src/client/lib/rpc.ts:createRpc` | 创建调用器；开关打开时才包一层计时 |
| `readRpcTimings` | `src/client/lib/rpc.ts:readRpcTimings` | 读出最近记录 |
| `RPC_TIMING_KEY` | `src/client/lib/rpc.ts:RPC_TIMING_KEY` | localStorage 开关键 |

## 约束与失败行为

计时只包在调用器外面，不改 RPC 信封、HTTP 状态、错误码或宿主行为；关闭时每次调用没有计时、分支与日志开销。开关在创建调用器时读一次，之后改 `localStorage` 要刷新页面才生效。`localStorage` 不可用（没有 `window`、隐私模式抛错）时按关闭处理，不抛错。记录只保留最近 50 条，更早的丢弃；失败调用同样记录，`ok` 为 `false`。

## 验收与测试

- 正常路径：开关打开时记录方法名、耗时与成功标记并打到 console（`rpc_timing_records_method_and_duration_when_enabled`）。
- 边界：没有开关时不记录、不打日志（`rpc_timing_is_off_without_the_switch`）。
- 边界：失败的调用同样记录（`rpc_timing_records_failed_calls`）。
- 边界：只保留最近 50 条（`rpc_timing_keeps_only_the_latest_records`）。
