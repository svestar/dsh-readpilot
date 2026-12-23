# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 与后续补录的 BUG-355～359 与后续补录的 BUG-360～364 与后续补录的 BUG-365～367 与后续补录的 BUG-368～369 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-368～369 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-370 | `BUG-368` 剩余路径：`state` 的 sessions 读取绕过会话写队列。重试 `commit(actual)` 在客户端超时/reject 后，catch 立刻 `call('state')`，但宿主写入可能仍在 `sessions:<dataDir>` 队列中；`state` 直接 `loadSessions` 读到旧 s1，客户端 `reconcile(s1)` 后抛错，随后宿主把重试落盘为 s-new。下一次发送复用 s1 而宿主实际是 s-new；若 s1 已被并发改绑到别的书，形成跨书会话错绑。 | `src/client/modules/companion/session-recovery.ts:217-229`、`src/host/modules/library/state.ts:55-65`、`src/host/lib/write-queue.ts:7-22` | 已复现 | 让 `state`/专用查询等待会话写队列，或在同一 `sessions:` 队列内读映射；重试提交带幂等标识并在复用映射前核对权威映射。补“重试写仍排队时 state 先读”的用例。 |
| BUG-371 | 新回归：`refreshFromHost` 的迟到旧书响应会清掉新书的未对应锁。b1 的合法同章进度 `state` 请求未返回时用户切到 b2（b2 有 unresolved 旧进度、锁和警告）；b1 迟到响应只用旧闭包 `screen.detail` 判定有效，随即 `acceptHostProgress()` 清掉当前 b2 的锁、警告和 `detail.progress`。因同章不进入带旧书校验的 `selectChapter`，随后 b2 自动保存回退章进度覆盖受保护旧记录。 | `src/client/modules/reader/use-reader-sync.ts:56-79`、`src/client/modules/reader/use-reader-view.ts:72-77`、`src/client/modules/reader/screen.ts:129-133` | 已复现 | `await state` 后重新校验最新 screen 的 bookId；`acceptHostProgress`/清理入口只对发起书生效（bookId/epoch），补 deferred state + 切书回归。 |

2026-12-23 复检确认 BUG-368～369 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
