# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-18 前两轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，非 EPUB 首尾采样内容指纹与保留时间戳替换的 PDF 缓存限制见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)。

来源：2026-12-18 对修复提交 `3430e75..6fecc8c` 的第三轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-104 | EPUB 版本目录可能写入与 `sourceKey` 不匹配的内容：先按旧快照计算版本路径，随后重新读取文件解压并按旧快照写 `meta.json`；文件在此期间变化时旧版本目录会装入新内容，之后带版本参数的读取按 `sourceKey` 命中它并返回错误版本。 | `src/host/modules/reading/visual/epub/archive.ts:82-91`、`src/host/modules/reading/visual/epub/archive.ts:209-228`、`src/host/modules/reading/visual/epub/archive.ts:231-259`、`src/host/modules/reading/visual/epub/archive.ts:116-135` | 已复现 | 从同一份缓冲区计算哈希并解压，或在发布前校验文件仍属于同一快照，不一致时拒绝发布。 |
| BUG-105 | EPUB 的 `contentKey` 算法从首尾采样改为全量哈希，但没有迁移或版本化：旧备份恢复按 `contentKey` 匹配（`restore.ts`）和索引重命名恢复（`index-store.ts`）会失配，导致批注、进度、标签被跳过或生成新 `bookId` 孤立旧数据；`BACKUP_VERSION`、`LIBRARY_INDEX_VERSION` 未变化。 | `src/host/modules/library/book.ts:46-60`、`src/host/modules/backup/restore.ts:41-52`、`src/host/modules/library/index-store.ts:95-100` | 代码审查 | 版本化内容指纹算法并提供旧键回退/迁移，或至少同步提升备份与索引版本并写迁移说明。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-106 | 文本解析缓存只按 `mtimeMs` 和 `size` 判断新鲜度，不比较 `contentKey`；同大小、同时间戳但内容不同的替换会更新书库身份，却继续使用旧章节给 `open`、`chapter` 和搜索索引。 | `src/host/modules/reading/parse.ts:26-33` | 已复现 | 在书缓存中保存并比较 `contentKey`，或提升解析缓存版本并同步失效。 |
| BUG-107 | 语义索引构建器持有启动时的书目快照，清理只在删除时失效当前活跃构建；构建器稍后处理已被 prune/delete 移除的书时会新建并写回该书的索引。 | `src/host/modules/search/index-build.ts:58-92`、`src/host/modules/search/index-store.ts:272-296` | 已复现 | 逐书构建前重新校验书目成员关系，或提供取消构建器的清理路径；增加目录移除期间构建的用例。 |
| BUG-108 | 侧栏详情缓存冻结旧 `progress`：复用主阅读器或上次的 `BookDetail` 时仍带旧百分比，扫描版 PDF 跟随会话会按旧页打开，侧栏翻页后会把旧页写回并覆盖主阅读器的新进度。 | `src/client/modules/sidebar/use-sidebar-resource.ts:41-52`、`src/client/modules/sidebar/use-sidebar-resource.ts:103-110`、`src/client/modules/sidebar/use-sidebar-resource.ts:150-170` | 代码审查 | 缓存静态详情，实时进度始终取最新快照；或在复用时刷新 `detail.progress`。 |
| BUG-109 | 单页章节的 `pageFraction(0, 1) = 1` 泄漏到未测量状态与位置锚点：EPUB 原版 iframe 尚未测量时 `epubPage=0/epubPageCount=1`，章节切换可能先保存章末或 100%；该值作为锚点在切换排版后新增分页时会跳到最后一页。 | `src/client/modules/reader/paging.ts:91-96`、`src/client/modules/reader/use-epub-paging.ts:82-84`、`src/client/modules/reader/use-epub-paging.ts:166-173`、`src/client/modules/reader/use-reading-progress.ts:185-198`、`src/client/modules/reader/use-reader-view.ts:234-257` | 代码审查 | 区分“已测量单页章末”与“尚未测量”，位置锚点使用独立于进度百分比的口径。 |
| BUG-110 | 阅读格式校验错误仍有两类未码化：损坏的 EPUB 压缩条目在 `entry.async('string')` 抛原生 JSZip `Error`；损坏或密码 PDF 的 `loadingTask.promise`、元数据或页面解析抛 `InvalidPDFException`/`PasswordException`，经 HTTP 变成 `500 plugin-error`。 | `src/host/modules/reading/formats/epub/zip.ts:48-57`、`src/host/modules/reading/formats/pdf/index.ts:24-40` | 已复现 | 将条目解压与 PDF 加载/读取异常包装为 `ReaderError('invalid-epub'/'invalid-pdf')`，补损坏条目、损坏 PDF、密码 PDF 用例。 |
| BUG-111 | EPUB 读租约仍未覆盖 `prepare` 到 `acquire` 的窗口：`prepare` 返回后另一个请求的 `pruneVersions` 可删除已准备版本；prune 在收集候选时检查 `isHeld`，真正 `rm` 时不再复查，三版本并发时读准备的版本会报 ENOENT。 | `src/host/modules/reading/visual/epub/document.ts:103-104`、`src/host/modules/reading/visual/epub/asset.ts:23-24`、`src/host/modules/reading/visual/epub/asset.ts:52-53`、`src/host/modules/reading/visual/epub/archive.ts:157-172` | 已复现 | 在 `prepare` 内取得租约并随结果返回，或在删除前再次检查持有计数。 |
| BUG-112 | 历史记录 `.doc` 读取的非 ENOENT 错误被当成“未绑定”：读取失败会隐藏历史，下一次写入会 `rm` 整个历史目录；旧笔记在历史绑定到另一文档时反而可能读到该文档的历史。 | `src/host/modules/notes/files/history.ts:34-46`、`src/host/modules/notes/files/history.ts:93-94` | 已复现 | 只把 ENOENT 视为无标记，其它 I/O 错误向上抛；为绑定读取补权限错误用例。 |
| BUG-113 | 带版本参数的 immutable URL 仍可被回退内容填充：请求版本已回收时 `prepare` 回退当前版本但响应仍带一年 immutable 缓存；封面和 PDF 页路由完全忽略 `v`，旧 URL 可长期缓存不匹配内容。 | `src/host/modules/reading/media.ts:5`、`src/host/modules/reading/media.ts:53-74`、`src/host/modules/reading/visual/epub/archive.ts:183-186` | 代码审查 | 回退响应关闭 immutable 缓存或返回 404/410；封面与 PDF 路由校验并固定版本。 |
| BUG-114 | EPUB 版本目录生命周期仍有多个边缘问题：失败的重建也会留下已发布版本目录；每次成功 `prepare` 都 O(spine) 校验全部保留版本与 spine 文件；`cleanupAllBuilds`/`holds`/`ACTIVE_STAGING` 只在单进程内安全；`readCompleteMeta` 捕获所有 I/O 异常，可能把瞬时 EACCES 当不完整后删除有效目录；`archive.bookRoot` 只剩测试使用。 | `src/host/modules/reading/visual/epub/archive.ts:93-114`、`src/host/modules/reading/visual/epub/archive.ts:137-173`、`src/host/modules/reading/visual/epub/archive.ts:175-204` | 代码审查 | 限制重试发布数量；缓存完整性结果；只对 ENOENT/结构损坏判不完整；明确多进程安全边界并移除无用 API。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-115 | 语义清理的失效动作放在 `rm` 之后但没有 `finally`：Windows EBUSY/EPERM 或 prune 的 `readdir` 早退会跳过 generation 失效，旧构建仍可写回。 | `src/host/modules/search/index-store.ts:217-221`、`src/host/modules/search/index-store.ts:252-260`、`src/host/modules/search/index-store.ts:274-294` | 代码审查 | 在 finally 中执行失效与 pruned 的收尾扫描。 |
| BUG-116 | 语义构建器失败路径计数不闭合：`EmbeddingError` 时 `done` 不递增，与 FTR-071 声称的 `indexed+skipped+failed=done` 不一致。 | `src/host/modules/search/index-build.ts:87-92` | 已复现 | 调整失败路径计数或修正文档不变量，并补失败/取消计数测试。 |
| BUG-117 | `loadCompanionSettings` 在 ENOENT 时直接返回 `DEFAULT_COMPANION_SETTINGS` 的嵌套对象，未来原地修改会污染模块默认值。 | `src/host/modules/companion/settings-store.ts:122-127` | 代码审查 | 返回深拷贝或每次重建默认结构。 |
| BUG-118 | `workspace-skills` 的原子写仍未在 finally 清理临时文件，也未串行化；与 `workspace-prompt` 一样使用非随机的 `${path}.${process.pid}.tmp`，同一文件并发同步会互相覆盖临时文件或导致 rename ENOENT。 | `src/host/modules/library/workspace-skills.ts:55-59`、`src/host/modules/library/workspace-prompt.ts:40-47` | 代码审查 | 使用随机临时名、finally 清理，并把两处同步写入放入同一队列。 |
| BUG-119 | 侧栏在章节/TOC 切换时可能丢失进度写回：`userMovedRef` 在首次渲染被消费并安排定时器，随后章节或布局变化清理定时器，最终状态不再写入。 | `src/client/modules/sidebar/use-sidebar-progress.ts:112-133`、`src/client/modules/sidebar/use-sidebar-reader.ts:323-324` | 代码审查 | 以目标章节/布局 token 保留待写进度，稳定后统一提交。 |
| BUG-120 | `ConversationFavorite` 只合并并发请求、不保留跨挂载缓存：长对话每条操作行各发一次 `sessionBook`；按钮挂载期间会话改绑也不会刷新状态。 | `src/client/modules/companion/ConversationFavorite.ts:13-29`、`src/client/modules/companion/ConversationFavorite.ts:37-44` | 代码审查 | 使用会话绑定版本或订阅变更失效缓存，并避免每行重复查询。 |
| BUG-121 | 删除笔记后历史目录不会回收；`docId` 只在用户可编辑的 front-matter 中，外部编辑器剥离该字段后笔记会被视为 legacy，下一次写入会隐藏并删除已绑定的历史。 | `src/host/modules/notes/files/store.ts:211-224`、`src/host/modules/notes/files/paths.ts:183`、`src/host/modules/notes/files/history.ts:43-46`、`src/host/modules/notes/files/history.ts:93-94` | 代码审查 | 删除笔记时清理对应历史目录；从 `.doc` 反向恢复标记而不是直接丢弃历史。 |
| BUG-122 | 测试覆盖仍有缺口：启动同步测试删除 `await updateSettings(current => current)` 后仍会通过；侧栏缓存测试未覆盖主阅读器 detail 复用和扫描版 PDF 旧进度；EPUB 版本测试已覆盖两版保留与三版本顺序准备下的持租约保护，但未覆盖 prepare→acquire 窗口、prune 删除前复查、目录内容错配与指纹算法迁移；损坏 EPUB 条目、损坏/加密 PDF、`invalid-text` 替换字符和控制字符分支缺少回归。 | `tests/reader-context.test.ts:356-393`、`tests/sidebar-reader.test.ts:217`、`tests/epub-visual-versions.test.ts:256-290`、`tests/epub.test.ts:223-243`、`tests/formats.test.ts:73-88` | 代码审查 | 用记录调用/barrier 固定队列顺序，补缓存、版本竞态、错误包装与文本编码边界用例。 |
| BUG-123 | 文档与实现仍有偏差：FTR-085 代码字段未列 `use-reader-sync.ts`（`refreshFromHost` 所在，侧栏复用行为另见 FTR-035）；FTR-033 的“尺寸变化即重算”会被 rAF 合并；FTR-071 的计数不变量在 `EmbeddingError` 失败路径不成立；FTR-006 的“非法 OPF”承诺大于仅检查根节点的实现。 | `docs/features/FTR-085-open-path-slim.md:6`、`docs/features/FTR-033-reading-anchor.md:31`、`docs/features/FTR-071-semantic-search.md:23`、`docs/features/FTR-006-epub.md` | 已确认 | 同步文档字段与约束，或补齐对应实现。 |
