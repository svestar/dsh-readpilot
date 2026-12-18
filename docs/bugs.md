# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

来源：2026-12-17 代码审计。标注“已复现”的条目有定向复现，其余为代码静态审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-004 | EPUB 原版 Host 改写出的 CSS、图片和章节链接不带 mtime 版本，媒体路由为 `immutable`；同路径替换书后仍加载旧资源。 | `src/host/modules/reading/assets.ts:112-113`、`src/host/modules/reading/visual/epub/document.ts:15-40`、`src/host/modules/reading/media.ts:66-90` | 代码审查 | 把书文件 mtime 加入 assetBase/docBase 生成的 URL，与 FTR-010 对齐。 |
| BUG-006 | EPUB 的 `srcset` 只要出现任意 `data:` 就原样保留，混入的远程 URL 不会被清掉，相对地址也不会改写。 | `src/host/modules/reading/visual/epub/document.ts:42-50` | 代码审查 | 逐个 candidate 清洗，仅保留本地或纯 `data:` 候选。 |
| BUG-008 | `library-meta.json` 中任一 status 值非法会让 `readStatus` 抛错，整个读取回退为空；下一次写入会清空全部 tags/rating。 | `src/host/modules/library/meta-store.ts:74-82`、`src/host/modules/library/meta-store.ts:103-113` | 代码审查 | 逐条 try/catch，映射独立容错，与 FTR-027 对齐。 |
| BUG-019 | 伴读设置 load、merge、save 未串行化，多个 RPC 并发会丢字段；`writeJson` 使用固定临时文件名，同路径并发写会冲突，也影响解析缓存和 `.book.json`。 | `src/host/app.ts:57-60`、`src/host/lib/fs-json.ts:28-30`、`src/host/modules/notes/context-service.ts:72`、`src/host/modules/reading/parse.ts:21-47` | 代码审查 | 设置写入走 `enqueueWrite`；临时文件名加随机后缀。 |
| BUG-021 | 长笔记同名并发 create 会同时通过 `exists` 检查写同一路径；删除后新建同名笔记再撤销删除会覆盖新笔记；同 `baseHash` 并发写缺少串行化。 | `src/host/modules/notes/files/store.ts:129-153`、`src/host/modules/notes/files/store.ts:155-194`、`src/host/modules/notes/files/store.ts:210-226` | 代码审查 | 按书或笔记串行化，restore 检查路径占用，创建使用原子命名。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-003 | `reader_digest` 每章保底 80 字符，章节多时总长超过 `maxChars`；实测 `maxChars=500`、30 章返回 2400 字符。 | `src/host/modules/reading/digest.ts:113-115`、`src/host/modules/reading/tools.ts:26` | 已复现 | 在总预算内分配；保底不可突破总上限，并补超预算回归测试。 |
| BUG-005 | PDF 目录页检测正则被双重转义，`1.2 Title 12` 这类编号目录页不被识别。 | `src/host/modules/reading/formats/pdf/cleanup.ts:59` | 已复现 | 修正为单反斜杠的数字正则并补目录页测试。 |
| BUG-007 | EPUB 原版缓存重建没有按书串行或原子切换，并发请求可能同时 `rm` 和解压，读文件的请求报 `ENOENT`。 | `src/host/modules/reading/visual/epub/archive.ts:116-172` | 代码审查 | 按 `bookId` 复用 in-flight promise 或加锁，完成后原子切换目录。 |
| BUG-009 | `reader_note` 的 list 未返回 `recentActions`，与工具描述和 FTR-044 不符，Agent 看不到撤销状态。 | `src/host/modules/notes/tool-service.ts:53-63`、`src/host/modules/notes/tools.ts:17` | 代码审查 | 调用 `recentActionSummary` 并把结果附加到 list 返回。 |
| BUG-010 | `reader_open` 的目录截断到 200 条，导航和选区工具复用同一结果，201 章以后无法定位章节。 | `src/host/modules/reading/tool-service.ts:79`、`src/host/modules/tools/ports-factory.ts:59` | 代码审查 | 为工具解析章节提供完整目录或按需分页，不受展示截断影响。 |
| BUG-011 | `companionContext` 并发写入没有序列或版本守卫，旧请求可能覆盖新书和新章节的位置。 | `src/host/modules/companion/reading-context.ts:27-44` | 代码审查 | 按 session 串行化写入或增加版本比较。 |
| BUG-012 | `renderPrompt` 链式替换会让用户内容中的 `{{notes}}` 等被二次展开，笔记内容可能进入选区提示。 | `src/shared/prompt-render.ts:8-12` | 已复现 | 改为单次扫描替换占位符。 |
| BUG-013 | 备份恢复处于确认状态时，导出备份或选择目录改变路径不会重置 `confirming`，一次点击即可恢复新目标。 | `src/client/modules/library/panels.ts:51-65`、`src/client/modules/library/panels.ts:105-132` | 代码审查 | 任何路径变更都重置确认状态。 |
| BUG-020 | 翻译缓存的 `load` 返回共享对象引用，`clear` 重新赋值后旧 `set` 仍持有旧对象并排队写回，缓存清理可能失效。 | `src/host/modules/translation/store.ts:38-81` | 代码审查 | 缓存状态全部在写队列内读写，清空后使旧写入失效。 |
| BUG-022 | 库扫描 `invalidate` 只清缓存引用，旧扫描 promise 仍会写回 `scanCache` 和 `LibraryIndex`，没有 generation 校验。 | `src/host/modules/library/scan.ts:32-35`、`src/host/modules/library/scan.ts:74-87` | 代码审查 | 引入 generation 并在提交前比对。 |
| BUG-027 | 记忆 append 是读改写且卡片存储没有串行化，并发 append 会丢一个更新。 | `src/host/modules/memory/handlers.ts:241-251`、`src/host/lib/card-store.ts:135-150` | 代码审查 | 按卡片串行化写入。 |
| BUG-028 | 重新打开同一本书且会话已有阅读记录时，`bookChanged=false` 不会重建 notes/memory 上下文；外部改笔记后提示仍注入旧内容，重建也没有等待结果。 | `src/host/modules/companion/reading-context.ts:51-66` | 代码审查 | 打开书或更新上下文时按需刷新并等待完成。 |
| BUG-029 | 语义索引只校验 `model` 和 `contentKey`，不含 endpoint 或 Provider 配置；切换 Provider 但同名模型并重新同意后会复用旧向量空间。 | `src/host/modules/search/index-store.ts:71-75`、`src/host/modules/search/index-store.ts:95-99`、`src/host/modules/search/index-build.ts:69-74` | 代码审查 | 索引元数据记录配置指纹，变化时重建。 |
| BUG-030 | 重复副本删除和扫描共用 LibraryIndex，但删除的读取在队列外；并发时旧扫描可写回旧索引，导致剩余书指向已删除的 bookId。 | `src/host/modules/library/duplicate.ts:70-98`、`src/host/modules/library/scan.ts:74-87` | 代码审查 | 把读改写整体放入同一库索引队列，提交前重读。 |
| BUG-031 | 语义索引删除和清空直接 `rm`，而构建写入走 `enqueueWrite`；进行中的构建可能在清理后重新写回索引。 | `src/host/modules/search/index-store.ts:149-160`、`src/host/modules/search/index-store.ts:188-192` | 代码审查 | 删除也走同一队列，或加失效版本。 |
| BUG-032 | PDF 视觉渲染器在加载或裁剪文档时直接 `destroy` 旧 loadingTask，未检查是否有进行中的 render；并发请求可能让渲染报错。 | `src/host/modules/reading/visual/pdf.ts:110-121`、`src/host/modules/reading/visual/pdf.ts:143-146`、`src/host/modules/reading/visual/pdf.ts:202-207` | 代码审查 | 引用计数或忙碌标记，等渲染完成再销毁。 |
| BUG-042 | HTTP 层把所有异常统一映射为 400，并把原始 `message` 回显给客户端；内部 I/O 错误会泄露路径等信息。 | `src/host/http.ts:12-21`、`src/host/http.ts:58` | 代码审查 | 区分 4xx 与 5xx，内部异常只返回通用消息。 |
| BUG-045 | 同一毫秒的笔记历史快照按随机后缀排序，撤销或恢复可能选错版本。 | `src/host/modules/notes/files/history.ts:49-63`、`src/host/modules/notes/files/history.ts:101-105` | 代码审查 | 使用单调递增快照时间戳，类似卡片存储。 |
| BUG-057 | EPUB 原版资源解析遇非法百分号转义时 `decodeURIComponent` 抛错，单个坏链接会导致整本视觉阅读失败。 | `src/host/modules/reading/visual/epub/xml.ts:25` | 代码审查 | 捕获非法转义并回退到原始路径，与文本解析一致。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-023 | 会话列表在切书且聊天面板保持打开、后台 gate 未通过时不会清空，上一本书的会话会残留；刷新失败也保留旧数组。 | `src/client/modules/companion/use-companion-sessions.ts:84-105` | 代码审查 | book 或 chatOpen 变化即清空或标记失效，失败时清空。 |
| BUG-033 | `DraftNotice` 同一批多个未见草稿只弹出第一个，却把所有 id 都标记为已读。 | `src/client/modules/notes/DraftNotice.ts:24-27` | 代码审查 | 只标记实际展示过的草稿，或依次展示。 |
| BUG-034 | 对话收藏按钮会永久缓存 `sessionBook` 失败和未绑定结果，之后成功绑定也不会恢复显示。 | `src/client/modules/companion/ConversationFavorite.ts:13-23`、`src/client/modules/companion/ConversationFavorite.ts:31-38` | 代码审查 | 只缓存成功结果，或提供失效重试。 |
| BUG-035 | 长笔记列表去重只比较 id、title、updatedAt，忽略 size 和 hash，外部编辑正文后列表元数据可能保持旧值。 | `src/client/modules/notes/use-long-notes.ts:53-60` | 代码审查 | 比较字段纳入 size 和 hash。 |
| BUG-036 | 窗口重新聚焦会调用 open 并重置历史面板，用户切到其他应用再回来时正在查看的历史被关闭。 | `src/client/modules/notes/use-long-notes.ts:170`、`src/client/modules/notes/use-long-notes.ts:178-186` | 代码审查 | 刷新时保留历史展开状态。 |
| BUG-037 | 历史请求没有当前笔记校验或请求 token，切换笔记后旧响应可覆盖新笔记的历史列表。 | `src/client/modules/notes/use-long-note-actions.ts:59-71` | 代码审查 | 记录请求序号和笔记 id，返回时比对。 |
| BUG-038 | 撤销动作的 rejection 未处理，离线或 Host 拒绝时产生未处理的 Promise rejection，且界面无反馈。 | `src/client/modules/common/feedback.ts:111-118`、`src/client/modules/notes/note-feedback.ts:32-39`、`src/client/modules/notes/note-feedback.ts:53-72` | 代码审查 | 在撤销路径 catch 并展示失败提示。 |
| BUG-039 | 多个 Host 错误码缺少中文或英文映射，例如 `error.no-extractable-text`、`error.invalid-role`、`error.action-not-found`、`error.translation-cancelled` 等；英文界面可能显示中文消息。 | `src/client/locale/errors.ts`、`src/host/modules/reading/open.ts:62`、`src/host/modules/role/handlers.ts:103`、`src/host/modules/actions/service.ts:113` | 代码审查 | 补齐所有 Host 错误码的本地化映射，并加覆盖测试。 |
| BUG-040 | 焦点在按钮上时，空格和方向键被阅读器快捷键拦截，按钮的原生激活被 `preventDefault`。 | `src/client/modules/reader/shortcuts.ts:59-79`、`src/client/modules/reader/use-reader-shortcuts.ts:80-120` | 代码审查 | 排除 button、summary、链接等可交互目标，或仅在阅读容器内生效。 |
| BUG-041 | Markdown 围栏闭合不区分标记字符，反引号代码块遇到 `~~~` 行会提前结束。 | `src/shared/markdown.ts:65-66` | 代码审查 | 使用与开启围栏相同且长度不短的标记闭合。 |
| BUG-043 | 760px 媒体查询的括号位置错误，后面的移动端样式在所有宽度生效，并有额外 `}`。 | `src/client/styles/panel.ts:48` | 代码审查 | 修正媒体查询范围。 |
| BUG-044 | Windows 保留名带扩展名时漏判，`CON.txt` 等不会被替换。 | `src/host/modules/notes/files/paths.ts:23`、`src/host/modules/notes/files/paths.ts:81-90` | 代码审查 | 取第一个点前的 stem 做保留名判断。 |
| BUG-046 | `reader_note` 接受越界的 `blockIndex` 和 `offset`，不校验块是否存在及偏移范围。 | `src/host/modules/notes/tool-service.ts:179-183` | 代码审查 | 对 blockIndex 和 offset 做范围校验并返回 `invalid-note`。 |
| BUG-047 | 搜索“更多结果”使用当前输入框文本，而不是展示结果对应的 query。 | `src/client/modules/notes/SearchPanelView.ts:294-310` | 代码审查 | 使用结果数据中记录的 query 发起下一页请求。 |
| BUG-048 | 虚拟列表和非虚拟列表的书签标题优先级不一致，虚拟列表会把自定义标签换成章节标题。 | `src/client/modules/notes/NotesBodyView.ts:119-122`、`src/client/modules/notes/NotesBodyView.ts:204-208` | 代码审查 | 统一展示优先级。 |
| BUG-049 | 宿主书签快捷键对扫描版 PDF 仍会创建书签，绕过扫描版隐藏书签的规则。 | `src/client/modules/reader/use-reader-shortcuts.ts:47`、`src/client/modules/shortcuts/shortcut-catalog.ts:65-67` | 代码审查 | 快捷键路径同时检查 `scanOnly`，快捷键面板同步标记不可用。 |
| BUG-050 | 从设置页恢复备份成功后仍停留在 Setup，输入框里的目标路径可能已不是实际书库路径。 | `src/client/modules/library/panels.ts:149-183` | 代码审查 | 恢复成功后切回书库页或同步 Setup 的路径状态。 |
| BUG-051 | 切换会话时在 `bindSession` 成功前就写入了会话映射，失败后会残留错误绑定。 | `src/client/modules/companion/use-companion-sessions.ts:141-154` | 代码审查 | 等绑定成功后再写映射和清理旧绑定。 |
| BUG-052 | 阅读状态和评分校验会把缺失值、空字符串视为清除，评分还会接受布尔值和数字字符串。 | `src/host/modules/library/meta-store.ts:42-57` | 代码审查 | 仅接受 `null` 清除，其余非法类型显式拒绝。 |
| BUG-053 | 元数据写入的 I/O 错误被统一包装为 `invalid-tags`、`invalid-status`、`invalid-rating`，客户端会当作输入错误。 | `src/host/modules/library/meta-service.ts:21-49` | 代码审查 | 仅校验错误映射为 invalid，存储错误保留原始类型。 |
| BUG-054 | `reader_context.tocTruncated` 只比较完整目录长度，当前窗口在末尾被截断时仍可能报告 false。 | `src/host/modules/reading/tool-service.ts:159-167` | 代码审查 | 按实际返回窗口与完整目录比较。 |
| BUG-056 | `pdfChapterIdForPage` 在目录精确匹配不到时回退生成 `c<page>`，但 Host 跳过目录页和空页后章节 id 不是页码，可能指向错误章节。 | `src/client/lib/helpers.ts:13-19` | 代码审查 | 使用 Host 提供的页到章节映射，不要按页码拼 id。 |

