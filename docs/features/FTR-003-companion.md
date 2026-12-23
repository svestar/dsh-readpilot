# 伴读与检索

- **ID：** FTR-003
- **名称：** 伴读与检索
- **状态：** active
- **代码：** `src/host/api.ts`；`src/host/modules/search/service.ts`；`src/host/modules/companion/session-presence.ts`；`src/client/modules/companion/session-recovery.ts`
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/session-retain.test.ts`；`tests/session-binding-races.test.ts`；`tests/session-binding-switch.test.ts`

## 行为

每书在 sessions.json 存会话 id，首次提问建会话记映射后复用。发送前 `sessionAlive` 查归档/删除，失效清映射新建；删除只认权威来源（缺内存/持久化记录按存活），归档不报错。新建后调 `companionPolicy`：优先 `permissionPresets` 写 `read-only`，否则 `sandbox/mode: read-only`。`search` 字面量返回书名/章节/片段与 `bookId:chapterId:offset`；`targets` 含批注/长笔记/元数据，`offset` 分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionSession` | `src/host/api.ts:setCompanionSession` | 绑定或解绑会话映射 |
| `sessionAlive` | `src/host/api.ts:sessionAlive` | 检查会话是否归档或删除 |
| `createSessionPresence` | `src/host/modules/companion/session-presence.ts:createSessionPresence` | 用宿主会话列表确认存在 |
| `setCompanionPolicy` | `src/host/api.ts:setCompanionPolicy` | 切只读沙箱，已只读跳过 |
| `search` | `src/host/modules/search/service.ts:createSearch` | 返回带定位符结果 |

## 约束与失败行为

无工作区/创建失败报错保留输入。解绑/改绑清无归属上下文与只读缓存；同通道写入，迟到不复活，改绑按归属丢弃。过期确认/新建/选择丢弃（不释放/解绑/报错）；选择/解绑/新建 provisional 带 `expectedSessionId`（null/省略无条件），不符不写返回 `conflict`/`currentSessionId`；过期新建成功才撤回（拒不解绑；同书改回或解绑；跨书撤旧书），按实际对账；新建冲突且绑定有效时按实际映射重试，成功前不改绑定，失败清预期，重试被拒按权威映射对账，释放不重置代次；返回 reference/token。只读策略限该会话；笔记 Host 写盘；会话不在 store 或缺 `append` 返回 `mode: null`。检索 2～50 字；全库 ≤20 本/128MB/3 秒，耗尽 `truncated`；定位符章节偏移，面板见 FTR-005

## 验收与测试

- 映射重载仍可读，清除后消失（`session_mapping_persists`）。
- 首次追加 `sandbox/mode`，再次不追加，非 live 返回空（`companion_policy_sets_read_only_once`）。
- 检索“再见”命中第二章，定位符含章节 id（`search_returns_locator`）。
- 归档后 `sessionAlive` 为 false，刷新过滤映射（`archived_session_is_reported_and_filtered_from_state`）。
- 确认无判 `alive=false`，内存/持久化存活（`session_alive_confirms_deleted_sessions_from_the_host`）；缺失或抛错保持（`session_alive_keeps_the_binding_when_the_host_cannot_confirm`）。
- token/选择/冲突（`stale_dead_session_confirmation_keeps_the_new_binding`、`conditional_unbind_keeps_the_new_mapping`、`stale_selection_does_not_commit_host_mapping_after_send_creates`、`conflicting_selection_is_not_bound_locally`、`late_creation_does_not_override_the_selected_session`）；过期新建（`stale_creation_does_not_unbind_the_committed_mapping`）。
- 跨书过期新建（`stale_creation_after_book_switch_keeps_the_new_book_session`）；冲突重试（`new_conversation_reconciles_stale_blank_mapping_without_leaking_sessions`、`reconcile_survives_snapshot_release_effect_during_retry`、`conflict_retry_does_not_trigger_bind_effect_for_non_empty_mapping`、`conflict_retry_rejection_reconciles_host`、`retry_lost_response_maps_new`、`retry_rejection_maps_rebind`）。
- 解绑/改绑清旧会话上下文且 `sessionBook` 为 null，移走指向新书（`unbinding_a_book_releases_the_session_context`、`rebinding_a_book_releases_the_previous_session_context`）。
- 解绑与写入同通道，迟到写入跳过，重绑恢复（`released_session_drops_late_context_writes`）。
