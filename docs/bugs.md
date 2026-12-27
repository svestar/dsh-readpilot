# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 与后续补录的 BUG-355～359 与后续补录的 BUG-360～364 与后续补录的 BUG-365～367 与后续补录的 BUG-368～369 与后续补录的 BUG-370～371 与后续补录的 BUG-372～373 与后续补录的 BUG-374～375 与后续补录的 BUG-376 与全量复审的 BUG-377～381 均已修复并移出；后续全量复审及 v0.8.0 回归复审确认的 BUG-382～389 均已修复并移出；当前没有开放的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-25 全量复审及 v0.8.0 (`2881a4d`)..HEAD (`af815c3`) 回归复审；按当前产品优先级重评，扫描版 PDF 暂不投入，相关项进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-394 | P2：自动 `scrollIntoView` 定位选区会触发 scroll，误走解锁并清掉未对应进度提示；延迟 effect 可能把当前回退章写回，覆盖用户旧进度。只把 scroll 全部压住同样会破坏真实滚动的解锁。 | `src/client/modules/reader/use-reader-agent.ts:183`、`src/client/modules/reader/use-reader-agent.ts:219`、`src/client/modules/reader/use-reading-progress.ts:189`、`src/client/modules/reader/use-reader-view.ts:52-55` | 代码审查；hook 探针直接跑 `useReaderView` 的 scroll 回调曾出现清提示和 `c001` 写回；未完成实际选区动作的端到端验证。 | 区分定位选区与阅读导航，不让程序滚动解除或重置未对应保护；保留真实滚动和显式导航行为，补生产路径回归。 |

2026-12-25 修复并复检确认 BUG-382～389 已修复并移出；当前没有开放的阻塞项。

2026-12-25 再次复审确认 BUG-382（同 stat 仅留片段被误判为解析升级）与 BUG-386（同书更新显式章节被旧视觉页拉回）的剩余路径已修复并移出；当前没有开放的阻塞项。

2026-12-25 再次复审确认 BUG-382（全局子串判定与围栏块绕过）与 BUG-386（同页密集目录、原版切重排）的剩余路径已修复并移出；当前没有开放的阻塞项。

2026-12-26 复审确认会话跟随的原版 PDF 旧 visual 回拉（BUG-386 同类路径）已修复并移出；当前没有开放的阻塞项。

2026-12-26 复检确认会话跟随覆盖进行中的用户章节/页码导航的回归已修复并移出；当前没有开放的阻塞项。

2026-12-26 复检确认会话跟随失败分支的剩余回归（被取代的旧跟随错误覆盖新导航、章节/写入失败永久阻挡同书跟随）已修复并移出；当前没有开放的阻塞项。

来源：2026-12-24 全量复审；按发布阻塞口径记录，其余发现进入 [hardening](hardening.md)。

2026-12-25 复审确认 BUG-378（无内容键旧缓存的同大小同 mtime 替换）、BUG-379（已显示 toast 在切书后仍可撤销）、BUG-381（notes 根替换竞态与 .history 链接越界）的剩余路径均已修复并移出；当前没有开放的阻塞项。

2026-12-25 再次复审确认 BUG-379（卸载后迟到 list 重新提示并可在新书撤销旧书）的剩余路径已修复并移出；当前没有开放的阻塞项。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|

2026-12-27 修复并复检确认 BUG-390～392（跟随 pending 时序、跨书错误、章节请求 token）已修复并移出；当前没有开放的阻塞项。其余见 [hardening](hardening.md)。

2026-12-27 修复并复检确认 BUG-393（模型翻译冷会话未激活）已修复并移出；当前没有开放的阻塞项。

2026-12-23 复检确认 BUG-370～371 与 BUG-372～375 与 BUG-376 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
