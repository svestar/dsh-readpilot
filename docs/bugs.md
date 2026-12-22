# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-337～343 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-344 | 批注恢复改用 `normalizeNote` 结果校验，导致类型错误的原始字段被静默修正后放行：备份记录 `note: 123` 或 `annotation: {}` 会被归一化、通过校验，随后删除目标并写回坏记录且返回成功；读取视图正文变成空串，目标原有批注已丢失。 | `src/host/modules/backup/notes.ts:22-32`、`src/host/modules/notes/store.ts:88-101` | 已复现 | 归一化前先限制允许的原始形状：`note`/`annotation` 只能缺省或为字符串，`kind` 只接受当前值及明确旧值，`color` 只接受合法枚举；归一化结果再作二次校验。 |
| BUG-345 | 原 HARD-056 的容器状态标量归零问题在嵌套列表表格行上变成新章节回归：外层容器为 4、表格数据行退到外层 2 时 helper 直接置 0，外层内合法的 4 空格围栏被当顶层缩进拒绝，`# 假标题` 被切成章节。 | `src/shared/markdown.ts:80-82`、`src/shared/markdown.ts:146` | 已复现 | 用容器缩进栈或保留外层缩进，按外层容器计算围栏；补嵌套列表内表格行回退后围栏用例。 |
| BUG-346 | `BUG-343` 的修复在 `session` RPC 已发出后过期时仍会让宿主与 UI 分裂：选择 s2 的 `session {sessionId:s2}` 已发送，发送流程先创建并绑定 s-new，旧 RPC 再把宿主映射改成 s2；客户端看到 token 变化后跳过本地绑定，但已无法撤销宿主写入。新增测试只卡住 `sessionAlive`，没覆盖这个窗口。 | `src/client/modules/companion/use-companion-sessions.ts:153-163`、`src/host/modules/companion/service.ts:77-95` | 已复现 | 让宿主绑定以预期旧映射/会话做 compare-and-set，或把选择流程改为不会提交过期请求的原子条件写；测试需卡住 `session` RPC。 |
| BUG-347 | 启动补建会把更新的 live 阅读位置覆盖为更旧的保存进度：同一本书已有无 owner 的 `{source:'live', updatedAt:200}` reading，而保存进度为 50；`claimReading` 只在 `hydrated.source==='session'` 时保留，导致用进度快照替换 live 位置和来源。 | `src/host/modules/companion/reading-sync.ts:38-50`、`src/host/modules/companion/reading-sync.ts:74`、`src/host/modules/companion/reading-sync.ts:92` | 已复现 | 同书已有 reading 应按来源/时间戳保留，不能只认 `hydrated.source==='session'`；不得用旧进度降级更新的 live 位置。 |
| BUG-348 | `setCompanionSession` 遇到“同书已有无 owner reading”时不会建立 owner：同一 bookId 分支只重建上下文，不调用 `rebind`/`ensureSessionReading`；`hasOwner` 保持 false，旧书 A 的迟到写入仍被接受并覆盖当前书 B 的上下文。 | `src/host/modules/companion/service.ts:98-104` | 已复现 | 每次映射写入（包括同书分支）都要认领/重绑 owner；无 owner reading 不能作为归属已建立。 |

2026-12-23 复检确认 BUG-337～343 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
