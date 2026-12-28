# 智读 ReadPilot

<img src="icon.svg" width="76" align="right" alt="智读 ReadPilot">

DSH（DeepSeek Harness）的阅读插件，向 Agent 提供阅读领域能力：书库与解析、检索与定位、阅读上下文、标注与笔记、阅读操作和数据访问。具体任务由 Agent 组合这些能力完成。

[![npm version](https://img.shields.io/npm/v/dsh-readpilot.svg)](https://www.npmjs.com/package/dsh-readpilot) [![license](https://img.shields.io/badge/license-MIT-1f6f5c.svg)](LICENSE) · [使用说明](USAGE.md) · [更新日志](CHANGELOG.md) · [English](README.en.md)

## 两种阅读方式

| 阅读方式 | 从哪里开始 | 适合什么 |
|---|---|---|
| 阅读为主 | 主阅读器 + 伴读栏 | 先阅读，遇到问题再问 Agent |
| Agent 为主 | 工作区对话；需要时打开侧栏阅读器 | 先描述目标，让 Agent 查书、找原文、整理笔记 |

两种方式共享书籍绑定、阅读上下文、工具和笔记。Agent 通过 DSH Host 注册的阅读工具工作，负责读取、检索、引用和操作；工具卡、推理和审批由宿主处理。

## Agent 能做什么

Agent 可以读取当前书籍、章节、目录、笔记和选区，检索原文，生成全书摘要，跳转阅读位置，创建划线或批注，管理长笔记、记忆、标签和阅读状态。

读取和检索结果带 `locator`、`jumpUrl` 与续读信息，便于回到原文继续阅读。

## 阅读体验

- TXT、Markdown、EPUB、PDF 四种格式。
- 原版/重排、滚动/分页、单页/双页；扫描版 PDF 可原版逐页查看。
- 目录、搜索、书签、页码跳转与阅读进度。
- 工作区侧栏单页共读；浮动目录覆盖正文，不挤占排版。
- 划词翻译；阅读控制栏“译”开启正文内联双语，首次使用先确认隐私。

## 笔记与记忆

- 五种颜色划线/批注、书签、筛选与跳转。
- 批注、长笔记和记忆写入只在明确意图下发生；长笔记默认走草稿确认。
- 长笔记 Markdown，支持草稿 diff、用户确认、历史恢复与导出。
- 阅读记忆与角色卡；记忆/角色支持全局默认和按书覆盖。
- 笔记上下文按索引注入，默认不把整本笔记塞进提示词。
- 备份包含批注、长笔记、预设、记忆、角色卡、进度与阅读状态，不包含原书和会话。

## 安装

在 DSH「插件 → 添加插件」中搜索 `dsh-readpilot` 并启用，然后刷新页面。

也可以执行：

```bash
npm install dsh-readpilot
```

兼容 DSH `0.4.x`（自 `0.4.0-rc.1` 起）。

## 快速开始

1. 打开“智读”，选择本地书籍目录作为书库。
2. 打开一本书，在“设置”的“阅读”里调整版式。
3. 阅读为主：选中正文划线或批注；需要双语时打开阅读控制栏“译”；右侧打开伴读。
4. Agent 为主：在 DSH 工作区对话里描述目标，让 Agent 查书、读章节、检索原文或整理笔记；原文在侧栏阅读器中核对。

完整步骤见 [USAGE.md](USAGE.md)。

## 当前边界

当前边界如下：

- `reader_search` 默认字面检索；语义检索是实验功能，需在书库“设置 → 外部服务与隐私”配置并同意，再在搜索面板勾选“语义补充（实验）”才走混合检索；未配置或未同意时自动回退字面。
- 扫描版 PDF 没有 OCR，只能原版逐页查看。
- Agent 已能读取章节、进度、目录、笔记、选区和**当前可见页正文**；PDF/EPUB 原版只能定位到页，页内段落引用仍在改进。
- 具体任务由 Agent 组合现有能力完成，不预设固定流程。

下一步计划见 [docs/roadmap.md](docs/roadmap.md)。

## 数据与隐私

- **原书**：不复制、不上传。
- **Agent**：阅读上下文、选区、工具参数会进入当前 DSH 会话，由你配置的模型处理。
- **翻译**：只把所选段落或可见段落发送给所选在线翻译服务或辅助模型；原文会离开本机，译文只缓存在本地，不写入伴读上下文。
- **语义检索**：默认关闭；启用后只把检索词和需要建立索引的章节切片发送到你配置的 embeddings 端点，索引只保存向量与位置；可在书库“设置 → 外部服务与隐私”停用或清除。
- **本地数据**：设置、进度、会话绑定、解析缓存和译文缓存位于 `$DSH_HOME/dsh-readpilot/`；长笔记在书库 `notes/`。
- **备份**：包含批注、长笔记、提示词预设、记忆、角色卡、阅读进度、标签/状态/评分与伴读设置；不包含原书、工作区、会话或缓存。

## 开发与架构

需要 Node `^24.22.3 || >=26.13.1` 与 pnpm；插件依赖 DSH `0.4.0-rc.1` 的宿主工具包，`engines.dsh` 为 `^0.4.0-rc.1`。

```bash
pnpm run verify
pnpm run smoke
```

`verify` 覆盖 typecheck、boundaries、build、test、sizes、docs、paths 和打包检查；`smoke` 在一次性 `DSH_HOME` 中验证安装、bundle 注册与 profile 组合，不验证运行时激活或 RPC。

```text
index.ts                       Host 入口
src/host/modules/<feature>/    Host 功能模块：书库、阅读、笔记、伴读、翻译等
src/client/modules/<feature>/  Client 功能模块：阅读器、书库、笔记、侧栏等
src/shared/                    双端契约、Markdown、跳转链接与提示词渲染
```

功能清单见 [docs/features/index.md](docs/features/index.md)，愿景与架构原则见 [docs/VISION.md](docs/VISION.md)，架构取舍见 [docs/decisions/](docs/decisions/)，能力覆盖见 [docs/capabilities.md](docs/capabilities.md)，未实现方向见 [docs/roadmap.md](docs/roadmap.md)。

## 许可证

[MIT](LICENSE)
