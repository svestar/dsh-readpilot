# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-18 前三轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，非 EPUB 首尾采样内容指纹与保留时间戳替换的 PDF 缓存限制见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)，EPUB 版本清理与租约的跨进程边界见 [FTR-010](features/FTR-010-epub-visual.md)。

来源：2026-12-18 对修复提交 `68099a5..548b847` 的第四轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-124 | 书库指纹迁移把 legacy 首尾采样键混入重复关系判定：候选同时包含精确键和 legacy 键匹配，随后用混合候选决定 `canonical` 与 `duplicateOf`。全量内容不同的 EPUB 只要旧采样键相同就可能被永久标为重复；首次迁移还会因旧键不等于新键清掉原有 `duplicateOf` 并按 mtime 翻转主副本，导致副本删除或备份恢复被跳过。 | `src/host/modules/library/index-store.ts:94-113` | 已复现 | 精确键候选与 legacy 键候选分开；legacy 仅用于重命名迁移，不参与内容相等、主副本或 `duplicateOf` 计算。 |
| BUG-125 | 缺少 front-matter `docId` 的笔记会无条件采用历史目录里的旧 `.doc`：旧代次 `.doc` 遗留、笔记被外部编辑剥离 `docId` 或本身就是 legacy 笔记时，会把无关文档绑定到当前笔记；`listHistory` 返回旧内容，后续写入还会回写旧 `docId` 并允许旧快照覆盖新笔记。 | `src/host/modules/notes/files/store.ts:68-74`、`src/host/modules/notes/files/history.ts:62-65` | 已复现 | 采用 `.doc` 前校验历史快照的元数据或代次；清理无对应笔记的遗留 `.doc` 目录并补 orphan 回归测试。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-126 | 升级前已写入的 EPUB 版本目录仍会被信任：新代码只校验 OPF/spine 存在与目录签名，旧版本目录若在 BUG-104 时代出现 `meta.json` 与文件内容不一致，仍按 `sourceKey` 命中并作为正常版本返回，immutable 缓存会继续服务错误内容。 | `src/host/modules/reading/visual/epub/types.ts:171-221`、`src/host/modules/reading/visual/epub/archive.ts:97-116`、`src/host/modules/reading/visual/epub/archive.ts:210-213` | 已复现 | 为版本元数据增加 schema/版本标记，旧格式目录视为不完整并重建，或提供一次性清理迁移。 |
| BUG-127 | 大 TXT/MD 的中间字节变化仍命中旧解析缓存：`contentKey` 已参与缓存比较，但非 EPUB 的键仍只采样首尾 64KB；同大小、同 mtime 且变化位于中部的文件不会失效，章节与搜索索引继续使用旧内容。FTR-015 的承诺对这类文件不成立。 | `src/host/modules/reading/parse.ts:26-34`、`src/host/modules/reading/parse.ts:60-63`、`src/host/modules/library/book.ts:45-57` | 已复现 | 改为全量内容哈希，或明确文档限制并调整 FTR-015 的承诺。 |
| BUG-128 | 语义构建器的成员校验与构建之间仍有 TOCTOU：第二次 `isLibraryMember` 返回后、`buildSemanticIndex` 内捕获 generation 前，书籍若被删除并完成清理，构建会捕获清理后的 generation 并合法写回索引。 | `src/host/modules/search/index-build.ts:85-89`、`src/host/modules/search/index-store.ts:152-153` | 已复现 | 在成员校验前捕获 generation 并传给构建，或在队列写入时再次确认成员关系。 |
| BUG-129 | 侧栏会话路径在缓存未命中时会丢弃较新的 `open` 进度：`sessionBook` 总是带 `progress` 字段（可能是旧值或 `null`），`found.progress !== undefined` 恒真，`open` 刚取到的新进度被覆盖；侧栏按旧位置打开并可能把旧页写回。 | `src/client/modules/sidebar/use-sidebar-resource.ts:175-182` | 代码审查 | 优先使用 `open` 的进度，或在读取 `sessionBook` 后再核对最新进度。 |
| BUG-130 | 扫描版 PDF 的侧栏实时进度不会应用到已挂载的视觉阅读器：`detail.progress` 刷新后 `visualForChapter` 算出新页，但 `preserveSidebarVisual` 在未换书时返回旧 PDF visual，页面停留在旧页后写回旧进度。 | `src/client/modules/sidebar/use-sidebar-reader.ts:145-157`、`src/client/modules/sidebar/navigation.ts:6-11` | 代码审查 | 同书进度刷新时更新 PDF visual，或让 visual 跟随最新 progress 重建；补真实 hook 回归测试。 |
| BUG-131 | 侧栏待写进度仍会被旧定时器或被动刷新消耗：翻页后 400ms 内切章，旧章节定时器先触发并清除 `userMovedRef`，新章节不会再提交；被动会话/资源刷新在防抖期内把 `userMovedRef` 置 false 也会丢掉最后一次用户操作。 | `src/client/modules/sidebar/use-sidebar-progress.ts:118-140`、`src/client/modules/sidebar/use-sidebar-resource.ts:114` | 代码审查 | 用目标章节/布局的 token 或版本标记待写进度，不共享可变布尔标志。 |
| BUG-132 | “未测量 EPUB”保护没有按书记别：重置 effect 只依赖章节 id/href，两本书常都从 `c001` 和相同 href 开始，切书时不会重置 `epubMeasured`、`epubPage`、`epubPageCount`，新书测量前仍可能写回上一本书的页比例或锚点。 | `src/client/modules/reader/use-epub-paging.ts:82`、`src/client/modules/reader/use-epub-paging.ts:236-247`、`src/client/modules/reader/use-reading-progress.ts:278` | 已复现 | 把 `bookId` 纳入重置与 effect 依赖，补同章节 id/href 的两本书切换用例。 |
| BUG-133 | PDF 加密/损坏错误文案被通用 `invalid-pdf` 文案覆盖：Host 抛出的“已加密”或“文件损坏”说明按 code 取词时被替换成“PDF 参数或页面无效”，密码提示不可见。 | `src/host/modules/reading/formats/pdf/index.ts:111-114`、`src/client/locale/errors.ts:107` | 代码审查 | 拆分错误码（如 `invalid-pdf` 与 `encrypted-pdf`），或调整本地化文案并同步契约。 |
| BUG-134 | `prepare` 自身发布的版本在源文件复检期间仍未持有租约：发布后到 `acquire` 之间并发请求可发布两个更新版本并 prune 掉当前 root，当前调用随后仍返回过期路径，读取时 ENOENT。 | `src/host/modules/reading/visual/epub/archive.ts:176-205`、`src/host/modules/reading/visual/epub/archive.ts:210-224` | 代码审查 | 在 `prepare` 的同一锁内取得租约再复检/返回，或发布与租约同一临界区；补构建侧 barrier 测试。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-135 | `.doc` 的非 ENOENT 读取错误会让整本书的笔记列表/读取失败：恢复逻辑让 `list`/`read`/`remove` 依赖历史标记，`.doc` 被替换为目录或读取 EACCES 时整本书不可列出/删除，并表现为通用 500。 | `src/host/modules/notes/files/store.ts:68-74`、`src/host/modules/notes/files/history.ts:42-48` | 已复现 | 仅历史相关操作强依赖 `.doc`；列表/读取按笔记隔离错误并转换为带 code 的 `NoteFileError`。 |
| BUG-136 | 删除笔记时先删笔记再删历史：历史目录清理失败（Windows EPERM/EBUSY、只读快照）时笔记文件已消失，撤销回执不会生成，历史目录成为孤儿。 | `src/host/modules/notes/files/store.ts:233-235` | 代码审查 | 先清历史再删笔记，或把清理失败视为非致命并保留删除回执。 |
| BUG-137 | 非法或残缺的 `.doc` 会被当成绑定不匹配并触发历史清理：`readBoundDoc` 未校验内容，下一次写入会 `rm` 整个历史目录；`.doc` 仍使用非原子 `writeFile` 写入。 | `src/host/modules/notes/files/history.ts:42-48`、`src/host/modules/notes/files/history.ts:104-107` | 代码审查 | 校验 `DOC_ID_PATTERN`，非法内容视为 I/O 类错误并用原子写。 |
| BUG-138 | PDF/EPUB 异常包装范围过宽并丢弃 cause：PDF 的任意内部 `TypeError` 或环境失败会被报成“文件损坏”，EPUB 条目解压错误也丢失原始原因，影响定位。 | `src/host/modules/reading/formats/pdf/index.ts:111-114`、`src/host/modules/reading/formats/epub/zip.ts:59-65` | 代码审查 | 只包装已知格式异常，保留并记录原始 cause。 |
| BUG-139 | RPC 返回值泄漏内部 `cacheControl` 字段：`cover`/`pdfPage`/`epubDocument`/`epubAsset` 的结果带出共享契约之外的缓存控制字段。 | `src/host/modules/reading/assets.ts:129-158`、`src/host/modules/reading/service.ts:31-34`、`src/host/api.ts:159-162` | 代码审查 | 在 API 边界剥离该字段，或显式扩展契约并说明兼容性。 |
| BUG-140 | 启动时的默认设置仍是浅拷贝：`companionState.settings` 与 `DEFAULT_COMPANION_SETTINGS` 共享嵌套对象，未来任何原地修改都会污染默认值。 | `src/host/app.ts:51` | 代码审查 | 使用深拷贝或统一的默认值工厂。 |
| BUG-141 | 工作区写入的并发测试不能证明串行化：`Promise.all` 两个语言同步后只断言结果和最终文件，删掉队列后也可能通过。 | `tests/prompt.test.ts:57-69`、`tests/workspace-skills.test.ts:138-153` | 代码审查 | 用队列 gate/barrier 或调用顺序 spy 断言串行化。 |
| BUG-142 | 其他测试覆盖缺口：新增三版本租约测试在读取前已持有全部租约，未验证读取自身租约；EPUB 迁移/旧目录错配、有 manifest 但 spine 解析为空、`.doc` 其他 I/O 错误、PDF/EPUB 内部异常分支、侧栏伪 effect 忽略依赖数组等均缺少能捕获回归的用例。 | `tests/epub-visual-lifecycle.test.ts:185-230`、`tests/epub.test.ts:245-263`、`tests/sidebar-sync.test.ts:108`、`tests/conversation-favorite.test.ts:228` | 代码审查 | 修正 setup 租约隔离、补依赖数组真实行为与故障注入测试。 |
| BUG-143 | 搜索触发的语义构建未做成员校验：按书搜索解析/嵌入期间书籍被删除后仍会写索引，清理只在删除瞬间失效当前活跃构建。 | `src/host/modules/search/semantic.ts:106-113`、`src/host/modules/search/index-store.ts:152-153` | 代码审查 | 搜索结果构建同样在写队列内校验成员关系，或统一通过构建器接口。 |
| BUG-144 | 性能开销：非保留版本的 `prepare` 会完整读取 EPUB 两次；侧栏缓存命中时仍调用完整 `state` RPC，而不是轻量进度。 | `src/host/modules/reading/visual/epub/archive.ts:176`、`src/host/modules/reading/visual/epub/archive.ts:188-189`、`src/client/modules/sidebar/use-sidebar-resource.ts:58-66` | 代码审查 | 流式校验或复用首份缓冲区；为侧栏提供只读取进度的轻量接口。 |
| BUG-145 | 死代码与文档偏差：`chapterPercent` 已无生产调用只剩测试使用；FTR-015 对大文件指纹失效的承诺仍偏强；相关 FTR 未同步上述限制。 | `src/client/modules/reader/paging.ts:205`、`docs/features/FTR-015-text-encoding.md:23` | 代码审查 | 移除或明确保留 API；按实际采样与缓存规则修正文档。 |
| BUG-146 | `ConversationFavorite` 的成功缓存不处理 host 侧或跨窗口绑定变化：会话归档、书被移出书库或另一窗口改绑后，当前窗口重挂载仍可能显示旧收藏按钮，点击后报 `not-reading-session`。 | `src/client/modules/companion/ConversationFavorite.ts:24-33`、`src/client/modules/companion/ConversationFavorite.ts:41-64` | 代码审查 | 基于会话/书库变更信号失效缓存，或缩短缓存生命周期并处理失败。 |
