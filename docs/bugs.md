# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 与后续补录的 BUG-355～359 与后续补录的 BUG-360～364 与后续补录的 BUG-365～367 与后续补录的 BUG-368～369 与后续补录的 BUG-370～371 与后续补录的 BUG-372～373 与后续补录的 BUG-374～375 与后续补录的 BUG-376 与全量复审的 BUG-377～381 均已修复并移出；以下为后续全量复审及 v0.8.0 回归复审确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-25 全量复审及 v0.8.0 (`2881a4d`)..HEAD (`af815c3`) 回归复审；按当前产品优先级重评，扫描版 PDF 暂不投入，相关项进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-382 | v0.8.0 升级后所有旧解析缓存被误标未对应：旧缓存 `source` 无 `contentKey`，当前扫描出的 Book 有键，`parse.ts` 因 `cachedHasKey !== bookHasKey` 判为内容变化，调用 `markChapterReferencesUnresolved` 并跳过章节迁移。即使书文件和章节 id 都没变，首次打开也会把进度和整本书所有批注/书签标成 `chapterUnresolved`，随后写死 v14 缓存。这是发版升级兼容回归。 | `src/host/modules/reading/parse.ts:46-64`、`src/host/modules/reading/chapter-migration.ts:151-171` | 已复现（真实 service.open + v0.8.0 形状缓存） | 旧版本缺键缓存不能仅因当前书有键就判内容变化；按旧缓存章节与当前解析结果做迁移/消歧，映射失败才标未对应；补“无键旧缓存 + 内容未变”用例。 |
| BUG-383 | EPUB 文本提取丢弃非块元素的直接文本节点，可能整章/整本书消失。`collectBlocks` 只遍历 `elementChildren`，遇到未知包装元素递归时也不读直接文本；`div`、`figcaption`、`dt/dd`、`section` 或 `body` 下的直接文本不生成 block。纯此类文本的章节因 `blocks.length===0` 被跳过，全书都如此时报 `no-extractable-text`；混合章节静默丢字，chars/进度权重也错。 | `src/host/modules/reading/formats/epub/html.ts:28-56`、`src/host/modules/reading/formats/epub/types.ts:23-34` | 已复现（真实 `parseEpub`） | 遍历并收集直接文本节点/把未知容器当作透明块；补 div/figcaption/dt/dd-only 用例，并提升 parser/cache 版本以重建旧缓存。 |
| BUG-384 | 笔记的 Undo toast 未按书隔离：添加/删除笔记的成功 toast 保存旧书闭包，`useNotes` 切书 cleanup 不 dismiss feedback，全局 FeedbackHost 又始终挂载。书 A 的 toast 在切到 B 或回书库后仍可点，实际会在 A 执行 `notes.delete` 或 `notes.add`。与 BUG-379 同类的跨书销毁/创建。 | `src/client/modules/notes/note-feedback.ts:33-40`、`src/client/modules/notes/note-feedback.ts:56-79`、`src/client/modules/notes/use-notes.ts:111-121`、`src/client/modules/common/feedback.ts:37-76` | 已复现（真实 hook + feedback 模块） | 给笔记 feedback action 绑 owner/generation，切书/卸载时撤销已显示 toast 并让执行前复核归属；补 add-undo 与 delete-undo 跨书用例。 |
| BUG-385 | 同书侧栏 PDF 跳章成功后被旧 visual 页反向拉回。侧栏 `selectChapter` 只更新 screen.content/anchor，不更新 visual；PDF 原始模式 visual 同步 effect 从旧页推导 activeChapterId，见内容/visual 不一致后再调用 selectChapter 拉回旧章。动作调用方收到 `true` 并 ack 成功，但用户仍在原页。 | `src/client/modules/sidebar/use-sidebar-resource.ts:78-100`、`src/client/modules/sidebar/use-sidebar-reader.ts:66-69`、`src/client/modules/reader/use-visual.ts:270-274` | 已复现（侧栏真实 hook） | 侧栏跳章同步更新 visual/强制对应页，或让 visual 同步忽略 pending 目标；补默认 PDF 原始模式同书跳章用例。 |
| BUG-386 | 侧栏按资源地址打开指定 PDF 章节时仍优先使用保存进度的页码：`target` 正确指向 c2，但 `targetPage`/`visualForChapter` 先取 `detail.progress.percent`；若进度在 c1，显式 `?chapter=c2` 被解析成 c1/旧页，随后同步又把章节拉回 c1。 | `src/client/modules/sidebar/use-sidebar-resource.ts:147-155`、`src/client/modules/sidebar/use-sidebar-resource.ts:180-184`、`src/client/modules/sidebar/use-sidebar-reader.ts:143-162` | 已复现（侧栏真实 hook） | explicit chapter 应优先于保存进度；只在无显式章节目标时使用进度页码。 |
| BUG-387 | 主阅读器与侧栏同时挂载时，侧栏可抢走主阅读器的 `goto`/`open_panel` 动作。两个 poller 都包含这两类动作，`readerActions take` 单次投递只对 `notesRefresh` 应用 bookId 过滤，导航动作先到先得；侧栏抢到后只在侧栏导航/打开资源，主阅读器永远收不到却已 ack 成功。是 HARD-106 的严重变体。 | `src/host/modules/actions/store.ts:96-105`、`src/client/modules/reader/use-reader-agent.ts:267-272`、`src/client/modules/sidebar/use-sidebar-reader.ts:231-254` | 已复现（host store + 真实 poller 路径） | 给导航动作加目标消费者/主侧栏路由，或侧栏只在该书没有主阅读器挂载时轮询；补双消费者用例。 |
| BUG-388 | 生产 HTTP 路径的备份恢复不刷新 role/memory/notes/companion 上下文。恢复后的刷新只在 `createReaderApi` 的 facade wrapper；生产 RPC 经 `app.router.handle` 直接到 backup service，不走 wrapper。磁盘恢复成功，但同会话 `roleContextOf`/`memoryContextFor` 仍是恢复前内容，直到额外打开角色面板/重开书。测试都走 facade，漏掉生产路径。 | `src/host/api.ts:95-104`、`src/host/http.ts:67`、`src/host/modules/backup/index.ts:34-57`、`src/host/modules/role/handlers.ts:185-210` | 已复现（真实 router） | 将恢复后的上下文刷新移到 backup service/共享 helper，让 router 与 facade 都执行；补 router 级测试。 |
| BUG-389 | 关闭“章节无法对应”提示后锁仍被普通状态变化绕过：`dismissProgressWarning()` 调用 `unlockProgress(true)` 清 `progressLockedRef` 并清 screen detail；随后 progress effect 消耗 `progressSkipRef`，之后仅翻译状态等普通依赖变化就会以回退首章 `c001/fraction 0` 写回进度，覆盖受保护的未对应记录。与 FTR-002 “只有设置/滚动解锁”不符。 | `src/client/modules/reader/use-reader-view.ts:375`、`src/client/modules/reader/use-reading-progress.ts:294-315` | 已复现（hook harness） | 关闭提示不应解除进度锁；保留 skip 直到真实导航/设置动作；补关闭提示后依赖变化的用例。 |

来源：2026-12-24 全量复审；按发布阻塞口径记录，其余发现进入 [hardening](hardening.md)。

2026-12-25 复审确认 BUG-378（无内容键旧缓存的同大小同 mtime 替换）、BUG-379（已显示 toast 在切书后仍可撤销）、BUG-381（notes 根替换竞态与 .history 链接越界）的剩余路径均已修复并移出；当前没有开放的阻塞项。

2026-12-25 再次复审确认 BUG-379（卸载后迟到 list 重新提示并可在新书撤销旧书）的剩余路径已修复并移出；当前没有开放的阻塞项。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|

2026-12-23 复检确认 BUG-370～371 与 BUG-372～375 与 BUG-376 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
