# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-328～336 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-337 | 新的批注校验只接受当前 `NoteRecord` 必需形状，拒收存储仍支持的旧记录：缺 `kind`/`color`/`annotation`，或旧 `kind` 为 `note`/`highlight`。存储会归一化这些记录并正常读取，导出也原样打包，但备份恢复把它们判为 `data-corrupt` 并跳过（`notes: 0`），旧批注实际没有恢复。 | `src/host/modules/backup/notes.ts:23-37`、`src/host/modules/notes/store.ts:87-100`、`docs/features/FTR-018-marks.md:19` | 已复现 | 校验应以存储归一化后的结果为准，接受缺省 `kind`/`color`/`annotation` 及旧 `note`/`highlight`；补旧形状记录从备份恢复的回归。 |
| BUG-338 | 目标 `companion.json` 的旧版 `roles.books[id] = false` 被预检判为损坏：`false` 是文档支持的旧迁移输入（跟随全局），`loadCompanionSettings` 可正常读取，但 `roleBookSourceOf(false)` 为 undefined，`backupRestore` 整次以 `data-corrupt` 中止。 | `src/host/modules/companion/settings-store.ts:123`、`src/host/modules/backup/restore.ts:106` | 已复现 | 允许旧布尔 `false`，或预检复用与 `loadCompanionSettings` 相同的归一化规则；补“目标自身含旧布尔角色设置”时恢复成功的用例。 |
| BUG-339 | 被表格解析消费的行绕过列表容器退出判断：列表容器内开始的表格在无缩进下一行处结束列表，但表格循环没有重置 `containerIndent`；后续顶层 4 空格围栏被剥成合法围栏，`# 第二章` 被当代码装进第一章，真实章节在切分中消失。 | `src/shared/markdown.ts:100-144` | 已复现 | 消费表格行时也执行容器缩进退出判断（或由统一解析流程维护容器），并补表格结束后 4 空格围栏的章节用例。 |
| BUG-340 | 过期的 `ensureSessionReading` 快照会在改绑后重新抢回 owner：读取 sessions 映射后 await `books()`/`progress()` 期间用户把同一会话改绑到 C；旧调用恢复后仍写 `ownerBookId: book-b`，覆盖 C。之后旧书 B 的写入被接受、当前书 C 的写入被拒。 | `src/host/modules/companion/reading-context.ts:200`、`src/host/modules/companion/service.ts:174-201` | 已复现 | owner claim 应在 sessions 写入队列内对照最新映射，且不得用早先快照覆盖已有更新 owner；补 ensureSessionReading 与改绑竞态测试。 |
| BUG-341 | 启动同步是 fire-and-forget，旧书 A 的 live write 可先创建无 `boundBookId` 的 reading；`syncCompanionContexts` 因 `readings.has(s1)` 直接跳过，`ensureSessionReading` 也提前返回已有 reading，owner 永不补建，之后 A 的写入持续被接受（尽管 sessions 映射到 B）。 | `src/host/modules/companion/service.ts:214`、`src/host/modules/companion/reading-context.ts:147`、`src/host/modules/companion/service.ts:175-176`、`src/host/modules/companion/index.ts:51` | 已复现 | 启动同步/首次写入的 owner 判定必须与 sessions 映射原子化；不能仅因 reading 已存在就跳过补建，无 owner 时按不确定处理。 |
| BUG-342 | 同一绑定下发送成功仍会清掉发送期间的新输入：用户发送 s1 的慢请求后在 textarea 输入新草稿并附加引用，token 因仍是同一 epoch/session/book 而匹配，成功分支仍执行 `setDraft('')` 和 `clearQuote()`，删掉未发送内容。 | `src/client/modules/companion/use-companion.ts:343-347`、`src/client/modules/companion/ChatContent.ts:82-95`、`src/client/modules/companion/conversation-quote.ts:10` | 已复现 | 只清空仍等于提交快照的输入；quote 按实例/绑定作用域处理或禁用发送中输入，避免成功回调覆盖后来编辑。 |
| BUG-343 | `selectConversation` 的 `sessionAlive`/`session` 等待期间没有 binding token 检查：发送流程先创建并绑定 s-new，旧选择返回后仍本地 `bindSession`/`rememberSession(s2)`；宿主仍指向 s-new，s2 的上下文已释放，UI 与宿主会话归属不一致。 | `src/client/modules/companion/use-companion-sessions.ts:139-160`、`src/client/modules/companion/use-companion.ts:244-263`、`src/host/modules/companion/service.ts:54-92` | 已复现 | 为选择流程增加 mutation generation 并在每个 await 后检查；忽略过期选择，或让宿主 bind 以预期旧映射做 compare-and-set。 |

2026-12-23 复检确认 BUG-328～336 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
