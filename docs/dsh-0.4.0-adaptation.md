# DSH 0.4.0 适配记录

## 当前状态

已正式适配 DSH 0.4，当前安装与验证目标为 `0.4.0-rc.1`（npm 尚无 0.4.0 正式版）：

- `package.json`：`engines.dsh` 为 `^0.4.0-rc.1`（接受 `0.4.0-rc.1` 及后续 `0.4.x`，不再声明兼容 `0.3.x`）；`@deepseek-ai/dsh-home-paths`、`@deepseek-ai/dsh-tools` 精确锁在 `0.4.0-rc.1`，`@deepseek-ai/schemastery` 为 `^3.21.0`。
- `pnpm-lock.yaml` 与 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 已同步到 0.4.0-rc.1 依赖集。
- 清单断言与兼容文档已更新：`tests/manifest.test.ts`、`README.md`、`README.en.md`、`USAGE.md`、`USAGE.en.md`。
- 翻译适配：Host 只使用 DSH 0.4 `translator` 的 `llm` 模型源，将其标记为付费并为该源传递持久化 `sessionId`；客户端把旧 `deepseek-account` / `deepseek-official` 偏好读写成 `llm`。匿名 Google/Bing 行为不变；FTR-056、帮助手册与隐私文案同步。
- 模型翻译冷会话：插件缓存未命中时先通过 Host `sessionController.resolveAgent` 激活绑定会话，避免 DSH 重启后的持久伴读会话因非活动 Session 被 translator 拒绝；已活会话直接复用，激活失败按翻译失败处理。
- 除翻译源 ID 随宿主变更外，未改变工具 schema、RPC 路径或其他本地数据格式。
- 此前用版本豁免完成的首屏检查已由本轮正式安装与复验覆盖；本轮不依赖 `allow-version`。

## DSH 升级指南核对

依据安装版 `@deepseek-ai/dsh@0.4.0-rc.1` 的 `docs/upgrade-guide/README.md`，从 `0.3.0-rc.2` 起逐版本核对了 `v0.3.0-rc.2`、`v0.3.0-rc.3`、`v0.3.0-rc.4`、`v0.4.0-alpha.1`、`v0.4.0-alpha.2`、`v0.4.0-alpha.3`。

已应用或确认兼容：

- `v0.4.0-alpha.1/auxiliary-models`：`translator` 提供方由 `deepseek-account` / `deepseek-official` 改为 `llm`，模型翻译必须携带持久化 `sessionId`。插件源列表、付费标记、`sessionId` 传递、旧偏好迁移、文案与测试已同步；真实 0.4 宿主确认 `llm` 无会话时拒绝请求。
- `v0.4.0-alpha.1/workspace-environment`、`workspace-client-environments`：插件不读取已移除的 `Workspace.path` / `status()`，不消费 `workspace/follow`，也不实现 `IWorkspaces`；实际使用的 `workspaceRegistry.create/resolveByPath/get/archivedSessionIds`、`workspace.sessionIds/title`、`uiWorkspace.openWorkspace/openSession` 在 0.4 保留。临时环境确认配置书库会生成 workspace v3 及 environment，伴读会话会进入工作区 `sessionIds`。
- `v0.4.0-alpha.2/workspace-session-stop-session-ids`：插件不监听 `workspace/session-stop`，不持有 Host Agent handle，无需改动。
- `v0.4.0-alpha.2/transcript-width-variables`、`conversation-scroll-marks`：插件未在 Chat 正文内容 slot 渲染，未使用这两个内容宽度变量或会话滚动标记，无需改动。
- `v0.4.0-alpha.2/explicit-hostid-workspace-files`、`session-search-remote-stream`、`session-search-service`、`cordis-std-timer`、`agent-loop-create`、`client-commands`、`input-trigger`、`cua-*`、`forge-*`、`ptc-*`、`subagent-*`、`team-menu-default`、`llm-type-map-declarations`：插件未使用对应组合、服务、事件或工具；会话读取仍走 `sessionQuery` 的 `listSessions`、`readSession`、`readTitleSnapshots`。
- `v0.3.0-rc.2`～`v0.3.0-rc.4` 的其余条目（Agent factory 与 request-finish、compaction、credentials、CUA、forge、exec-host、session persistence/subagent、tool registry selector、workflow/Ralph 等）：插件未实现或未使用对应接口；`session-history-events` 所需的历史读取插件用的是 `sessionQuery`，不是已移除的 `session/page`。

