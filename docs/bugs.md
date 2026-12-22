# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-21 对 BUG-309～320 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-321 | 备份里的长笔记组缺少 `.book.json` 时被直接跳过：既不汇总为失败，也不增加损坏计数；随后恢复仍清理所有匹配目标书的现有笔记。恢复返回成功，但目标书原有长笔记已被删除。 | `src/host/modules/backup/long-notes.ts:62-63`、`src/host/modules/backup/long-notes.ts:121-124` | 已复现 | 缺少归属文件也按损坏/失败处理并计入损坏组；有损坏组时先整项跳过长笔记恢复，不得进入目标清理。 |
| BUG-322 | 短笔记备份只校验外层是数组，不校验元素：`[null]`、`[{}]` 等会覆盖目标书的有效批注，计数为已恢复且没有 `failed`；之后 `notes.list` 还可能因读取无效元素抛错。 | `src/host/modules/backup/notes.ts:31-38`、`src/host/modules/backup/notes.ts:44-48` | 已复现 | 校验每个批注记录的结构与字段；结构错误在删除目标文件前报告失败并跳过写入。 |
| BUG-323 | 恢复预检只校验 JSON 语法，不校验根结构：`companion.json` 为 `[]` 等合法 JSON 时通过 `readJsonStrict`，随后被默认设置覆盖；`progress.json`/`library-meta.json` 也有同样的数组/标量结构缺口。 | `src/host/modules/backup/restore.ts:88-90`、`src/host/modules/companion/settings-store.ts:144-151` | `companion.json` 已复现；`progress`/`library-meta` 同路径为代码审查 | 严格读取同时做根类型/字段校验；损坏时在任何写入前中止并保留原字节。 |
| BUG-324 | `.book.json` 的 `bookId` 只校验为字符串，`{"bookId":""}` 会被当成归属其他书的合法记录；`.book.json` 完全缺失时也直接返回 null。这两种情况都不会置 `uncertain`，删除重复书仍可能把它们当“确定无笔记”，创建笔记还会另建目录。 | `src/host/modules/notes/files/dirs.ts:20-22`、`src/host/modules/notes/files/dirs.ts:62-68` | 已复现 | 用 bookId 格式校验而非仅 `typeof`；有命名约定匹配但缺归属/归属无效的目录按 `uncertain`/`data-corrupt` 处理。 |
| BUG-325 | 迟到的 `sessionAlive(false)` 确认仍未按当前绑定/实例限定：`send`/`ensureSession` 在 await 后无条件释放并新建，旧会话确认会清掉用户新选会话；组件卸载只 dispose，不递增 `bindEpoch`，旧实例确认还能解绑新挂载实例刚建立的映射。 | `src/client/modules/companion/use-companion.ts:123-133`、`src/client/modules/companion/use-companion.ts:270-281`、`src/client/modules/companion/use-companion.ts:334-348`、`src/client/modules/companion/use-companion.ts:93-100` | 已复现 | 每次异步确认携带 binding/attempt token，await 后和卸载时都校验或失效；只有仍在当前绑定、当前实例的确认才可释放/解绑。 |
| BUG-326 | 改绑只记录最近一个 `previousBookId`：A→B→C 后，迟到的 A 请求不再匹配旧书守卫，会覆盖 C 的 reading/context。若改绑时内存中缺少 reading，`previousBookId` 为空，连第一次旧书请求也放行。 | `src/host/modules/companion/reading-context.ts:200-202`、`src/host/modules/companion/reading-context.ts:140-141` | 已复现 | 改为按会话记录完整绑定代次/历史或绑定 token，不只保留上一本书；改绑时无论是否已有 reading 都要使旧 token 失效。 |
| BUG-327 | 章节切分仍用原始行匹配围栏，没有采用块解析器的列表容器缩进归一化：列表内 4 空格缩进的合法围栏代码块会被切开，代码里的 `# Fake heading` 变成伪章节，真实章节丢失代码正文。 | `src/host/modules/reading/formats.ts:104-121` | 已复现 | 让 `splitMarkdownChapters` 与 `parseMarkdownBlocks` 共用容器感知的围栏解析，先按列表缩进归一化再切章。 |

2026-12-21 复检确认 BUG-309～320 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
