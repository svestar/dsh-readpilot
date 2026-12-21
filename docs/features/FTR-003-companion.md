# 伴读与检索

- **ID：** FTR-003
- **名称：** 伴读与检索
- **状态：** active
- **代码：** `src/host/api.ts`（`setCompanionSession`、`sessionAlive`、`search`）；`src/host/modules/search/service.ts`（`createSearch`）；`src/host/modules/companion/session-presence.ts`（`createSessionPresence`）；`src/client/modules/companion/session-recovery.ts`（`sessionGone`、`confirmSessionGone`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/session-retain.test.ts`

## 行为

每本书在 `$DSH_HOME/dsh-readpilot/sessions.json` 中保存一个伴读会话 id；首次提问时在书库工作区创建会话并保存映射，已有映射直接复用。发送前通过 `sessionAlive` 检查会话是否已归档或已删除：两种情况都清除映射、新建会话后再发送。删除只认宿主权威来源：内存与持久化会话列表都找不到才算消失，来源缺失或读取失败按存活处理，避免误清绑定。归档会话的请求不会报错（DSH 的归档门禁直接拒绝该步骤），因此不能依赖发送后的异常来恢复。解绑或改绑会释放不再属于任何书的旧会话上下文。新建伴读会话并绑定后，客户端调用一次 `companionPolicy`：Host 优先用 `permissionPresets` 写入完整 `read-only` 预设（sandbox 与 approval 同步），服务不可用时回退到 `sandbox/mode: read-only`。已有会话、切换会话和重启不修改权限。`search` 在指定书或全库中做字面量检索，返回书名、章节名、片段和 `bookId:chapterId:offset` 定位符；`targets` 可扩展批注、长笔记与元数据，`offset` 用于分页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionSession` | `src/host/api.ts:setCompanionSession` | 持久化或清除书籍与会话的映射 |
| `sessionAlive` | `src/host/api.ts:sessionAlive` | 检查会话是否已归档或已删除 |
| `createSessionPresence` | `src/host/modules/companion/session-presence.ts:createSessionPresence` | 用宿主会话列表确认会话是否真实存在 |
| `setCompanionPolicy` | `src/host/api.ts:setCompanionPolicy` | 把伴读会话切到只读沙箱，已只读时跳过 |
| `search` | `src/host/modules/search/service.ts:createSearch` | 返回带稳定定位符的检索结果 |

## 约束与失败行为

没有书库工作区时不能创建伴读会话，阅读面板会提示先创建书库。会话创建失败或映射失效时保留用户输入并显示错误，用户可重试。解绑或改绑会删除不再被任何书引用的会话的阅读上下文与只读缓存，旧会话不再收到该书信息；释放与上下文写入走同一串行通道，排队中的迟到写入不会在清理后复活，改绑后旧书按会话代次丢弃，不会覆盖新书。失败确认是异步的：期间已换会话或换书时，旧结果既不释放绑定也不写错误。只读策略只影响该会话的文件效果；笔记工具由 Host 直接写盘。会话不在 store 中或缺少 `append` 时返回 `mode: null`，客户端继续使用对话，不阻断。检索词至少 2 个字符，最多返回 50 条；全库检索最多解析 20 本书，并受 128MB 总字节与 3 秒解析预算限制，预算耗尽时 `truncated` 为 true 且 `booksScanned` 为实际尝试数；指定书检索不受预算限制。定位符中的偏移是章节文本的字符偏移。面板内的消息展示与发送交互由 FTR-005 负责。

## 验收与测试

- 正常路径：写入会话映射后重新加载 API 仍能读到该映射，清除后映射消失（`session_mapping_persists`）。
- 正常路径：首次调用追加 `sandbox/mode`，再次调用不重复追加，非 live 会话返回空模式（`companion_policy_sets_read_only_once`）。
- 正常路径：检索“再见”返回第二章的命中，定位符包含章节 id（`search_returns_locator`）。
- 边界：会话被归档后 `sessionAlive` 返回 `alive=false`，刷新状态时该映射被过滤（`archived_session_is_reported_and_filtered_from_state`）。
- 边界：归档或宿主会话列表确认不存在才判 `alive=false`，内存与持久化会话都算存活（`session_alive_confirms_deleted_sessions_from_the_host`）；来源缺失、列表抛错时保持存活（`session_alive_keeps_the_binding_when_the_host_cannot_confirm`）。
- 边界：旧会话的迟到确认不释放也不解绑新会话、不写错误到新会话（`stale_dead_session_confirmation_keeps_the_new_binding`、`stale_alive_confirmation_does_not_report_on_the_new_binding`）；确认删除后解绑并新建会话（`deleted_session_is_unbound_and_recreated`）。
- 边界：解绑或改绑后，不再属于任何书的旧会话上下文被清空且 `sessionBook` 返回 null，被移走的会话阅读上下文指向新书（`unbinding_a_book_releases_the_session_context`、`rebinding_a_book_releases_the_previous_session_context`）。
- 边界：解绑与写入共用串行通道，清理后才轮到的迟到写入被跳过，重新绑定后恢复写入（`released_session_drops_late_context_writes`）。