额外代码/类型核对：`@deepseek-ai/dsh-tools` 的 `defineTool` / `ToolDefinition` 在 0.4 下通过类型检查；`tools.register`、`systemPrompt.context`、`connection.fetch.register`、`session/event`、客户端 `Modal` / `Tooltip` / `Toast` / `MarkdownText`、`slots.register/inject`、`sidebarRightTabs.register`、`sidebarRight.openTab/openResource` 均保持可用。`sessions.retain/create/using`、`SessionBinding.eventSource` 与 `sessionQuery` 的返回形状未变。

## 验证记录（2026-12-27，2026-12-28 复验 verify/smoke）

| 检查 | 结果 |
|---|---|
| `pnpm run verify` | 通过：typecheck、boundaries、build、1358 项测试、sizes、docs、paths、打包检查（2026-12-28 复验）。 |
| `pnpm run smoke` | 通过：0.4 CLI 在一次性 `DSH_HOME` 中直接安装 `dsh-readpilot@0.8.1`，列为 bundle 并组合进 Web profile（2026-12-28 复验；0.8.0 于 2026-12-27 通过）。 |
| 一次性 `DSH_HOME` 启动 `dsh --profile web --no-open --port 18768` | Web 正常启动并返回 URL；首页包含 `dsh-readpilot/client.js`，bundle 可加载。 |
| 0.4 Host RPC（真实 Web 进程） | `translationProviders` 返回 `bing`、`google`、`llm(paid)`；`configure` 创建 workspace v3 与 environment 并写入 `workspaceId`；`open` / `search` / `sessionAlive` 正常；`llm` 缺会话返回 `translation-invalid`，已停用源 ID 被 0.4 拒绝。 |
| 无头 Chrome 真实 0.4 Web | 侧栏“智读”打开面板，书库显示两本书，打开 Markdown 渲染标题、目录与正文，设置中的翻译源包含“模型翻译 · 付费”；点击“工作区”创建伴读会话并打开右侧阅读器，主区 Conversation 输入框可见，无 console error。 |
| 可见 Chrome 真实 0.4 Web | 新建独立窗口进入临时实例，创建书库并打开 Markdown；正文搜索命中并可跳转，书签添加提示与移除状态正常；首次翻译隐私说明后真实 Bing 翻译成功插入译文；翻译源下拉显示 Bing / Google / 模型翻译 · 付费；“工作区”创建伴读会话、右侧“阅读”标签与操作历史面板正常。 |
| 伴读会话落盘 | 会话绑定写入 `sessions.json`；会话出现在工作区 `sessionIds`；会话标题为“《demo》· 伴读”，权限预设为 `read-only`；`sessionAlive` 为 true。 |

## 尚未在真实 0.4 前端逐项回归

- 有凭据的实际模型回合、工具调用结果与工具调用视图卡片；本轮临时 profile 无模型凭据，只验证了会话创建、原生 Conversation 与右侧阅读器。
- PDF、EPUB、语义检索、翻译取消与失败恢复、备份恢复、长笔记与导出、快捷键面板。
- 这些流程有现有自动化测试覆盖，但未在本轮真实 0.4 浏览器中逐项操作；日常 profile 重启/刷新并启用插件后，建议按实际使用路径继续观察。

## 结论

`0.4.0-rc.1` 已可直接安装并完成核心智读、书库 workspace v3、伴读会话创建、右侧阅读器与翻译源选择的真实 0.4 验证；除翻译源 ID 迁移外未发现需要修改的宿主/客户端契约。日常使用无需版本豁免。
