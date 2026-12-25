# 写操作反馈

- **ID：** FTR-073
- **名称：** 写操作反馈
- **状态：** active
- **代码：** `src/client/modules/common/feedback.ts`（`notify`、`dismissFeedback`、`clearFeedback`、`subscribeFeedback`、`getFeedback`、`FeedbackHost`）；`src/client/modules/notes/note-feedback.ts`（`notifyAdded`、`notifyDeleted`、`notifySaved`、`notifyFailed`）；`src/client/modules/notes/use-notes.ts`（`addHighlight`、`toggleBookmark`、`saveNote`、`deleteNote`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/feedback.test.ts`；`tests/note-undo-isolation.test.ts`

## 行为

划线、书签、批注保存与删除四类写操作都通过同一反馈层报告结果；当前页已有书签时再次切换会删除并提示。成功项右下角浮出一条提示并自动消失，带撤销动作时用户可在提示存续期内撤销；失败项保留到用户关闭，附带失败原因。提示不遮挡正文，不改变阅读位置，也不占用顶部常驻横幅。

撤销直接复用既有写接口：新增类操作（划线、书签）的撤销是删除刚创建的记录；删除批注或书签的撤销是用被删记录的原字段重新写入。新增操作拿不到记录 id 时不给撤销动作，只给成功提示。撤销 toast 绑定发起书的打开代次：切书、回书库、卸载或迟到成功都不显示旧书提示；执行前再核对归属与代次，不能跨书删除/重建记录。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `notify` | `src/client/modules/common/feedback.ts:notify` | 入队一条反馈，按 tone 决定是否自动消失，返回 id |
| `dismissFeedback` | `src/client/modules/common/feedback.ts:dismissFeedback` | 移除指定项并清理其定时器，未知 id 直接忽略 |
| `clearFeedback` | `src/client/modules/common/feedback.ts:clearFeedback` | 清空队列与全部定时器 |
| `subscribeFeedback` | `src/client/modules/common/feedback.ts:subscribeFeedback` | 订阅队列变化，返回退订函数 |
| `getFeedback` | `src/client/modules/common/feedback.ts:getFeedback` | 读取当前队列，供渲染与测试使用 |
| `FeedbackHost` | `src/client/modules/common/feedback.ts:FeedbackHost` | 挂载一次，把队列渲染到 body 的浮层 |
| `notifyAdded` | `src/client/modules/notes/note-feedback.ts:notifyAdded` | 新增记录成功提示，带 id 时附删除撤销 |
| `notifyDeleted` | `src/client/modules/notes/note-feedback.ts:notifyDeleted` | 删除成功提示，字段完整时附重新写入撤销 |
| `notifySaved` | `src/client/modules/notes/note-feedback.ts:notifySaved` | 批注保存成功提示 |
| `notifyFailed` | `src/client/modules/notes/note-feedback.ts:notifyFailed` | 失败提示，拼入原因并保留到用户关闭 |

## 约束与失败行为

队列最多保留 4 条，超出时丢弃最旧项。成功项默认 5 秒后自动消失，错误项不自动消失，必须由用户关闭。撤销动作触发后先移除提示再执行；撤销失败展示 `error.undo-failed` 错误提示，不产生未处理 rejection。反馈层是纯客户端内存状态，不写盘、不发 RPC，卸载或清空后无残留。提示使用 `aria-live="polite"` 播报，关闭与撤销按钮都有可读标签。

## 验收与测试

- 正常路径：入队即通知订阅者一次（`notify_queues_and_publishes_once`）。
- 正常路径：撤销动作随提示保留并可执行（`notify_keeps_action`）。
- 边界：错误项需显式关闭（`error_items_stay_until_dismissed`）。
- 边界：队列上限丢弃最旧项（`notify_caps_the_queue`）。
- 正常路径：清空后队列为空（`clear_feedback_empties_the_queue`）。
- 正常路径：新增记录的撤销调用删除接口（`notify_added_offers_delete_undo`）。
- 正常路径：删除记录的撤销按原字段重新写入（`notify_deleted_undo_re_adds_note`）。
- 边界：新增与删除撤销失败都转成错误提示（`notify_added_undo_failure_shows_error_feedback`、`notify_deleted_undo_failure_shows_error_feedback`）。
- 边界：提示层捕获动作 rejection 并展示失败提示（`feedback_host_catches_action_rejection`）。
- 边界：笔记新增/删除的撤销 toast 随切书、回书库、卸载撤下，迟到成功不显示，执行前复核归属代次（`note_add_undo_toast_is_dismissed_on_book_switch_library_and_unmount`、`note_delete_undo_toast_is_dismissed_on_book_switch_library_and_unmount`、`note_late_add_and_delete_success_do_not_show_old_book_toast`、`note_undo_actions_recheck_owner_and_generation_before_rpc`）。
