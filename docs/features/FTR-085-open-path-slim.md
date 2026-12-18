# 打开路径瘦身与后台轮询收敛

- **ID：** FTR-085
- **名称：** 打开路径瘦身与后台轮询收敛
- **状态：** active
- **代码：** `src/client/modules/companion/background-gate.ts`（`useBackgroundGate`、`documentVisible`、`HIDDEN_POLL_INTERVAL_MS`）；`src/client/modules/companion/idle-poll.ts`（`useIdlePoll`、`pollDelay`）；`src/client/modules/companion/use-companion-sessions.ts`（`useCompanionSessions`）；`src/client/modules/companion/use-memory.ts`（`useMemory`）；`src/client/modules/companion/use-role.ts`（`useRole`）；`src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/reader/use-reader-sync.ts`（`useReaderSync`、`refreshFromHost`）；`src/client/modules/reader/use-reader-notes.ts`（`useReaderNotes`）；`src/client/modules/reader/use-reader-agent.ts`（`useReaderAgent`）；`src/client/modules/reader/use-action-receipts.ts`（`useActionReceipts`）
- **测试：** `tests/open-path-slim.test.ts`

## 行为

打开书时首屏（正文与图片）只依赖 `open` 与 `pageView`。会话列表、阅读上下文写入、记忆与角色状态、草稿与长笔记轮询、动作与回执轮询都等放行开关：同一本书渲染过两帧（后台标签页由 300ms 定时器兜底）且文档可见后才开始，换书重新等一次。主面板重新激活只读 `state` 取最新阅读进度，不调用 `open` 触发开书重建；侧栏同书同步复用已加载详情，缓存命中时只调用轻量 `readingProgress` 进度端点，不调用完整 `state`，失败回退已有进度（见 [FTR-035](FTR-035-workspace-sidebar-reader.md)）。

面板不可见（`document.visibilityState === 'hidden'`）时全部轮询停止，恢复可见立刻补一次。面板可见时动作轮询保持 1 秒（`reader_goto` 承诺 1 秒内响应），不可见时退到 60 秒兜底；回执基础 2 秒、记忆与角色基础 5 秒，连续无变化每轮翻倍，回执上限 10 秒、记忆与角色上限 20 秒，一旦有变化立刻回到基础间隔。撤销与手动刷新不受轮询开关影响。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `useBackgroundGate` | `src/client/modules/companion/background-gate.ts:useBackgroundGate` | 首屏渲染完成且面板可见的放行开关 |
| `useIdlePoll` / `pollDelay` | `src/client/modules/companion/idle-poll.ts:useIdlePoll`；`src/client/modules/companion/idle-poll.ts:pollDelay` | 关闭即停、开启即补、无变化放慢的轮询调度 |
| `useCompanionSessions` | `src/client/modules/companion/use-companion-sessions.ts:useCompanionSessions` | 会话列表改为放行后才取 |
| `useActionReceipts` | `src/client/modules/reader/use-action-receipts.ts:useActionReceipts` | 回执轮询的开关与空闲放慢 |

## 约束与失败行为

既有 RPC 形状、返回结构与工具 schema 不变；侧栏进度增量读取使用向后兼容的新端点 `readingProgress`，只返回公开进度字段。会话选择器打开、撤销与手动刷新仍立刻发请求。放行前会话标题用 `《书名》· 伴读` 占位（见 FTR-052），因此不会出现「永远为空」。切书或收起面板时清空会话列表并让在途请求失效，刷新失败也清空；放行前仍不请求。轮询失败按有变化处理，保持基础间隔重试。草稿轮询关闭时清空草稿卡，恢复可见后重新拉取。

## 验收与测试

- 正常路径：空闲轮询间隔每轮翻倍直到上限（`poll_delay_doubles_until_the_idle_cap`）。
- 正常路径：放行开关在首屏两帧后打开，隐藏时关闭、恢复可见时打开（`background_gate_opens_after_first_paint_and_follows_visibility`）。
- 边界：没有帧回调时由兜底定时器放行（`background_gate_falls_back_to_a_timer_without_frames`）。
- 边界：没有 `document` 时按可见处理（`document_visible_follows_the_visibility_state`）。
- 正常路径：关闭时不发请求，开启时立刻补一次，无变化放慢、有变化回到基础间隔（`idle_poll_catches_up_on_activation_and_slows_when_nothing_changes`）。
- 正常路径：放行前不请求会话列表，放行后补齐（`companion_sessions_load_only_after_the_gate_opens`）。
- 正常路径：记忆与角色轮询同样关闭即停、开启即补并放慢到上限（`memory_and_role_polls_follow_the_gate_and_idle_cap`）。
- 正常路径：回执轮询关闭即停、恢复补一次，撤销仍可用（`action_receipts_stop_when_inactive_and_catch_up_on_resume`）。
- 正常路径：面板重新激活只读 `state` 进度，不重复调用 `open`（`reader_activation_reads_progress_without_reopening_book`）。