## 最低优先级：书籍排版

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-001 | 文本与重排 EPUB 的滚动模式不更新阅读进度；`chapterFraction` 恒为 0，切入滚动后会把章首写回 Host。 | `src/client/modules/reader/use-reader-view.ts:96`、`src/client/modules/reader/use-text-pager.ts:334-339`、`src/client/modules/reader/use-reading-progress.ts:64-82` | 代码审查 | 滚动模式从 `contentRef` 的 `scrollTop` 计算章节比例，并在模式切换时保留位置。 |
| BUG-002 | PDF/EPUB 重排时控制栏仍走视觉分页分支，页码和翻页按钮绑定到已停用的 visual pager，显示 1/1 或按钮无效。 | `src/client/modules/reader/ReaderBodyView.ts:181-246`、`src/client/modules/reader/use-epub-paging.ts:99` | 代码审查 | 按当前实际渲染器选择控制栏数据源，重排时使用 text pager。 |
| BUG-014 | EPUB 原版在章节边界翻页失败后 `epubMeasuredRef` 不会恢复，后续翻页和页码输入永久无效；反向失败还残留 `epubPendingLastRef`。 | `src/client/modules/reader/use-epub-paging.ts:182-206` | 代码审查 | 失败时恢复测量状态并清理待处理标记，等待 `selectChapter` 结果。 |
| BUG-015 | EPUB 原版页码保存为 `page/count`、恢复用 `round(fraction*(count-1))`，最后一页附近恢复少一页。 | `src/client/modules/reader/use-reading-progress.ts:68-69`、`src/client/modules/reader/paging.ts:163-166` | 代码审查 | 统一保存和恢复的页码比例换算口径。 |
| BUG-016 | 滚动模式通过目录或下一章切章时未重置 `contentRef.scrollTop`，会保留上一章的滚动偏移。 | `src/client/modules/reader/use-reader-view.ts:135-164`、`src/client/modules/reader/use-reader-view.ts:293-303` | 代码审查 | 切章前设置章首锚点或清空滚动。 |
| BUG-017 | `makeReadingAnchor` 按持久化 `readingMode` 取 `scrollTop`，但 PDF 强制 `effectiveMode=paged`；历史偏好为滚动时在 PDF 重排改字号会拿到 0 并跳到章首。 | `src/client/modules/reader/use-reader-view.ts:231-245`、`src/client/modules/reader/use-reader-preferences.ts:83` | 代码审查 | 用 `effectiveMode` 判断，重排时取 text pager 的比例。 |
| BUG-018 | 双页布局总栏数为奇数时，最后一页的 `scrollLeft` 被夹到 `maxLeft`，与上一页重复显示一栏。 | `src/client/modules/reader/use-text-pager.ts:106-112`、`src/client/modules/reader/paging.ts:27-40` | 代码审查 | 按最后一页的起始栏计算位置或调整分页定义，并补奇数栏测试。 |
| BUG-024 | 文本分页器的 `lastSignatureRef` 跨章节和布局保留，签名碰巧相同时第一次测量就被当成已稳定。 | `src/client/modules/reader/use-text-pager.ts:89`、`src/client/modules/reader/use-text-pager.ts:188-198` | 代码审查 | 章节或布局切换时重置签名，或把章节 id 纳入签名。 |
| BUG-025 | 侧栏 `chapterFractionForOffset` 用块文本总长做分母，但 `offsetInChapter` 计入块间 `\n\n`；短块章节的偏移会被放大甚至到章末。 | `src/client/modules/sidebar/navigation.ts:12-20`、`src/client/modules/reader/anchor.ts:5-15` | 代码审查 | 复用 `offsetInChapter` 或 `blocksText` 的总长度计算。 |
| BUG-026 | EPUB 原版滚动模式不读取 iframe 滚动位置，进度仍按 `0/1` 保存，重新挂载也没有恢复路径。 | `src/client/modules/reader/use-epub-paging.ts:241-250`、`src/client/modules/reader/use-reading-progress.ts:68-77` | 代码审查 | 滚动分支监听 iframe scroll 并记录、恢复章节内比例。 |
| BUG-055 | 带 `offset` 的跳转在分页模式下只定位到块起点，未使用块内偏移。 | `src/client/modules/reader/use-reader-view.ts:142-149`、`src/client/modules/reader/use-reader-view.ts:273-275` | 代码审查 | 保存并消费块内偏移，或明确记录为已知限制。 |
