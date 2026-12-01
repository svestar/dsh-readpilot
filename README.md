# 智读 ReadPilot

<img src="icon.svg" width="76" align="right" alt="智读 ReadPilot">

DSH（DeepSeek Harness）的阅读插件，面向 Agent 工作流。它把本地书库、阅读上下文和阅读操作注册为 DSH Host 的领域工具，同时保留完整的阅读界面。

[![npm version](https://img.shields.io/npm/v/dsh-readpilot.svg)](https://www.npmjs.com/package/dsh-readpilot) [![license](https://img.shields.io/badge/license-MIT-1f6f5c.svg)](LICENSE) · [使用说明](USAGE.md) · [更新日志](CHANGELOG.md) · [English](README.en.md)

## 工作方式

ReadPilot 将阅读流程拆成 Agent 可调用的领域工具：

- **上下文**：当前/最近书籍、章节、进度、目录、笔记与选区按会话提供。
- **检索**：在书内或书库中检索，返回稳定 locator 和可跳转来源。
- **阅读**：分章读取、续读、全书抽取式摘要；每次读取有长度上限，不必一次加载整本书。
- **操作**：跳转、打开阅读面板、划线/批注、长笔记、标签、阅读状态、记忆。
- **回执**：阅读动作排队返回回执，并支持按回执撤销；长笔记与记忆写入保留历史。

这些工具注册在 DSH Host。工作区对话和伴读对话调用同一套工具；工具卡、推理和审批由宿主处理。ReadPilot 不实现自己的 Agent Runtime、推理循环或审批系统。

## Agent 能做什么

| 能力层 | 工具 | 作用 |
|---|---|---|
| 上下文 | `reader_books`、`reader_context`、`reader_open` | 找书、读取当前阅读上下文、打开目录 |
| 检索与阅读 | `reader_search`、`reader_read`、`reader_digest` | 检索原文、分段读取、全书抽取式摘要 |
| 操作 | `reader_goto`、`reader_open_panel`、`reader_mark` | 跳转、打开阅读面板、创建划线/批注 |
| 知识 | `reader_note`、`reader_notes`、`reader_memory` | 管理批注、长笔记和阅读记忆 |
| 书库 | `reader_tag`、`reader_status` | 修改标签与阅读状态 |

一次典型的 Agent 阅读流程是：

```text
理解当前阅读上下文 → 检索或读取原文 → 引用 locator → 执行操作 → 返回回执
```

读取、检索和上下文结果包含 `bookId`、`chapterId`、`offset`、`locator`、`jumpUrl` 和续读信息，用于回到原文和继续读取。

## 阅读体验

- TXT、Markdown、EPUB、PDF 四种格式。
- 原版/重排、滚动/分页、单页/双页；扫描版 PDF 可原版逐页查看。
- 目录、搜索、书签、页码跳转与阅读进度。
- 工作区侧栏单页共读；浮动目录覆盖正文，不挤占排版。
- 划词翻译；阅读栏“译”开启正文内联双语，首次使用先确认隐私。

## 笔记与记忆

- 五种颜色划线/批注、书签、筛选与跳转。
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

兼容 DSH `0.2.2-rc.2`–`0.2.x`。

## 快速开始

1. 打开“智读”，选择本地书籍目录作为书库。
2. 打开一本书，用“Aa 阅读设置”调整版式。
3. 选中正文划线或批注；需要双语时打开阅读栏“译”；右侧打开伴读。
4. 也可以直接在 DSH 工作区对话里让 Agent 查书、读章节、检索原文或整理笔记。

完整步骤见 [USAGE.md](USAGE.md)。

## 当前边界

ReadPilot 正在从“Agent 可操作的阅读器”走向真正的 Agent-native 阅读环境。当前明确不做过度承诺：

- `reader_search` 仍是字面检索，尚未提供语义检索。
- 扫描版 PDF 没有 OCR，只能原版逐页查看。
- Agent 已能读取章节、进度、目录、笔记和选区；**当前可见页正文**的专用上下文仍在建设中。
- 跨书研究目前由 Agent 组合现有单书工具完成，还没有专用研究工作区。
- 知识卡片和知识图谱不是当前核心模块；先把来源、检索和操作做成可靠的基础。

下一步计划见 [docs/roadmap.md](docs/roadmap.md)。

## 设计原则

1. **Host-native**：复用 DSH 的 Agent、会话、审批、工具卡和推理，不重复实现 Agent 基础设施。
2. **Evidence-first**：先保证每条结论能回到原书原句，再谈知识卡片和图谱。
3. **Local-first**：原书不复制、不上传；索引、笔记、记忆和缓存优先保存在本机。
4. **Human-in-the-loop**：写批注、长笔记和记忆需要明确意图；长笔记默认走草稿确认。
5. **Compose first**：跨书研究先由 Agent 组合工具完成，只有反复出现的能力缺口才产品化。

## 数据与隐私

- **原书**：不复制、不上传。
- **Agent**：阅读上下文、选区、工具参数会进入当前 DSH 会话，由你配置的模型处理。
- **翻译**：只把所选段落或可见段落发送给所选在线翻译服务；原文会离开本机，译文只缓存在本地，不写入伴读上下文。
- **本地数据**：设置、进度、会话绑定、解析缓存和译文缓存位于 `$DSH_HOME/dsh-readpilot/`；长笔记在书库 `notes/`。
- **备份**：包含批注、长笔记、提示词预设、记忆、角色卡、阅读进度、标签/状态/评分与伴读设置；不包含原书、工作区、会话或缓存。

## 开发与架构

需要 Node 22.18+ 与 pnpm。

```bash
pnpm run verify
pnpm run smoke
```

`verify` 覆盖 typecheck、boundaries、build、test、sizes、docs、paths 和打包检查；`smoke` 在一次性 `DSH_HOME` 中验证安装与 RPC 面。

```text
index.ts                       Host 入口
src/host/modules/<feature>/    Host 功能模块：书库、阅读、笔记、伴读、翻译等
src/client/modules/<feature>/  Client 功能模块：阅读器、书库、笔记、侧栏等
src/shared/                    双端契约、Markdown、跳转链接与提示词渲染
```

功能清单见 [docs/features/index.md](docs/features/index.md)，架构取舍见 [docs/decisions/](docs/decisions/)，未实现方向见 [docs/roadmap.md](docs/roadmap.md)。

## 许可证

[MIT](LICENSE)
