# DSH 0.4.0 适配记录

## 当前状态

**尚未声明正式兼容 DSH `0.4.0`。** 现有清单、依赖和文档仍面向 `0.3.0-rc.2`：

- `package.json`：`engines.dsh` 为 `^0.3.0-rc.2`，`@deepseek-ai/dsh-home-paths`、`@deepseek-ai/dsh-tools` 精确锁在 `0.3.0-rc.2`。
- `tests/manifest.test.ts` 仍断言上述版本；`README.md`、`README.en.md`、`USAGE.md`、`USAGE.en.md` 仍写兼容 `0.3.0-rc.2`–`0.3.x`。

## 2026-12-27 临时环境检查

使用 npm 上的 `@deepseek-ai/dsh@0.4.0-rc.1` 和一次性 `DSH_HOME` 检查，没有修改日常 profile，也没有改业务代码。

### 已验证

| 检查 | 结果 |
|---|---|
| 0.4 CLI 直接安装当前插件 | **拒绝安装**：`engines.dsh` `^0.3.0-rc.2` 与 `0.4.0-rc.1` 不匹配。 |
| 一次性环境授予 `dsh-readpilot@0.8.0` / `0.4.0-rc.1` 的版本豁免 | 安装成功；**该豁免只是检查手段，不是正式支持声明**。 |
| `dsh --profile web --dump-config` | 输出包含 `dsh-readpilot` 条目。 |
| `dsh --profile web --no-open --port 18767` | 服务正常启动并返回 Web URL。 |
| 真实 Chrome 打开 0.4 Web 首页 | 首页加载 `dsh-readpilot/client.js`，插件 bundle 请求返回 200。 |
| 首屏与基础阅读 | 点击“智读”后显示面板；可创建临时书库、显示单本 Markdown 卡片、打开书并渲染目录、正文、搜索/伴读入口；无明显 console error。 |

### 代码/类型抽查

临时安装 0.4 的工具包并只读对照了以下接口，确认都有对应入口：

- `@deepseek-ai/dsh-tools`：`defineTool`、`ToolDefinition`、`ToolRunContext`、`tools.register` 仍存在；工具执行上下文仍有 `agent`。
- `systemPrompt.context`：`PromptContext`、`AssembleContext` 仍存在。
- `connection.fetch.register`：0.4 类型仍有同一注册签名（`path`、`methods`、`requestBody: 'buffered'`、`fetch`）。
- `workspaceRegistry`：`resolveByPath`、`create`、`get`、`archivedSessionIds` 仍存在。
- 客户端：`dsh-client-ui-primitives/client` 仍导出 `Modal`、`Tooltip`、`Toast`、`MarkdownText`；`sidebarRightTabs.register`、`dsh-client-ui-slots` 的 `slots.register/inject` 入口仍存在。

这些是**代码审查和临时检查**，不是完整的 0.4 编译或行为证明。

## 尚未适配 / 未验证

1. **版本声明尚未升级**：清单仍会让 DSH 0.4 拒绝默认安装；后续需决定支持区间并同步清单、精确依赖和文档。
2. **没有做 0.4 类型级编译检查**：插件客户端大量使用 `any`/运行时读取，即使真实 API 存在，也不能保证每个参数、slot key、props 或返回形状都兼容。
3. **只验证了智读主面板基础阅读**，以下未在 0.4 真实前端逐项回归：
   - 伴读会话、工具调用、会话事件和工具视图；
   - 右侧边栏标签与跨书/会话跟随；
   - PDF、EPUB、翻译、语义搜索；
   - 快捷键、设置抽屉、备份恢复、笔记长文本和导出；
   - 0.4 的 workspace environment、workspaceId、会话停止/删除等宿主变更对插件上下文的影响。

## 结论与下一步

当前结论是：**0.4.0-rc.1 在版本豁免下可以启动并完成基础智读 UI 流程，但还不具备正式兼容声明；此前结论只覆盖智读首屏和基础 Markdown 阅读，不能外推到完整功能。**

下一步应当把“升级版本声明与依赖”作为独立适配任务，并用 0.4 真实前端补一轮上述未覆盖流程；不要依赖 `allow-version` 作为日常使用方式。
