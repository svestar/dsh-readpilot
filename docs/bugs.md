# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-18 首轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，EPUB iframe 入口 URL 的 mtime 版本见 [FTR-010](features/FTR-010-epub-visual.md)。

来源：2026-12-18 对修复提交 `cbc721c..3885d8e` 的第二轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-084 | EPUB 版本目录残缺时无法自愈：`prepareVersion` 已判定 OPF 缺失并重建到 staging，但 `publish` 看到旧目录有 `meta.json` 就丢弃 staging 并返回新 record；随后读取仍报 ENOENT。此前会先删旧目录再重建。 | `src/host/modules/reading/visual/epub/archive.ts:178-202`、`src/host/modules/reading/visual/epub/archive.ts:246-254` | 已复现 | 旧目录不完整时先清理再发布，或校验版本目录完整性后再决定复用；补残缺版本目录的回归测试。 |
| BUG-085 | EPUB 读取没有固定到 `prepare` 校验过的版本：`bookRoot` 读取全局 `activeRoots`，在 `prepare` 之后、实际 `readFile` 之前另一个请求可切换版本，导致读到别的版本或 ENOENT；媒体路由也忽略客户端 `v` 参数，旧版本 URL 无法选取对应目录。 | `src/host/modules/reading/visual/epub/archive.ts:133-135`、`src/host/modules/reading/visual/epub/archive.ts:169-172`、`src/host/modules/reading/visual/epub/document.ts:99-102`、`src/host/modules/reading/visual/epub/asset.ts:19-24`、`src/host/modules/reading/media.ts:75-97` | 已复现 | 让 `prepare` 返回带版本根目录的结果，读取全程使用该根目录；媒体路由校验 `v` 与当前版本一致。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-086 | 语义索引清理仍在 `await rm` 前自增 generation：清理任务进入队列后，等待 `rm` 期间启动的构建会捕获新 generation，清理完成后仍能通过检查并把索引写回；prune 只检查任务开始时的 `activeBooks` 快照。 | `src/host/modules/search/index-store.ts:143-145`、`src/host/modules/search/index-store.ts:214-216`、`src/host/modules/search/index-store.ts:251-253`、`src/host/modules/search/index-store.ts:262-267` | 已复现 | 在删除完成后才失效 generation，或使用 cleanup epoch；prune 在删除循环后再次按活跃构建失效。 |
| BUG-087 | 备份恢复丢弃旧版设置迁移：恢复只接受 `roles.books` 的 `book/default` 与 `memory.mode` 的 `on/off`，旧备份里的 `roles.books: true` 被删除、`memory.mode: "ask"` 被忽略而保留当前模式；加载逻辑本会把它们迁移为 `book` 与 `off`（`false` 等价于跟随全局/默认，删除无碍）。 | `src/host/modules/backup/restore.ts:85-105`、`src/host/modules/companion/settings-store.ts:42-64` | 已复现 | 恢复时先走与加载相同的归一化和迁移逻辑，再写入设置；补旧版备份恢复测试。 |
| BUG-088 | 启动同步 `syncCompanionContexts` 在 `Promise.all` 之后无条件 `setSettings(companion)`；等待期间若设置 RPC 已更新内存和磁盘，会用启动时的旧快照覆盖内存中的新值。 | `src/host/modules/companion/service.ts:202-209`、`src/host/app.ts:57-61` | 已复现 | 去掉无条件回写，或只在读取队列后的最新设置后再同步。 |
| BUG-089 | 整书笔记历史会跨删除/重建泄漏：id 固定为 `book`，历史只按 id 存取；删除后重建的整书笔记仍能看到旧历史，`restoreHistory` 会把旧快照写回新笔记。`restore` 的“同一文档”判断只用 `createdAt`，同一毫秒内删除重建仍会放行。 | `src/host/modules/notes/files/store.ts:134-150`、`src/host/modules/notes/files/store.ts:233-240`、`src/host/modules/notes/files/history.ts:81-83`、`src/host/modules/notes/files/history.ts:129-145` | 已复现 | 历史目录增加文档代次标识或在重建时清理/隔离旧历史；`restore` 不要只依赖时间戳区分文档。 |
| BUG-090 | 阅读格式文件校验失败仍抛普通 `Error`：加密或超大 EPUB、超过页数上限的 PDF、无法解码的 TXT 会经 HTTP 层变成 `500 plugin-error / 插件内部错误`，丢失用户可见原因。 | `src/host/modules/reading/formats.ts:51-86`、`src/host/modules/reading/formats/pdf/index.ts:25`、`src/host/modules/reading/formats/epub/zip.ts:20-49`、`src/host/http.ts:13` | 代码审查 | 将这些文件校验错误改为 `ReaderError` 或带 code 的 `PluginError`，补打开失败用例。 |
| BUG-091 | 其他存储也有读取 I/O 回退并回写的问题：`loadLibraryIndex` 对任何读取错误返回空索引，扫描后可能丢掉 `contentKey`/bookId 关联；`loadCompanionSettings` 对读取错误返回默认值，`updateCompanionSettings` 随后把变更后的默认值写回，可能清空设置。 | `src/host/modules/library/index-store.ts:32-44`、`src/host/modules/companion/settings-store.ts:82-92`、`src/host/modules/companion/settings-store.ts:98-105` | 代码审查 | 与 `library-meta.json` 一致，只对 ENOENT 或损坏 JSON 回退，其他 I/O 错误向上抛。 |
| BUG-092 | PDF 目录识别对非 ASCII/CJK 标题回归：`TOC_TITLE_PATTERN` 只匹配 ASCII 字母和 CJK，俄文、希腊文、韩文、日文假名等编号目录页不再被识别。 | `src/host/modules/reading/formats/pdf/cleanup.ts:55-61` | 已复现 | 判断标题包含非数字字符即可，或使用 Unicode 字母类别，不限定字符集。 |
| BUG-093 | 封面、PDF 页、EPUB iframe 入口、正文图片仍用 mtime 版本 + immutable 长缓存；保留时间戳的替换仍可能命中旧缓存，FTR-001/FTR-009/FTR-010 的“替换后不复用旧图/旧位图”只对 EPUB 资源 URL 成立。 | `src/client/modules/library/BookCard.ts:45`、`src/client/modules/reader/screen.ts:72-73`、`src/client/modules/reader/VisualReader.ts:294`、`src/host/modules/reading/open.ts:126` | 代码审查 | 统一改用内容指纹作为 URL 版本，或收窄文档承诺并记录为已知限制。 |
| BUG-094 | EPUB 单页末章仍到不了章末：`pageFraction(0, 1) = 0`，`chapterPercent` 对只有一个分页的末章返回章节起点比例，保存的 chapterFraction 也是 0；与 FTR-019 的“末页为章末”、FTR-033 的“首页 0、末页 1”在单页章节上冲突（单页同时是首页和末页）。 | `src/client/modules/reader/paging.ts:92-96`、`src/client/modules/reader/paging.ts:204-209` | 代码审查 | 对 `pageCount=1` 定义末页/章末口径，并补单页末章测试。 |
| BUG-095 | 滚动进度仍会在连续滚动时每帧 `setState`：去重只过滤数值未变的情况，正常滚动的每个不同 scrollTop 仍触发整棵阅读器重渲染。 | `src/client/modules/reader/use-reading-progress.ts:29-37` | 代码审查 | 降低进度更新频率，或将进度状态拆出正文渲染路径；补连续滚动性能/渲染次数测试。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-096 | 其他原子写函数的临时文件在 write/rename 失败后仍不清理，可能持续积累 orphan 文件。 | `src/host/lib/card-store.ts:80-84`、`src/host/modules/notes/files/paths.ts:163-166`、`src/host/modules/library/meta-store.ts:142-146`、`src/host/modules/library/workspace-prompt.ts:66-69` | 代码审查 | 统一在 finally 中清理临时文件。 |
| BUG-097 | 面板重新激活或侧栏跟随会话时会再次调用 `open`，Host 仍会执行完整笔记/记忆重建与会话上下文重放；`onBookOpened` 从 `chapter` 移除后，这条路径仍是性能热点。 | `src/host/app.ts:97`、`src/host/modules/reading/open.ts:37`、`src/client/modules/reader/use-reader-sync.ts:55`、`src/client/modules/sidebar/use-sidebar-resource.ts:133` | 代码审查 | 按书节流，或区分真正打开与重新聚焦/侧栏同步。 |
| BUG-098 | 草稿自动应用仍绕过设置队列直接 `loadSettings()` 读磁盘；切换 `autoApplyNotes` 时可能读到旧值。 | `src/host/modules/notes/draft-handlers.ts:58`、`src/host/modules/notes/service.ts:27`、`src/host/app.ts:56` | 代码审查 | 读取设置也走 `updateSettings(current => current)` 或提供队列内读取接口。 |
| BUG-099 | `ConversationFavorite` 的成功绑定缓存不会失效；会话解除绑定或重新绑定后，同一页面内的收藏按钮仍按旧书显示。 | `src/client/modules/companion/ConversationFavorite.ts:13-20`、`src/client/modules/companion/ConversationFavorite.ts:27`、`src/client/modules/companion/ConversationFavorite.ts:42-48` | 代码审查 | 在绑定变更或 session 变化时失效缓存，或使用带版本号的缓存键。 |
| BUG-100 | 语义索引构建在持久化被 generation 跳过时，不增加 `indexed` 也不增加 `skipped`，但 `done` 仍递增；索引构建进度行的计数不再能互相校验。 | `src/host/modules/search/index-build.ts:75-84`、`src/host/modules/search/index-build.ts:91` | 代码审查 | 将被跳过的写入计入 `skipped` 或显式报告取消原因。 |
| BUG-101 | EPUB 版本目录不会被回收：每次内容/时间戳变化都会完整解压一个新版本目录，旧版本永久保留，崩溃后 `.build-*` 也会残留。 | `src/host/modules/reading/visual/epub/archive.ts:171`、`src/host/modules/reading/visual/epub/archive.ts:178-202` | 代码审查 | 增加按书保留最近版本数和启动时清理 `.build-*` 的策略。 |
| BUG-102 | `contentKey` 只采样文件头和尾各 64KB；对大于 128KB 且保留 mtime/size 的 EPUB，中间字节变化不会被发现，版本目录和缓存继续复用旧内容。 | `src/host/modules/library/book.ts:12`、`src/host/modules/library/book.ts:46-59`、`src/host/modules/reading/visual/epub/archive.ts:144` | 代码审查 | 对 EPUB 使用完整内容哈希或更强的内容指纹，或明确该限制。 |
| BUG-103 | 测试与文档覆盖仍有缺口：备份恢复队列测试依赖 `16×5ms` 轮询；memory/role 同步测试的 mock `updateSettings` 只对内存 `current` 应用恒等变更，未模拟队列内读取旧磁盘快照，无法捕获过期快照；EPUB 读取竞态测试只查 `bookRoot` 和文件，未走 `readDocument`/`readAsset`；部分新回归测试没有 FTR 锚点，FTR-019 未列 `tests/reader-restore.test.ts`，FTR-071 将 27 个锚点压进一条无说明 bullet。 | `tests/backup.test.ts:247-254`、`tests/epub-visual.test.ts:263-295`、`tests/reader-restore.test.ts:258`、`tests/reader-restore.test.ts:274`、`tests/reader-restore.test.ts:324`、`docs/features/FTR-019-paged-reading.md:7`、`docs/features/FTR-071-semantic-search.md:38` | 代码审查 | 改用 barrier/计数器；补读取路径竞态和真实队列同步测试；把新增验收行为锚定到 FTR 并补回可观察结果说明。 |
