# 工作区跳转

- **ID：** FTR-034
- **名称：** 工作区跳转
- **状态：** active
- **代码：** `src/client/modules/reader/Header.ts`（`Header`）；`src/client/modules/reader/use-reader-companion.ts`（`openWorkspace`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/companion/use-companion.ts`（`ensureSession`）；`src/host/api.ts`（`sessionBook`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

阅读页顶栏动作区首位放置“工作区”按钮，图标加文字加跳转箭头，带边框以区别于就地操作。点击时优先打开当前书已记录的伴读会话；没有会话时用当前工作区创建一个 provisional 占位会话、写入会话映射，再打开该会话。创建或打开期间按钮禁用；失败时在阅读页显示错误，不跳转。已有会话被归档时按无会话处理。占位不进入正式会话列表，发送第一条消息后转正；未发送时由启动、DSH 新建会话或下一个新会话自动清理，详见 [FTR-052](FTR-052-companion-sessions.md)。

打开使用 `runtime.uiWorkspace.openSession(sessionId)`，主区域切换到对应 Conversation，并退出全局面板；随后自动打开该会话右侧栏的“阅读”页。已打开或已收起都复用同一个页，不重复创建。创建会话不会自动发送消息，也不要求伴读面板已打开。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `Header` | `src/client/modules/reader/Header.ts:Header` | 渲染“工作区”按钮与忙碌状态 |
| `openWorkspace` | `src/client/modules/reader/use-reader-companion.ts:openWorkspace` | 确保会话存在并切换到工作区 |
| `ensureSession` | `src/client/modules/companion/use-companion.ts:ensureSession` | 复用或创建伴读会话并绑定 |
| `sessionBook` | `src/host/api.ts:sessionBook` | 由会话反查书籍，供侧边栏和跳转校验 |

## 约束与失败行为

自动创建要求工作区 id 已配置；没有工作区、创建失败或会话不可用时显示错误，不切换到空白会话。已有会话只复用，不重复创建。按钮只在书籍阅读页显示；书库与其他页面不显示。打开对话会尝试自动打开右侧栏阅读页；右侧栏服务不可用或页面尚未挂载时静默不打开，不阻断跳转。不会自动发送提示词。

## 验收与测试

- 正常路径：会话到书籍的反向映射返回同一本书，未知会话返回空（`session_book_reverses_companion_mapping`）。
