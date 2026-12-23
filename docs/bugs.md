# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-352～354 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-355 | `BUG-353` 的冲突对账重试被 `activeSessionId` 更新打断：首次 provisional 冲突返回 null 后，`reconcile(null)` 的 `forgetSession` 使 activeSessionId 变为 null，effect 随即 `releaseChat()` 递增 bindEpoch；重试成功提交 s-new 后 `options.current()` 已为 false，进入 restoreStaleCreate，旧闭包里的 `currentSessionId()` 仍返回 s1，于是又写入 `A→s1` 并抛 StaleSessionBinding。首次消息未发送，还留下未映射的 s-new 空白会话。 | `src/client/modules/companion/session-recovery.ts:204-225`、`src/client/modules/companion/use-companion.ts:169-181`、`src/client/modules/companion/use-companion.ts:239-259` | 已复现 | 对账后的重试必须锁定新的绑定/预期，不能用旧闭包的 activeSessionId；`forgetSession` 引发的 release 不得作为中断本次重试的条件；补真实 hook effect 的重试生产用例。 |
| BUG-356 | `BUG-354` 首次 `open()` 在迁移前读取旧进度：`open` 先读 progress、再 `ensureParsed`，迁移把磁盘进度从 `c003` 改为 `c002` 后，本次 `open` 仍返回本地旧 `c003`。主阅读器继续按旧 id 回退首章或打开错误章节，并可能把已迁移的正确进度覆盖。 | `src/host/modules/reading/open.ts:43-47`、`src/host/modules/reading/open.ts:100`、`src/host/modules/reading/parse.ts:54-63` | 已复现 | `open` 必须先 `ensureParsed` 完成迁移再读取进度（并遵守进度写队列）；回归测试走 `createReadingOpen().open()`，不只测 `ensureParsed`。 |
| BUG-357 | `BUG-354` 无法消歧时保留旧章节 id，而新章 id 仍按位置复用：旧 `c001` 遇到新 `c001` 时阅读器只看 id 是否在 TOC，判定已消歧、不提示并套用旧 `chapterFraction`；批注也会按旧 id 绑定到内容不同的新章节。 | `src/host/modules/reading/chapter-migration.ts:180-207`、`src/host/modules/reader/screen.ts:109-113` | 已复现 | 不能仅按 id 存在判断已消歧；需记录 unresolved 状态或校验标题/内容锚点后才恢复，批注也需区分可消歧与不可消歧。 |
| BUG-358 | `BUG-354` 迁移与缓存版本不具事务性/幂等性：迁移抛错后 `ensureParsed` 仍写 `parserVersion:14` 并吞错，后续缓存命中不再重试迁移；反向若迁移已成功但缓存写失败，旧 v13 缓存仍在，下次会把已迁移记录再次迁移，按位置复用的 id 会继续改错。 | `src/host/modules/reading/parse.ts:54-74`、`src/host/modules/reading/chapter-migration.ts:180-207` | 已复现 | 只有迁移成功后才推进缓存版本；记录源 parserVersion/迁移完成标记并让迁移幂等，失败要可重试。 |
| BUG-359 | `BUG-354` 未消歧回退后的进度锁只有 `selectChapter` 能解除：`progressLockedRef=true` 后 `progressPaused` 让 `useReadingProgress` 直接 return，同章滚动、翻页或改排版不会触发保存；关闭提示也不解锁，用户必须主动切换章节或重开才能恢复进度记录。 | `src/client/modules/reader/use-reader-view.ts:133-137`、`src/client/modules/reader/use-reading-progress.ts:284-320` | 代码审查 | 用户开始在回退章内实际阅读（滚动/翻页/设置变化）时也解除锁并保存新进度；关闭提示应明确处理旧进度归属。 |

2026-12-23 复检确认 BUG-352～354 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
