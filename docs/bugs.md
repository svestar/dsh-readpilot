# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 与后续补录的 BUG-328～336 与后续补录的 BUG-337～343 与后续补录的 BUG-344～348 与后续补录的 BUG-349～351 与后续补录的 BUG-352～354 与后续补录的 BUG-355～359 与后续补录的 BUG-360～364 与后续补录的 BUG-365～367 与后续补录的 BUG-368～369 与后续补录的 BUG-370～371 与后续补录的 BUG-372～373 与后续补录的 BUG-374～375 与后续补录的 BUG-376 均已修复并移出；以下为全量复审确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-24 全量复审；按发布阻塞口径记录，其余发现进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-377 | `AGENTS.md` 受管标记配对错误会删除用户内容或无限追加。分别 `indexOf(BEGIN)`/`indexOf(END)` 后只检查 `end > begin`；孤立 BEGIN 会先被追加完整块，下一次把孤立 BEGIN 到追加 END 之间的用户文本全部替换；BEGIN 前的孤立 END 会让每次同步再追加一份块。workspace skills 有同型配对逻辑。 | `src/host/modules/library/workspace-prompt.ts:78-89`、`src/host/modules/library/workspace-skills.ts:24-29` | 已复现（真实 `createReaderApi`） | 只识别完整、非嵌套的受管块；标记畸形时保守追加/报告，不得跨用户文本配对；补孤立 BEGIN/END 的两次同步用例。 |
| BUG-378 | 同路径内容变化时不迁移、也不标未对应，旧 chapterId 会无提示恢复到同 id 新章节。迁移只在 parserVersion 变化且 mtime/size/contentKey 全部一致时运行；同路径替换后 contentKey 变化，章节 id 常仍按位置生成，`openProgressTarget` 只按 id 存在使用旧 fraction，批注也未标 unresolved。mtime 变化但 contentKey 相同的升级迁移同样被 mtime 条件拦截。 | `src/host/modules/reading/parse.ts:29-53` | 已复现（真实 `service.open`） | 对同路径内容变化做章节映射或统一标记未对应；至少比对 chapterTitle/引文；同内容只变 mtime 时迁移判断应只看 contentKey。 |
| BUG-379 | 动作历史回执不随书切换清理，可在书 B 撤销书 A 的写操作。receipts state 不随 `bookId` 重置，poll effect 也不因 bookId 重排；undo 只发送 receiptId，host 按回执自身 bookId 执行删除笔记/标签。 | `src/client/modules/reader/use-action-receipts.ts:24-60`、`src/client/modules/companion/idle-poll.ts:22-42`、`src/host/modules/actions/store.ts:34-105`、`src/host/modules/actions/service.ts:53-99` | 已复现（hook 路径） | bookId 变化清空 receipts/primed/lastKey 并重启或立即拉取；用请求代次丢弃迟到响应；undo 带当前 bookId，host 校验回执归属。 |
| BUG-380 | 未完成的 `openNoteEditor` 在切书后落地，会把旧书选区写进新书。`selectionFields` 等待 `chapter` RPC 后直接 `setNoteEditor`，没有 await 后 book/token 校验；`saveNote` 用当前新书 bookId 加旧书 chapter/offset/quote，host 字段形状校验会接受。 | `src/client/modules/notes/use-notes.ts:174-187`、`src/client/modules/notes/use-notes.ts:222-249`、`src/client/modules/reader/ReaderPanelView.ts:194-208` | 已复现（hook 路径） | await 后按发起 bookId/token 校验，切换或卸载则丢弃编辑状态；保存前再次确认选区与当前书一致。 |
| BUG-381 | 备份恢复可经 `notes` symlink/junction 删除并写入目标库之外。`backupRestore` 只对书库根做 realpath，`remapLongNotes` 仍用 `join(libraryDir,'notes')`；`ensureNotesRootOwnership`/`targetNoteDirs` 不检查 symlink，后续 `rm` 和写入落在外部目录。 | `src/host/modules/backup/index.ts:41-48`、`src/host/modules/backup/long-notes.ts:111-155`、`src/host/modules/notes/files/paths.ts:178-212` | 已复现（真实 `backupRestore`） | 对 notes 根做 lstat/realpath containment 校验；拒绝或约束 symlink/junction 目标，保证所有删除和写入都在目标书库 realpath 内。 |

2026-12-23 复检确认 BUG-370～371 与 BUG-372～375 与 BUG-376 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
