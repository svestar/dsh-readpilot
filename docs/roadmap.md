# 路线图

本页只记录尚未实现的功能与排期，不描述现有行为，也不构成交付承诺。落地时按 `docs/templates/feature.md` 新建 FTR，并从本页删除对应行。

优先级用 `P0`/`P1`/`P2`；排期写阶段或里程碑（`now`/`next`/`later` 或版本号），不写具体日期；状态用 `candidate`/`planned`/`in-progress`。

当前把阅读器和 Agent 视为两个同等入口，共享同一领域层：不新增独立的 AI 导读页、知识卡片页或知识图谱模块，也不为某个入口复制另一套功能。跨书查询只是可选的工具组合，不作为路线图目标，也不建专用研究工作区。

| ID | 功能 | 解决什么问题 | 验收线索 | 优先级 | 排期 | 状态 |
|---|---|---|---|---|---|---|
| RDM-021 | Agent 当前阅读上下文 | Agent 只知道章节/进度，问“这一页/这段”时仍要读整章；缺少当前可见正文 | `reader_context` 返回当前可见块、选区、块索引与 locator；单次调用回答当前页；总长 2–3k 字内截断；不把整章注入提示词 | P0 | now | planned |
| RDM-022 | 统一读取与引用定位 | `reader_read`/`reader_note`/`reader_goto` 在章节不存在时静默回退第一章；读取结果没有块级定位，批注只能猜 `blockIndex` | 显式章节找不到返回 `chapter-not-found` 与候选；书名歧义返回候选；`reader_read` 返回块级 `blockIndex/offset/locator`；`reader_note` 可直接消费 locator；旧调用保持兼容 | P0 | now | planned |
| RDM-023 | 检索基础设施与范围 | `reader_search` 只有字面量，不能限定当前章，空白/标点差异会漏检；语义检索缺少统一 Provider 边界 | 支持 `chapter`/`scope`/`contextChars`/`normalized`；检索结果统一带书籍、章节、locator；Provider 接口可插拔，未配置时回退字面检索 | P0 | now | planned |
| RDM-030 | 操作执行可靠性 | 阅读动作只返回 queued；缺少幂等、失败重试、实际执行完成、中断恢复和任务进度 | 回执区分 queued/running/succeeded/failed/undone；重复动作幂等；失败可重试；客户端断开或重挂后可恢复状态；不实现新的 Agent Runtime | P0 | now | planned |
| RDM-029 | 学习工作流技能 | 工具描述无法覆盖“何时解释、举例、拆解论证、追问、测验和回顾”，全塞进系统提示会膨胀 | 按需加载的学习技能，给出工具选择矩阵、解释/提问/测验流程、引用规则与不剧透边界；阅读为主和 Agent 为主两个入口共用；中英双语 | P1 | next | planned |
| RDM-032 | 稳定证据与资源引用 | 读取、搜索、笔记和导出缺少统一的来源对象，回答和笔记难以核对每条结论 | 统一 `KnowledgeSource`（bookId/chapterId/page/blockIndex/offset/quote/jumpUrl）；读取、搜索、批注、导出都返回它；支持来源校验与旧 locator 兼容 | P1 | next | planned |
| RDM-033 | 学习记录 | 用户读过的总结、问题、测验和复习状态分散在会话与笔记里，难以回顾 | 只记录用户确认的总结/问题/测验/复习状态；每项带 `KnowledgeSource`；用户可编辑、删除；不自动推断“已理解”，不建第二套记忆 | P1 | next | candidate |
| RDM-031 | 长任务进度与恢复 | 批量阅读、长文档处理或多次工具调用依赖宿主会话，当前只有短时动作回执 | 任务状态持久化到本地；记录阶段、进度、失败原因和可恢复点；通过宿主工具查询/继续/取消；不新增独立 Agent 调度器 | P1 | next | candidate |
| RDM-025 | 可选语义检索 | 字面检索无法覆盖同义表达；embedding 索引、Provider 和隐私成本高 | Provider 可插拔且可关闭；本地/远程可选；按书增量索引与版本迁移；无 Provider 时回退字面检索；明确文本外发范围 | P1 | next | candidate |
| RDM-028 | AI Provider 隐私中心 | 翻译、语义检索、OCR 都可能外发文本，权限和缓存分散 | 统一列出能力、Provider、数据范围与本地选项；首次启用确认；可清除索引、译文与 OCR 缓存 | P1 | next | candidate |
| RDM-017 | 跨书笔记搜索 | 现有检索以字面量扫描为主，跨书找批注和长笔记不方便 | 可跨书检索批注/长笔记，按书、标签、颜色、时间筛选 | P1 | later | candidate |
| RDM-026 | 可选扫描 PDF OCR | 扫描版没有文本层，搜索、引用和 AI 问答不可用 | OCR Provider 可插拔；结果带页/块与置信度并参与搜索和引用；失败回退原版逐页阅读；不修改原 PDF | P2 | later | candidate |
| RDM-018 | 批注互操作 | 用户已有 Kindle、Readwise、Obsidian 高亮，迁移成本高 | 导入高亮并导出 Markdown/Obsidian；保留书名、章节、引用与批注 | P2 | later | candidate |
| RDM-020 | 听书 / TTS | 长时间阅读需要听书，当前只能看文字 | 系统语音朗读 EPUB/PDF 文本；朗读位置与高亮同步；支持暂停与续读 | P2 | later | candidate |
| RDM-005 | 深链动作验证 | 完整动作队列与反向通道成本高，先用零架构改动验证需求 | Agent 输出可点击的深链动作，用户点击后复用现有跳转拦截执行 | P2 | later | candidate |
| RDM-007 | PDF 相邻页合并 | PDF 重排一章等于一个 PDF 页，双页布局无法并排显示两页 | 相邻 2–8 个 PDF 页合并为一个重排章节，双页可显示两页且目录跳转仍准确 | P2 | later | candidate |
| RDM-008 | 冻结排版页号 | 重排页数随字号与窗口变化，全书页号不稳定 | 可按当前排版冻结全书页号并明确标注，字号变化后提示重新计算 | P2 | later | candidate |
| RDM-011 | PDF 划线跨模式映射 | PDF 原版与重排的文本项没有持久字符映射，跨页或被过滤内容只能靠引文匹配 | 每页 textItems 与规范章节偏移可持久映射；同一划线在两种模式定位一致，映射不到时明确标记 | P2 | later | candidate |
| RDM-012 | 宿主依赖迁移（原 OPT-F） | `dsh-home-paths` 与 `defineTool` 尚未成为正式依赖，home 解析和工具定义仍有本地重复 | 依赖固定版本进入 `package.json`；home 解析与工具定义改用宿主包，typecheck/tests/docs 全绿 | P2 | later | candidate |
| RDM-015 | 持久动作历史 | 回执只在内存保留 10 分钟，Host 重启后无法撤销 | 回执持久化，重启后仍可撤销；支持按会话批量撤销与过期清理 | P2 | later | candidate |
| RDM-024 | 来源可追溯的知识卡片 | 现有批注/长笔记无法形成可复用知识单元；但独立卡片页会在 Agent 能组合工具前增加产品面 | 仅当 Agent 用现有笔记/工具无法完成组合任务时再立项；每卡带 `KnowledgeSource`、双向链接与回到原文；先 Markdown/JSON 本地存储 | P2 | later | candidate |
| RDM-027 | 知识图谱视图 | 卡片和链接积累后需要关系浏览；自动抽取质量未验证，容易变成演示功能 | 仅从用户确认的卡片/链接生成图；节点可回到来源；不自动推断未确认关系 | P2 | later | candidate |

## 当前验证

先用现有 Agent 与工具在两个入口各跑一次单书学习闭环：

- 阅读为主：解释当前段落 → 引用原文 → 保存批注或学习记录；
- Agent 为主：在工作区描述目标 → 检索/读取原文 → 侧栏核对 → 保存笔记或学习记录。

两次都应使用同一套阅读上下文、locator 和操作回执，再中断并恢复一次。把失败点归到 Context、Retrieval、Action、Resource 四层；只有现有工具组合无法完成的缺口才进入实现。
