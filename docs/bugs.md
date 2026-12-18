# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计确认的条目已修复或移出；分页跳转的块内偏移精度已记录为 [FTR-026](features/FTR-026-chat-jump.md) 的已知限制。

来源：2026-12-18 对修复提交 `238f26b..3b32d8f` 的复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-058 | HTTP 与媒体路由只把 `PluginError` 当业务错误，其他领域错误统一变成 500 `plugin-error` 或“插件内部错误”：`NoteFileError`、笔记校验和 PDF 参数校验的普通 `Error` 会丢失原有 code 和 message，客户端无法本地化。 | `src/host/http.ts:12-32`、`src/host/modules/reading/media.ts:7-41`、`src/host/modules/notes/files/paths.ts:25`、`src/host/modules/notes/export-service.ts:32-37`、`src/host/modules/reading/visual/pdf.ts:75-80` | 已复现 | 领域错误统一继承 `PluginError`，或在 HTTP/media 边界把带稳定 code 的业务错误转换为 `ReaderError`；保留内部异常脱敏，补 `NoteFileError`、PDF 参数和校验 Error 用例。 |
| BUG-059 | PDF 目录页正则修正后过宽，匹配 `2024 12 3456` 这类数字表格行；5 行即可让整页被判为目录并在解析时跳过，正文丢内容。 | `src/host/modules/reading/formats/pdf/cleanup.ts:58-59`、`src/host/modules/reading/formats/pdf/index.ts:49-52` | 已复现 | 收紧编号、标题和页码判定（如要求标题非纯数字或结合点线/编号层级），补数字表格页不被跳过的负向测试。 |
| BUG-060 | 整书笔记恢复仍会覆盖新建的整书笔记：`book.md` 的 id 固定为 `book`，`restore` 只比较 id 不比较占用者版本；删除后重建再撤销会用旧内容覆盖新笔记且不保留历史。 | `src/host/modules/notes/files/store.ts:227-240`、`src/host/modules/notes/files/paths.ts:143-147` | 已复现 | 恢复时检查是否已有同 id 或同文件名但不同文档；无历史保留的覆盖必须拒绝，并补整书笔记回归测试。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-061 | EPUB 原版 `prepare` 只按 `bookId` 去重，不区分源文件版本。v1 解压进行中替换为 v2 时，新请求复用 v1 promise，返回旧内容却配上 v2 mtime URL，被 `immutable` 长缓存；prepare 与读取之间也仍有目录删除竞态。 | `src/host/modules/reading/visual/epub/archive.ts:121-129`、`src/host/modules/reading/visual/epub/archive.ts:146-148`、`src/host/modules/reading/assets.ts:112-115` | 已复现 | pending 按 `bookId` 加 mtime、size 或源文件标识区分，返回前再次校验版本；读取与重建用租约或原子目录切换。 |
| BUG-062 | 并发删除同一组主记录和副本时，books 快照、用户数据检查和文件删除都在队列外，两个请求可能各删一个文件并留下指向不存在文件的 LibraryIndex 记录。 | `src/host/modules/library/duplicate.ts:63-107` | 已复现 | 整组删除（读索引、选目标、检查数据、删文件、写索引）在 `library-index` 队列内串行，或删除后重新校验；补并发删除测试。 |
| BUG-063 | `refreshCompanionContexts` 先抓取 readings 旧快照再排队 apply；live `setCompanionContext` 被 `librarySettings()` 阻塞时，刷新会把旧书、旧章节快照排在其后，覆盖新位置。 | `src/host/modules/companion/service.ts:241-259`、`src/host/modules/companion/reading-context.ts:67-96` | 已复现 | apply 内重新读取最新 reading，或用 `updatedAt`、修订号比较并拒绝陈旧快照；刷新只更新仍需刷新的会话。 |
| BUG-064 | 语义索引清理在入队前自增 generation，清理、删除与清空之间启动的构建能观察到新 generation 并在 `rm` 后写回；prune 只无效化目录中已有索引，进行中的书不会被取消；构建因 generation 跳过写入时仍增加 `status.indexed`。 | `src/host/modules/search/index-store.ts:139-142`、`src/host/modules/search/index-store.ts:181-193`、`src/host/modules/search/index-store.ts:224-255`、`src/host/modules/search/index-build.ts:65-82` | 已复现 | 无效化与删除放在同一队列内执行，或使用清理 epoch；prune 按目标书目补齐失效；生成被跳过时不计数。 |
| BUG-065 | `onBookOpened` 同时挂在 open 与 chapter 入口，开书执行两次；每次翻章也重建所有笔记、记忆上下文并逐个重放会话上下文，阻塞章节响应。 | `src/host/app.ts:94-98`、`src/host/modules/reading/open.ts:27-38`、`src/host/modules/companion/service.ts:241-259` | 已复现 | 只在真正打开书时刷新，或按书节流并后台刷新；避免在每次 chapter 调用上同步重建。 |
| BUG-066 | EPUB 原版双页布局仍没有文本分页器的末尾空栏处理；总栏数为奇数时最后一页 `scrollLeft` 被浏览器夹到 `maxLeft`，重复显示上一栏。 | `src/client/modules/reader/use-epub-paging.ts:34-47`、`src/client/modules/reader/use-epub-paging.ts:259-278`、`src/client/modules/reader/ReaderBodyView.ts:309-318` | 代码审查 | 在 iframe 测量中同样扣减尾部空栏并给文档补空栏，或把末页滚动改为可到达的起始栏；补 EPUB 原版双页奇数栏测试。 |
| BUG-067 | `library-meta.json` 读取仍捕获所有错误并返回空映射；瞬时 EACCES、EBUSY 等读取失败后，下一次写入会以空结果覆盖 tags、status、rating。 | `src/host/modules/library/meta-store.ts:112-123`、`src/host/modules/library/meta-store.ts:125-166` | 代码审查 | 只在 ENOENT 或 JSON 损坏时回退，其它 I/O 错误向上抛；不要在错误回退结果上重建写入。 |
| BUG-068 | 笔记恢复只按目标文件名查占用；旧文件名空闲但同 id 的文件已存在（标题重命名后撤销）时，会写出两个同 id 笔记。 | `src/host/modules/notes/files/store.ts:227-240` | 代码审查 | 按 id 和 fileName 双向检查占用，拒绝或先合并。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-069 | 翻译缓存清空后，进行中的翻译完成后仍会调用 `cache.set` 并写回；“清空后旧写入不会复活”只在 `set` 已入队时成立。 | `src/host/modules/translation/store.ts:73-99`、`src/host/modules/translation/service.ts:132-154`、`src/host/modules/translation/service.ts:224-227` | 代码审查 | 清空时记录 epoch 或失效进行中请求；`set` 在提交前校验 epoch。 |
| BUG-070 | 伴读设置写队列仍被绕过：备份恢复直接读写 `companion.json`、`library-meta.json`；memory/role 存在队列外 `setSettings(await loadSettings())`，旧读取可能覆盖新内存状态。 | `src/host/modules/backup/restore.ts:52-107`、`src/host/modules/memory/handlers.ts:134`、`src/host/modules/memory/handlers.ts:200`、`src/host/modules/role/handlers.ts:53-54` | 代码审查 | 所有设置读写走同一队列；内存同步只由队列结果更新，备份恢复也使用 update 路径。 |
| BUG-071 | EPUB 原版保存 fraction 用 `pageFraction`（末页为 1），显示 percent 用 `chapterPercent(..., page, count)`（末页为 `(count-1)/count`），末页显示不是章末，整书百分比可能到不了 100%。 | `src/client/modules/reader/use-reading-progress.ts:122-135`、`src/client/modules/sidebar/use-sidebar-progress.ts:74` | 代码审查 | 显示和保存统一使用同一页比例换算，补末页与整书边界测试。 |
| BUG-072 | `reader_bookmark` 透传的 `chapterOffset`（来自其 `offset` 参数）校验只拒绝大于章节长度的值；-1、1.5 等非法值不在整数分支内，落入 blockIndex 0、offset 0 被静默接受。 | `src/host/modules/notes/tool-service.ts:168-190`、`src/host/modules/notes/tools.ts:77` | 已复现 | 只要提供了 `chapterOffset`/`offset` 就要求非负整数；非法返回 `invalid-note`，不静默回退。 |
| BUG-073 | `reader_note` 的 `offset` 参数描述为章节字符偏移，但带 `blockIndex` 时实现按块内偏移并做块长度校验；模型按 schema 调用会被拒绝。 | `src/host/modules/notes/tools.ts:24-25`、`src/host/modules/notes/tool-service.ts:189-201` | 代码审查 | 明确两套参数语义或统一为章节 offset，同步 schema、文档和测试。 |
| BUG-074 | `lookupBook` 去掉失败缓存后不再缓存进行中 promise；同会话 N 条回答同时挂载会并发发出 N 次 `sessionBook`。 | `src/client/modules/companion/ConversationFavorite.ts:13-28`、`src/client/modules/companion/ConversationFavorite.ts:36-43` | 代码审查 | 缓存 in-flight promise，失败或 null 时删除，兼顾去重与失败重试。 |
| BUG-075 | `useScrollFraction` 每个 rAF 都 setState，滚动会带动整个阅读器重渲染；只监听 scroll，resize 或图片加载改变 scrollHeight 后进度在下次滚动前保持旧值。 | `src/client/modules/reader/use-reading-progress.ts:18-56` | 代码审查 | 节流或把进度拆到不触发正文重渲染的状态；监听容器尺寸或 scrollHeight 变化。 |
| BUG-076 | `writeJson` 的随机临时文件在 write 或 rename 重试失败后不会删除，失败会累积 orphan 临时文件。 | `src/host/lib/fs-json.ts:32-44` | 代码审查 | 在 finally 中清理临时文件。 |
| BUG-077 | `NotesServiceOptions.setSettings` 在 notes 服务内已无读取点，仍作为必填依赖传递。 | `src/host/modules/notes/service.ts:27`、`src/host/app.ts:112` | 代码审查 | 移除该依赖或确认仍有使用点。 |
| BUG-078 | `use-epub-paging` 的 selectChapter 失败回调没有请求或章节校验；慢请求失败时可能用旧 previousPage 覆盖用户已切换后的新章节状态。 | `src/client/modules/reader/use-epub-paging.ts:191-205` | 代码审查 | 像文本分页器一样用 pending token 校验当前请求。 |
| BUG-079 | FTR-038 接口表职责列被截成单字“读、生、写、补、验、裁、发、侧”，文档信息缺失。 | `docs/features/FTR-038-reading-perception.md:19-26` | 已确认 | 恢复职责列完整描述或删除该列。 |
| BUG-080 | `reader_context` 描述仍引导调用 `reader_open` 获取完整目录，但 `reader_open` 实现固定最多 200 章并带 `tocTruncated`，201 章之后的目录无法通过该工具发现。 | `src/host/modules/reading/tools.ts:37`、`src/host/modules/reading/tool-service.ts:75-86` | 代码审查 | 更新工具描述或增加按需分页、目录续查能力。 |
| BUG-081 | 封面媒体路由把所有错误（含内部渲染或 I/O 异常）统一映射为 404，与 FTR-058 的媒体业务错误 400、内部错误 500 契约不符，也掩盖故障。 | `src/host/modules/reading/media.ts:46-53` | 代码审查 | 按 `PluginError` 与内部错误分别映射，或明确记录封面错误策略。 |
| BUG-082 | 新增测试存在覆盖缺口：library-index 并发测试依赖 250ms sleep；EPUB 并发 prepare 测试不验证只重建一次也不覆盖读取竞态；整书笔记恢复、`restoreHistory` 并发、生产资产路由 mtime 版本装配未覆盖。 | `tests/library-index.test.ts:129-157`、`tests/epub-visual.test.ts:116-180`、`tests/epub-visual.test.ts:200-227`、`tests/note-files.test.ts:147-161` | 代码审查 | 改用 barrier 或 spy 断言并发次数；补整书恢复、历史恢复并发、`createReadingAssets` 版本参数和 EPUB 读取竞态测试。 |
| BUG-083 | FTR-010 声称书替换后不复用旧缓存，但资源 URL 版本来自文件 mtime，归档缓存按 mtime 加 size；若替换保留时间戳（复制或同步工具），客户端 URL 不变，1 年 `immutable` 缓存仍可能返回旧资源。 | `docs/features/FTR-010-epub-visual.md:11`、`src/host/modules/reading/assets.ts:114`、`src/host/modules/reading/visual/epub/archive.ts:138` | 代码审查 | 改用内容哈希或版本标识做 URL 版本，或明确该限制并更新 FTR。 |
