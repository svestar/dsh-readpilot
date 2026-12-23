# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 与后续补录的 BUG-355～359 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-355～359 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-360 | `BUG-355` 在 `currentSessionId` 非空时仍被重渲染打断：本地 activeSessionId 为 null、宿主映射为 s1 时，首次 provisional 冲突返回 s1，`reconcile` 调 `rememberSession` 后 activeSessionId 变为 s1，effect 进入 `bindSession('s1')` 并 `releaseChat()` 递增 epoch。重试随即 stale，发送静默结束，s-new 变成未映射会话，宿主映射恢复成 s1。 | `src/client/modules/companion/session-recovery.ts:199-218`、`src/client/modules/companion/use-companion.ts:169-175`、`src/client/modules/companion/use-companion.ts:231-281` | 已复现 | 冲突重试期间阻止对账触发的 activeSessionId effect 重新 bind/release；不要在对账时提前改变绑定，或屏蔽该次 effect 的代次递增。补 effect-aware 的非空 currentSessionId 用例。 |
| BUG-361 | `BUG-357/359` 主阅读器重挂后丢失 `chapterUnresolved` 锁与警告：`progressLockedRef` 初始 false、`progressWarning` 为空，只在 `openBook` 成功链路设置；重挂从 `currentReaderScreen()` 直接恢复 book screen，首次 `progressSkipRef` 过后，依赖变化/滚动就会保存回退章进度。PDF 重挂还会用旧 `percent` 调 `visualForChapter` 跳页，随后覆盖旧记录。 | `src/client/modules/reader/use-reader-view.ts:72-76`、`src/client/modules/reader/use-reader-view.ts:170`、`src/client/modules/reader/use-reader-view.ts:208`、`src/client/modules/reader/use-reader-state.ts:12`、`src/client/modules/reader/use-reader-preferences.ts:34` | 代码审查 | 从 `screen.detail.progress.chapterUnresolved` 在每次挂载/恢复时重建锁与警告；未消歧视觉恢复不得套用旧 percent。 |
| BUG-362 | `BUG-359` EPUB 测量完成被当用户阅读并解锁：锁定分支对 `chapterFraction` 任意变化调用 `onProgressUnlock`。单页章节 `epubMeasured` 从 false 变 true 时 fraction 从 0 变 1，随后保存 `{chapterId:'c001', chapterFraction:1}`，清掉警告并覆盖旧进度，全程无用户导航。 | `src/client/modules/reader/use-reading-progress.ts:289-292`、`src/client/modules/reader/use-reading-progress.ts:310-320` | 已复现 | 解锁只接受真实用户导航/设置动作；排除 `epubMeasured`、页数或布局测量带来的 fraction 变化。补单页章 EPUB 用例。 |
| BUG-363 | `BUG-357` 侧栏阅读器仍忽略 `chapterUnresolved`：进度已带出标记，但 `toc.find(id===chapterId)` 仍直接命中同 id 新章节并套旧 `chapterFraction`/PDF 旧页，无回退、提示或锁。与 HARD-075 的“缺失章节静默回退”相比，这是绑定到内容不同的同 id 新章，更严重。 | `src/client/modules/sidebar/use-sidebar-resource.ts:226`、`src/client/modules/sidebar/use-sidebar-resource.ts:240` | 代码审查 | 侧栏复用主阅读器的 unresolved 判定：回退首项并提示，不套旧比例；补同 id 复用与缺失章节两侧用例。 |
| BUG-364 | `BUG-358` 新回归：迁移 I/O 失败会阻止整本书打开。`ensureParsed` 现在直接 await 迁移，损坏/不可读的 notes 文件或写盘失败会 reject，`open` 和后续 chapter 调用都失败；原先迁移失败注释和兼容行为是不阻止阅读。 | `src/host/modules/reading/parse.ts:53-60`、`src/host/modules/reading/open.ts:47`、`src/host/modules/reading/chapter-migration.ts:242-254` | 代码审查 | 迁移失败时保留旧缓存版本但不阻止打开，下次可重试；或按文件隔离失败并向笔记面板报警，而非阻断整本书。 |

2026-12-23 复检确认 BUG-355～359 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
