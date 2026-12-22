# 伴读与检索

- **ID：** FTR-003
- **名称：** 伴读与检索
- **状态：** active
- **代码：** `src/host/api.ts`；`src/host/modules/search/service.ts`；`src/host/modules/companion/session-presence.ts`；`src/client/modules/companion/session-recovery.ts`
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/session-retain.test.ts`；`tests/session-binding-races.test.ts`

## 行为

每本书在 `$DSH_HOME/dsh-readpilot/sessions.json` 保存伴读会话 id；首次提问在书库工作区建会话并记映射，之后复用。发送前用 `sessionAlive` 检查归档或删除：两种情况都清映射并新建后发送。删除只认宿主权威来源：内存与持久化都找不到才算消失，来源缺失按存活。归档请求不报错（门禁拒绝该步骤），不依赖发送后恢复。新建绑定后调用一次 `companionPolicy`：优先用 `permissionPresets` 写 `read-only` 预设（sandbox 与 approval 同步），否则回退 `sandbox/mode: read-only`。已有、切换会话与重启不改权限。`search` 字面量检索，返回书名、章节名、片段与 `bookId:chapterId:offset` 定位符；`targets` 可扩展批注、长笔记与元数据，`offset` 分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionSession` | `src/host/api.ts:setCompanionSession` | 绑定或解绑书籍的会话映射 |
| `sessionAlive` | `src/host/api.ts:sessionAlive` | 检查会话是否已归档或删除 |
| `createSessionPresence` | `src/host/modules/companion/session-presence.ts:createSessionPresence` | 用宿主会话列表确认真实存在 |
| `setCompanionPolicy` | `src/host/api.ts:setCompanionPolicy` | 切到只读沙箱，已只读时跳过 |
| `search` | `src/host/modules/search/service.ts:createSearch` | 返回带定位符的检索结果 |

## 约束与失败行为

没有书库工作区不能创建伴读会话，面板提示先创建；创建失败或映射失效保留输入可重试。解绑或改绑删除不再被引用会话的上下文与只读缓存；释放与写入同通道，迟到写入不会在清理后复活，改绑后旧书按归属丢弃。确认、新建与选择都带发起时 token（实例/会话/书），await 后不匹配即丢弃：换会话、换书或卸载后旧结果不释放、不解绑、不写错误，过期选择不写映射；解绑带 `expectedSessionId`，只在该书仍指向它时清除；新建返回实际 reference 与 token，发送沿用不按当前绑定重算。只读策略只影响该会话的文件效果；笔记由 Host 写盘。会话不在 store 或缺 `append` 时返回 `mode: null`。检索词 ≥2 字符、≤50 条；全库最多解析 20 本书，受 128MB 与 3 秒预算限制，耗尽时 `truncated` 为 true，指定书不受限。定位符偏移是章节文本偏移；面板见 FTR-005。

## 验收与测试

- 正常路径：写入映射后重载 API 仍能读到，清除后消失（`session_mapping_persists`）。
- 正常路径：首次追加 `sandbox/mode`，再次不重复追加，非 live 返回空模式（`companion_policy_sets_read_only_once`）。
- 正常路径：检索“再见”命中第二章，定位符含章节 id（`search_returns_locator`）。
- 边界：会话归档后 `sessionAlive` 返回 `alive=false`，刷新状态时映射被过滤（`archived_session_is_reported_and_filtered_from_state`）。
- 边界：归档或宿主列表确认不存在才判 `alive=false`，内存与持久化都算存活（`session_alive_confirms_deleted_sessions_from_the_host`）；来源缺失或列表抛错时保持存活（`session_alive_keeps_the_binding_when_the_host_cannot_confirm`）。
- 边界：迟到确认按 token 丢弃，不解绑、不释放、不写错误（`stale_dead_session_confirmation_keeps_the_new_binding`、`stale_alive_confirmation_does_not_report_on_the_new_binding`、`stale_reuse_confirmation_keeps_the_newly_selected_session`、`unmounted_instance_confirmation_does_not_touch_the_new_mount`、`stale_unbind_keeps_the_new_selection`）；条件解绑不误删新映射（`conditional_unbind_keeps_the_new_mapping`）；确认删除后解绑并新建（`deleted_session_is_unbound_and_recreated`）；过期选择让位发送新建的会话（`stale_selection_yields_to_the_session_created_by_send`）。
- 边界：解绑或改绑后，不属于任何书的旧会话上下文被清空且 `sessionBook` 返回 null，被移走的会话上下文指向新书（`unbinding_a_book_releases_the_session_context`、`rebinding_a_book_releases_the_previous_session_context`）。
- 边界：解绑与写入共用串行通道，迟到写入被跳过，重新绑定后恢复（`released_session_drops_late_context_writes`）。
