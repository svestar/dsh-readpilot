# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291 均已修复并移出；以下为复检发现仍未闭环的项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-20 对 BUG-279～291 修复的复检；以下为未闭环项。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-292 | `BUG-282` 的 fail-closed 仍被生产长笔记路径绕过：数据检查只在 `noteFiles` 抛错时视为“有数据”，但生产 `store.list` 对文件读取/目录读取错误吞掉并返回 `[]`；长笔记不可读或 `.book.json` 损坏时，重复删除仍成功，原书文件被删而笔记目录留下。 | `src/host/modules/library/duplicate.ts:52-58`、`src/host/modules/notes/files/store.ts:90-113`、`src/host/app.ts:77-80`、`src/host/modules/notes/files/paths.ts:213-232` | 已复现 | 让 store 暴露不确定性或抛错，数据探测遇到任何读取失败按有数据处理；测试使用真实 store 而不是只注入抛错函数。 |
| BUG-293 | 备份恢复仍用宽松 `readJson` 读取 `progress.json`/`library-meta.json` 并写回：损坏文件被当 `{}`，恢复后未匹配书的进度、标签/评分全部丢失；回滚也复用同一宽松写入。 | `src/host/modules/backup/restore.ts:87`、`src/host/modules/backup/restore.ts:100`、`src/host/modules/backup/restore.ts:195-202` | 已复现 | 恢复/回滚使用严格读，先保存原字节并中止或显式报告损坏，不以 `{}` 覆盖。 |
| BUG-294 | `sessions.retain: unknown session` 被直接当作会话已删除：DSH 在 session list 尚未就绪或失败、summary 缓存为空时也会抛出该消息，导致有效会话绑定被解绑、映射被清除。 | `src/client/modules/companion/session-recovery.ts:12`、`src/client/modules/companion/session-recovery.ts:31-37`、`src/client/modules/companion/use-companion.ts:129-137`、`src/client/modules/companion/use-companion.ts:180-184` | 已复现 | retain 缓存 miss 需以 authoritative 状态确认（list ready、sessionAlive/sessionBook），确认前按普通加载失败处理并保留映射。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-295 | 重复删除只复核保留侧内容，不复核被删侧：扫描后把被删文件改写为唯一内容，删除仍成功，用户被告知是重复的文件里独有的内容被删掉。 | `src/host/modules/library/duplicate.ts:87-108`、`src/host/modules/library/duplicate.ts:123-138` | 已复现 | 删除前同时验证两侧当前内容键/指纹；任一侧与索引内容不符时拒绝并提示重新扫描。 |
| BUG-296 | 损坏的 `sessions.json`/`companion.json` 上游降级为 `{}`/默认设置，重复数据探测因此把该书的会话绑定/伴读设置当成“无数据”，允许删除仍持有这些数据的书。 | `src/host/app.ts:82-86`、`src/host/modules/companion/settings-store.ts:126-140`、`src/host/modules/library/duplicate.ts:44-58` | 已复现 | 数据探测使用严格读取或显式的“数据损坏/有数据”状态，不能让降级空对象授权破坏性删除。 |
| BUG-297 | 损坏或不可读的 `.book.json` 被当成“无笔记”：`findBookDir` 跳过该目录，随后创建/恢复长笔记会新建第二个目录，旧笔记被静默孤立。 | `src/host/modules/notes/files/paths.ts:224-229`、`src/host/modules/notes/files/paths.ts:238-248` | 已复现 | 每个 `.book.json` 错误按该书报 `data-corrupt`/IO 错误，不创建第二个目录；隔离到单本书而非静默跳过。 |
| BUG-298 | 备份中一个损坏的 `.book.json` 会让整个恢复失败：长笔记/短笔记分组直接 `JSON.parse`，其他书也无法恢复，且错误是未分类普通 Error。 | `src/host/modules/backup/notes.ts:30`、`src/host/modules/backup/notes.ts:97` | 已复现 | 按书/条目隔离损坏，恢复其余部分并报告失败项；错误走结构化错误码。 |
| BUG-299 | 目标已有空的无标记 `notes/` 目录时，备份恢复静默丢弃所有长笔记；恢复逻辑拒绝所有无标记目录，而 `ensureRoot` 认为不存在/空目录可接管。 | `src/host/modules/backup/notes.ts:126-127`、`src/host/modules/notes/files/paths.ts:188-198` | 已复现 | 共享同一所有权判定：空/插件所有目录可接管，只有含用户内容的无标记目录才拒绝。 |
| BUG-300 | v0.8.0 已误写入 marker 的用户 `notes/` 目录升级后仍被扫描排除：`ensureRoot`/扫描只检查 marker 存在就跳过，修复只阻止新的接管，旧数据没有恢复/提示路径。 | `src/host/modules/notes/files/paths.ts:192`、`src/host/modules/library/book.ts:176-180` | 代码审查 | 对 marker 存在但顶层含用户书籍文件的目录提供检测/冲突提示或一次性恢复策略。 |
| BUG-301 | 改绑后迟到的旧书上下文写入仍会被接受：`release` 后 `rebind` 清除 `released`，迟到的 companionContext 只检查 `released`，不验证会话当前绑定的书；旧书上下文覆盖新书。 | `src/host/modules/companion/service.ts:82-89`、`src/host/modules/companion/reading-context.ts:89-94`、`src/host/modules/companion/reading-context.ts:150-161` | 已复现 | 写入时校验会话当前 bookId/代次；改绑后的旧书请求必须丢弃。 |
| BUG-302 | 客户端 Markdown 渲染器仍未实现反引号长度配对：Host 已按 CommonMark 跳过代码 span 中图片，但渲染器只识别单反引号，`` `` `![a](x.png)` `` `` 等仍会把相对路径渲染成破图。 | `src/client/modules/markdown/render.ts:18` | 已复现 | 共享 code-span 分词规则，按反引号长度配对渲染行内代码。 |
| BUG-303 | `codeSpanRanges` 对大量不同长度反引号且无闭合的输入呈平方复杂度：2MB 段落单次约 5 秒，`chapter()` 还会调用两遍，阻塞宿主事件循环。 | `src/host/modules/reading/markdown-images.ts:30-59`、`src/host/modules/reading/open.ts:110-118` | 已复现 | 预计算/索引下一条匹配 run 或使用线性 tokenizer，避免每次失败重新扫描后缀。 |
| BUG-304 | 图片重写只检查匹配起点是否在代码 span 内：若代码 span 从 alt 内开始并覆盖目的地，图片仍会被重写，破坏代码 span 内容不变量。 | `src/host/modules/reading/markdown-images.ts:15-17` | 已复现 | 检查目的地或整个图片匹配范围与代码 span 是否相交，而非只检查起点。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-305 | `cleanupBlankSessions` 直接删除 readings/contexts/readOnlySessions，绕过上下文写入队列；排队中的迟到写入可重新加入已归档/解绑会话的上下文。 | `src/host/modules/companion/service.ts:260-267` | 已复现 | 清理也通过同一 per-session writer/release 机制，或递增会话代次。 |
| BUG-306 | `configure` RPC 在组件卸载后迟到调用 `setScreen({kind:'library'})`，仍会通过 `rememberReaderScreen` 改写全局 reader screen 缓存，影响下次挂载/侧栏。 | `src/client/modules/reader/use-reader-panel.ts:216-228`、`src/client/modules/reader/use-reader-state.ts:13-24` | 已复现 | 卸载/新实例使 configure 请求 token 失效；全局缓存写入前校验实例仍活跃。 |
| BUG-307 | `reading-context.ts` 的 `released` 集合对从未重新绑定的会话不会清理，进程生命期内持续增长。 | `src/host/modules/companion/reading-context.ts:74` | 代码审查 | 在清理空白会话/会话删除时回收该标记，或使用代次映射。 |
| BUG-308 | 文档与围栏边界误差：FTR-002 接口表与 FTR-033 索引行丢失仍存在的符号；共享围栏解析接受任意前导空白，比 CommonMark 的 ≤3 空格更宽。 | `docs/features/FTR-002-reading.md:11`、`docs/features/index.md:42`、`src/shared/markdown-fence.ts:9-10` | 代码审查 | 恢复符号表条目；将前导空白限制到 CommonMark 规则并补测试。 |

来源：2026-12-20 全量复审与修复复检；P2 记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
