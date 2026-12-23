# 伴读与检索

- **ID：** FTR-003
- **名称：** 伴读与检索
- **状态：** active
- **代码：** `src/host/api.ts`；`src/host/modules/search/service.ts`；`src/host/modules/companion/session-presence.ts`；`src/client/modules/companion/session-recovery.ts`
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/session-retain.test.ts`；`tests/session-binding-races.test.ts`

## 行为

每本书在 `$DSH_HOME/dsh-readpilot/sessions.json` 存会话 id；首次提问在工作区建会话记映射后复用。发送前 `sessionAlive` 查归档或删除，清映射新建后发送。删除只认权威来源（内存与持久化都无，缺失按存活）；归档不报错（门禁拒绝）。新建绑定后调 `companionPolicy`：优先 `permissionPresets` 写 `read-only` 预设（同步 sandbox/approval），否则回退 `sandbox/mode: read-only`。`search` 字面量返回书名、章节、片段与 `bookId:chapterId:offset`；`targets` 含批注、长笔记与元数据，`offset` 分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionSession` | `src/host/api.ts:setCompanionSession` | 绑定或解绑会话映射 |
| `sessionAlive` | `src/host/api.ts:sessionAlive` | 检查会话是否归档或删除 |
| `createSessionPresence` | `src/host/modules/companion/session-presence.ts:createSessionPresence` | 用宿主会话列表确认存在 |
| `setCompanionPolicy` | `src/host/api.ts:setCompanionPolicy` | 切只读沙箱，已只读跳过 |
| `search` | `src/host/modules/search/service.ts:createSearch` | 返回带定位符结果 |

## 约束与失败行为

无书库工作区不能建会话；创建失败保留输入重试。解绑/改绑清无归属上下文与只读缓存；写入同通道，迟到不复活，改绑按归属丢弃。确认/新建/选择带 token，过期丢弃（不释放/解绑/报错）；选择、解绑与新建 provisional 带 `expectedSessionId`（会话/null/省略无条件），宿主不符不写并返回 `conflict` 与 `currentSessionId`；客户端按实际对账，过期新建成功才撤回（被拒不解绑，暂占改回当前或解绑）；新建返回 reference/token 供发送沿用。只读策略限该会话；笔记 Host 写盘；会话不在 store 或缺 `append` 返回 `mode: null`。检索词 2～50 字符；全库最多 20 本，受 128MB/3 秒预算，耗尽 `truncated`。定位符为章节偏移；面板见 FTR-005

## 验收与测试

- 写入映射后重载 API 仍可读，清除后消失（`session_mapping_persists`）。
- 首次追加 `sandbox/mode`，再次不追加，非 live 返回空（`companion_policy_sets_read_only_once`）。
- 检索“再见”命中第二章，定位符含章节 id（`search_returns_locator`）。
- 归档后 `sessionAlive` 返回 `alive=false`，刷新过滤映射（`archived_session_is_reported_and_filtered_from_state`）。
- 归档或宿主列表确认无才判 `alive=false`，内存/持久化都算存活（`session_alive_confirms_deleted_sessions_from_the_host`）；缺失或抛错保持（`session_alive_keeps_the_binding_when_the_host_cannot_confirm`）。
- token（`stale_dead_session_confirmation_keeps_the_new_binding`、`stale_alive_confirmation_does_not_report_on_the_new_binding`、`stale_reuse_confirmation_keeps_the_newly_selected_session`、`unmounted_instance_confirmation_does_not_touch_the_new_mount`、`stale_unbind_keeps_the_new_selection`）；条件（`conditional_unbind_keeps_the_new_mapping`）；新建（`deleted_session_is_unbound_and_recreated`）；选择（`stale_selection_yields_to_the_session_created_by_send`、`stale_selection_does_not_commit_host_mapping_after_send_creates`）；冲突（`conflicting_selection_is_not_bound_locally`）；过期新建（`stale_creation_does_not_unbind_the_committed_mapping`）；迟到（`late_creation_does_not_override_the_selected_session`）。
- 解绑/改绑后无归属旧会话上下文清空且 `sessionBook` 为 null，移走指向新书（`unbinding_a_book_releases_the_session_context`、`rebinding_a_book_releases_the_previous_session_context`）。
- 解绑与写入同通道，迟到写入跳过，重绑恢复（`released_session_drops_late_context_writes`）。
