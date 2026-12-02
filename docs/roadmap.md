# 路线图

本页只记录尚未实现的功能与排期，不描述现有行为，也不构成交付承诺。落地时按 `docs/templates/feature.md` 新建 FTR，并从本页删除对应行。

优先级用 `P0`/`P1`/`P2`；排期写阶段或里程碑（`now`/`next`/`later` 或版本号），不写具体日期；状态用 `candidate`/`planned`/`in-progress`。

当前按“能力完备，场景开放”组织：只记录阅读领域的能力缺口，不按使用场景预建模块；具体任务由 Agent 组合现有能力完成。

| ID | 功能 | 解决什么问题 | 验收线索 | 优先级 | 排期 | 状态 |
|---|---|---|---|---|---|---|
| RDM-021 | Agent 当前阅读上下文 | 缺少当前可见正文块；问“这一页/这段”时仍要读整章 | `reader_context` 返回当前可见块文本、块索引与 locator；单次调用回答当前页；总长 2–3k 字内截断；不把整章注入提示词 | P0 | now | planned |
| RDM-022 | 统一读取与引用定位 | `reader_read`/`reader_note`/`reader_goto` 在章节不存在时静默回退第一章；读取结果没有块级定位，批注只能猜 `blockIndex`；`reader_read` 的 `jumpUrl` 只到章节；书名查找在工具层重复实现 | 显式章节找不到返回 `chapter-not-found` 与候选；书名歧义返回候选；抽取共享 `resolveBook`/`resolveChapter`；`reader_read` 返回块级 `blockIndex/offset/locator`，`jumpUrl` 带 offset；`reader_note` 可直接消费 locator；旧调用保持兼容 | P0 | now | planned |
| RDM-023 | 检索基础设施与范围 | `reader_search` 只有字面量，不能限定当前章，空白/标点差异会漏检；全库失败只有 `unreadable: boolean`，目录截断没有总数；语义检索缺少统一 Provider 边界 | 支持 `chapter`/`scope`/`contextChars`/`normalized`；返回 `unreadableBooks` 与 `tocTotal`；检索结果统一带书籍、章节、locator；Provider 接口可插拔，未配置时回退字面检索 | P0 | now | planned |
| RDM-030 | 操作执行可靠性 | 阅读动作只返回 queued；缺少幂等、失败重试、实际执行完成、中断恢复和任务进度 | 回执区分 accepted/queued/executing/succeeded/failed/cancelled；用户撤销用回执 undoneAt 表达；重复动作幂等；失败返回 retryable；客户端断开或重挂后可恢复状态；不实现新的 Agent Runtime | P0 | now | planned |
| RDM-034 | 切换书籍的阅读上下文一致性 | 切换书籍时若新书尚未产生 `view`，上下文会复用上一本书的页范围/选区 | `bookId` 变化时清空旧 `view`；来源与更新时间保持正确；新增跨书切换回归测试 | P0 | now | planned |
| RDM-032 | 稳定证据与资源引用 | 读取、搜索、笔记和导出缺少统一的来源对象，回答和笔记难以核对每条结论 | 统一 `KnowledgeSource`（bookId/chapterId/page/blockIndex/offset/quote/contentVersion/jumpUrl）；读取、搜索、批注、导出都返回它；支持来源校验与旧 locator 兼容 | P1 | next | planned |
| RDM-025 | 可选语义检索 | 字面检索无法覆盖同义表达；embedding 索引、Provider 和隐私成本高 | Provider 可插拔且可关闭；本地/远程可选；按书增量索引与版本迁移；无 Provider 时回退字面检索；明确文本外发范围 | P1 | next | candidate |
| RDM-035 | 笔记与元数据检索 | 当前检索只遍历正文；批注/长笔记只能按章节和颜色筛选，书名、作者等元数据不能参与检索 | 在笔记/元数据上提供与正文一致的检索入口；结果带书籍、章节/笔记和 locator；支持范围、分页与截断信息 | P1 | next | candidate |
| RDM-028 | AI Provider 隐私中心 | 翻译、语义检索、OCR 都可能外发文本，权限和缓存分散 | 统一列出能力、Provider、数据范围与本地选项；首次启用确认；可清除索引、译文与 OCR 缓存 | P1 | next | candidate |
| RDM-026 | 可选扫描 PDF OCR | 扫描版没有文本层，搜索、引用和 AI 问答不可用 | OCR Provider 可插拔；结果带页/块与置信度并参与搜索和引用；失败回退原版逐页阅读；不修改原 PDF | P2 | later | candidate |
| RDM-018 | 批注互操作 | 用户已有 Kindle、Readwise、Obsidian 高亮，迁移成本高 | 导入高亮并导出 Markdown/Obsidian；保留书名、章节、引用与批注 | P2 | later | candidate |
| RDM-036 | 逐条来源的阅读记忆 | 记忆是整卡文本，无法定位某条信息来自哪次阅读或哪段原文 | 记忆条目化并带来源；保留整卡编辑与旧数据兼容；不自动推断未确认内容 | P2 | later | candidate |
| RDM-037 | Agent 选中与书签操作 | 选中和书签目前只有 UI 入口，Agent 无法主动定位或创建 | 提供选区/书签的领域操作；返回 locator 与真实回执；权限和撤销与现有动作一致 | P2 | later | candidate |
| RDM-020 | 听书 / TTS | 长时间阅读需要听书，当前只能看文字 | 系统语音朗读 EPUB/PDF 文本；朗读位置与高亮同步；支持暂停与续读 | P2 | later | candidate |
| RDM-007 | PDF 相邻页合并 | PDF 重排一章等于一个 PDF 页，双页布局无法并排显示两页 | 相邻 2–8 个 PDF 页合并为一个重排章节，双页可显示两页且目录跳转仍准确 | P2 | later | candidate |
| RDM-008 | 冻结排版页号 | 重排页数随字号与窗口变化，全书页号不稳定 | 可按当前排版冻结全书页号并明确标注，字号变化后提示重新计算 | P2 | later | candidate |
| RDM-011 | PDF 划线跨模式映射 | PDF 原版与重排的文本项没有持久字符映射，跨页或被过滤内容只能靠引文匹配 | 每页 textItems 与规范章节偏移可持久映射；同一划线在两种模式定位一致，映射不到时明确标记 | P2 | later | candidate |
| RDM-012 | 宿主依赖迁移（原 OPT-F） | `dsh-home-paths` 与 `defineTool` 尚未成为正式依赖，home 解析和工具定义仍有本地重复 | 依赖固定版本进入 `package.json`；home 解析与工具定义改用宿主包，typecheck/tests/docs 全绿 | P2 | later | candidate |
| RDM-015 | 持久动作历史 | 回执只在内存保留 10 分钟，Host 重启后无法撤销 | 回执持久化，重启后仍可撤销；支持按会话批量撤销与过期清理 | P2 | later | candidate |

## 当前验证

给 Agent 一个未预先设计、只用现有能力的单书阅读任务：找出书中一组相关论述 → 引用 locator → 比较并组织观点 → 保存为笔记。记录上下文、检索、定位、操作和保存各环节的能力缺口；只有反复出现同一结构缺口时，才新增基础能力。
