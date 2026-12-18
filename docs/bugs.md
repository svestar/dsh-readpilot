# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-18 前四轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，PDF 等格式首尾采样内容指纹与保留时间戳替换的缓存限制见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)，EPUB 版本清理与租约的跨进程边界见 [FTR-010](features/FTR-010-epub-visual.md)，对话收藏成功缓存短 TTL 与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-19 对修复提交 `386ab77..383a27f` 的第五轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-147 | 笔记列表在瞬态读取失败时会删除历史：笔记文件被占用或读取失败时 `noteRecordOf` 吞掉错误返回 null，`list()` 把该 id 当作无对应笔记并递归删除 `.history/<id>`；历史快照读取/校验失败也会被当作不匹配并清理历史目录。 | `src/host/modules/notes/files/store.ts:78-83`、`src/host/modules/notes/files/store.ts:110-115`、`src/host/modules/notes/files/paths.ts:293-297`、`src/host/modules/notes/files/history.ts:57-104` | 已复现 | 只有确认 ENOENT 或采用非破坏性清理逻辑才允许删除历史；读取失败向上抛或隔离到单条，不得据此判定孤儿。 |
| BUG-148 | 重复关系迁移顺序仍把主副本翻转：同一路径的 legacy 键迁移校验发生在 legacy 重命名解析之前；主记录改名而副本留在原路径时，副本先迁移并清掉 `duplicateOf`，随后原主记录通过旧键复用 id 并被判成副本。原主记录有数据时两条删除路径都被拒绝。 | `src/host/modules/library/index-store.ts:96-101`、`src/host/modules/library/index-store.ts:122-130` | 已复现 | 先完成所有 legacy 路径的 id 解析和 key 迁移，再统一校验/重建 duplicate 关系。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-149 | 主记录内容替换后，依赖它的副本关系不会清理：校验只覆盖 `migrated` 集合中的记录，P 的文件被替换为新内容后，D 不在集合中，`D.duplicateOf` 仍指向内容不同的 P；界面会显示重复徽标，但按 `contentKey` 分组的删除对话框找不到副本。 | `src/host/modules/library/index-store.ts:96-101`、`src/host/modules/library/index-store.ts:111-113` | 已复现 | 每轮 reconcile 后统一验证所有 `duplicateOf` 目标仍是当前精确相同的内容键。 |
| BUG-150 | PDF 页树损坏仍返回 500 而不是 `corrupt-pdf`：只识别错误对象 `name === 'FormatError'`，但 PDF.js worker 的 `wrapReason` 会把真实 `FormatError` 变成 `UnknownErrorException`，格式错误原因位于 `details`；Page 树 `/Kids` 非数组或引用空对象时复现为 500 `plugin-error`。 | `src/host/modules/reading/formats/pdf/index.ts:13-23`、`src/host/modules/reading/formats/pdf/index.ts:125-129` | 已复现 | 识别 `UnknownErrorException` 的 `details` 中格式错误原因，并补真实 PDF.js 集成用例，而不是只测合成错误。 |
| BUG-151 | EPUB 快照“先读字节再取 stat”的窗口会漏检替换：文件在 `readFile` 与 `stat` 之间被同大小替换时，快照组合旧字节与新 stat；后续 `sourceChanged` 的 stat 快速路径认为未变化，不再做哈希复检，可能发布过期或撕裂内容。该快速路径还依赖 ctime/ino 会随写入变化，FAT/部分 SMB 不保证。 | `src/host/modules/reading/visual/epub/archive.ts:28-33`、`src/host/modules/reading/visual/epub/types.ts:146-153` | 已复现 | 读取前后各取一次 stat 并比较，或保留哈希复检；不依赖不可靠的文件系统字段。 |
| BUG-152 | 侧栏无实际翻页的滚轮标记会取消待写进度：翻页后 400ms 内任何滚轮都会改写 token，若该滚轮未造成页面或依赖变化，原定时器触发时因 token 不匹配直接返回，pending 保持 true 但不再安排定时器，最后一次翻页永远不写回。 | `src/client/modules/sidebar/use-sidebar-progress.ts:136-139`、`src/client/modules/sidebar/SidebarReaderView.ts:227`、`src/client/modules/sidebar/use-sidebar-reader.ts:336-342`、`src/client/modules/sidebar/navigation.ts:39-43` | 已复现 | 无实际导航的标记（阈值内、边界、ctrl+滚轮）不应改变待处理意图 token，或需要重新安排定时器。 |
| BUG-153 | 侧栏待写意图没有固定目标章节快照：单次 TOC/跨章导航后、章节 RPC 未返回期间，被动会话刷新把 `screen` 换回旧章节时，定时器会用新 token 写出旧章节并清空 pending；目标章节随后到达不再写入。换书时同一 effect 会直接清掉上一本书最后导航。 | `src/client/modules/sidebar/use-sidebar-progress.ts:121-158` | 已复现 | 意图中同时固定目标 `bookId`、`chapterId` 与目标进度，旧渲染下丢弃不属于目标的写入，换书前提交或明确丢弃。 |
| BUG-154 | 语义 prune 仍未覆盖“成员检查后、构建前”的窗口：generation 在成员检查前捕获，但 prune 只失效已有索引文件或已注册活跃构建的书；检查返回 true 后书被移除并 prune、构建尚未注册时，索引仍可成功写出。 | `src/host/modules/search/index-store.ts:265-298`、`src/host/modules/search/index-build.ts:79-100`、`src/host/modules/search/semantic.ts:101-133` | 已复现 | 在写入队列内再次确认成员关系或使用 prune 可观察的 epoch；补 prune 版本的同窗口测试。 |
| BUG-155 | `.doc` 瞬态读取错误会被缓存为“无代次”：缺 `docId` 的笔记在首次读取时 `.doc` 暂时失败、错误被隔离后，缓存记录仍按无 docId 形态命中；恢复后下一次写入把 `.doc` 视为不匹配并删除重建历史，同时丢掉原 docId。 | `src/host/modules/notes/files/store.ts:66-72`、`src/host/modules/notes/files/store.ts:84-91`、`src/host/modules/notes/files/history.ts:75-91` | 已复现 | 错误隔离时不缓存该文档的身份状态，下一次写入重新解析 `.doc` 后再决定历史操作。 |
| BUG-156 | 删除顺序改为“先清历史后删笔记”后，笔记删除失败会丢历史：历史目录已删，`rm(notePath)` 返回 EBUSY/只读失败时笔记仍存在、历史永久消失，并向上抛原生 Node 错误而非带 code 的 `NoteFileError`。 | `src/host/modules/notes/files/store.ts:223-237` | 已复现 | 使用可回滚的两阶段删除或把历史清理延后至笔记删除确认后；统一错误码。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-157 | 无 `.doc` 的 legacy 历史仍不做身份校验：手写或遗留的同 id 笔记可读取无关旧历史并恢复覆盖；当前只在 `.doc` 分支校验。 | `src/host/modules/notes/files/history.ts:127-134`、`src/host/modules/notes/files/history.ts:195-199` | 代码审查 | 若要兼容 legacy 无标记历史需明确文档例外，否则扩展身份校验到无 `.doc` 路径。 |
| BUG-158 | EPUB `publish()` 删除旧根时未检查租约；同内容改写若仅亚毫秒 mtime 不同会命中同一版本根（路径截断到毫秒、`sameSource` 比较完整浮点），可能替换正在读取的根。`pruneVersions` 在 `keepRoot` 已消失时会少保留一个版本。 | `src/host/modules/reading/visual/epub/archive.ts:276-292`、`src/host/modules/reading/visual/epub/archive.ts:134-152` | 已复现 | `publish` 前检查 holds 并禁止替换已持有根；`keepRoot` 消失时按实际存在版本数重算保留数量。 |
| BUG-159 | 搜索触发的成员读取瞬时失败会变成硬失败：`books()` 失败被标为不可重试，`hybrid` 丢掉已算字面结果而不是回退，`mode=semantic` 直接报错。 | `src/host/modules/search/semantic.ts:40-43`、`src/host/modules/search/semantic.ts:101-133`、`src/host/modules/search/hybrid.ts:24-27`、`src/host/modules/search/service.ts:190-208` | 代码审查 | 将成员读取失败视为可重试或回退到字面结果，避免一次库读取失败中断搜索。 |
| BUG-160 | 未包装的 PDF 内部异常会泄漏到语义索引错误状态/UI：构建 catch 把 `error.message` 原样存入 `status.error`，前端直接展示，绕过上层脱敏。 | `src/host/modules/search/index-build.ts:104-107`、`src/host/modules/search/index-build.ts:115`、`src/client/modules/privacy/IndexBuildView.ts:20-22` | 代码审查 | 构建状态只暴露已分类错误的安全信息，内部异常保留在日志/cause 中。 |
| BUG-161 | 页数上限提示仍被通用文案覆盖：Host 的 `invalid-pdf` 消息包含具体页数和上限，但客户端按 code 映射为“PDF 参数或页面无效”，用户看不到限制详情。 | `src/host/modules/reading/formats/pdf/index.ts:40`、`src/client/locale/errors.ts:107`、`src/client/locale/errors.ts:220` | 代码审查 | 为页数上限拆分 code 或使用可携带参数的本地化文案。 |
| BUG-162 | 工作区并发测试仍受固定时间窗口影响：`50ms` 等待与存在性检查在慢磁盘/CI 上可能过早判定，删掉队列后测试也可能通过。 | `tests/prompt.test.ts:60-72`、`tests/workspace-skills.test.ts:141-153` | 代码审查 | 使用正确 gate/barrier 或调用顺序 spy，不依赖墙钟。 |
| BUG-163 | 收藏缓存按单个 session 失效时仍递增全局版本，所有其他 session 都会重新查询；瞬时失败会让其他会话的按钮一起消失。 | `src/client/modules/companion/ConversationFavorite.ts:39-44`、`src/client/modules/companion/ConversationFavorite.ts:54-65` | 代码审查 | 使用 per-session 版本或只通知受影响订阅者。 |
| BUG-164 | 扫描版 PDF 跟随进度在超过 1001 页时可能向后跳页：percent 以 0.1% 保存，1500 页 PDF 第 3 页保存后再解析成第 2 页，同书刷新会回退。 | `src/client/modules/sidebar/use-sidebar-reader.ts:156-161`、`src/client/modules/sidebar/navigation.ts:6-19`、`src/client/modules/reader/screen.ts:91` | 已复现 | 进度保留更高精度或直接保存页码；同书刷新避免用精度损失后的 percent 回退当前页。 |
| BUG-165 | TXT/MD 全文哈希带来扫描成本与旧备份歧义：每次扫描仍额外采样 legacy key 且没有扫描期大小上限；旧 TXT/MD 备份遇到首尾采样键相同的多个候选时直接取第一个，可能把进度/笔记/标签恢复到错误书籍。 | `src/host/modules/library/book.ts:73-85`、`src/host/modules/library/book.ts:194-214`、`src/host/modules/backup/restore.ts:57-65` | 代码审查 | 按需计算 legacy key 并设扫描大小上限；legacy 恢复候选不唯一时跳过并报告歧义。 |
| BUG-166 | 测试覆盖缺口：无“主记录改名同时副本留原路径”的迁移测试、无“主记录替换后依赖副本清理”测试、无旧 TXT/MD 采样碰撞恢复测试、无 EPUB 数字 mtime 旧版本请求测试、无 `readFile` 与 `stat` 之间替换测试、无真实 PDF.js 格式异常集成测试；笔记回归未覆盖“读取失败恢复后再写入”，原子 `.doc` 测试也未注入失败。 | `tests/library-index.test.ts`、`tests/backup-settings.test.ts`、`tests/epub-visual-version-safety.test.ts:81-106`、`tests/pdf.test.ts:225-242`、`tests/note-files-regressions.test.ts:59-101` | 代码审查 | 为每类竞态与迁移路径补 barrier/故障注入用例，验证最终持久化状态而不只验证正常分支。 |
