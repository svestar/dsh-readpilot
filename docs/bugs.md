# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-349～351 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-352 | 过期新建的恢复逻辑把新书的当前会话写到旧书：旧书 A 的 provisional 已写入 s-new，用户切到新书 B 选择 s3 后旧响应返回；`restoreStaleCreate` 取当前选择的 s3，却以旧书 A 的 bookId 发条件写。旧书当前仍为 s-new，CAS 通过，跨书去重随后删除 B→s3 并改挂到 A，s3 的阅读上下文也被错绑。 | `src/client/modules/companion/session-recovery.ts:165-172`、`src/client/modules/companion/use-companion.ts:240-279`、`src/host/modules/companion/service.ts:85-116` | 已复现 | 恢复逻辑必须同时携带并校验会话所属的 bookId；当前选择属于另一本书时不得用旧书 bookId 发送，补跨书切换的竞态测试。 |
| BUG-353 | 新建 provisional 的 CAS 冲突在 token 仍有效时完全不消费 `currentSessionId`：新对话发送前 `cleanupBlankSessions` 已删宿主 s1，但客户端仍以 s1 为预期，新的 s-new 绑定被拒冲突；代码只抛通用 bindError，不清理过期预期也不对账。之后每次发送继续冲突，每次重试还多创建一个未映射的 DSH 空白会话。 | `src/client/modules/companion/session-recovery.ts:187-199`、`src/client/modules/companion/use-companion.ts:240-267`、`src/host/modules/companion/workspace-sessions.ts:46-55` | 已复现 | 冲突且 token 仍有效时同样按 `currentSessionId` 对账并清理旧预期；补新对话连续两次发送恢复且不泄漏会话的用例。 |
| BUG-354 | 解析版本升级后的旧章节 id 迁移问题：v13 缓存中的 `c001 第一章`、`c002 假标题`、`c003 第二章` 在 v14 重解析后变为两章；旧进度保存的 `c003` 在阅读器回退到首章并沿用旧 `chapterFraction`，旧批注的 `c002` 会指向真正的第二章，`c003` 不再可达。FTR 已披露为限制，但这是升级造成的用户可见进度回退与批注错绑。 | `src/host/modules/reading/parse.ts:7`、`src/client/modules/reader/use-reader-view.ts:191-211`、`src/host/modules/reading/formats.ts:251` | 已复现 | 版本失效重解析时用旧缓存章节建立 id 映射，按标题/内容锚点迁移进度与批注；无法消歧时保留记录并提示，不要静默回退首章后覆盖。 |

2026-12-23 复检确认 BUG-349～351 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
