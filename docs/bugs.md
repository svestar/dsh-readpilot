# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 均已修复并移出；以下为继续复检发现仍未闭环的项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-21 对 BUG-292～308 修复的复检；以下为未闭环项。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-309 | `.book.json` 是合法 JSON 但缺少字符串 `bookId`（如 `{}`、`{"bookId":123}`）时，`readBookMeta` 返回 null 且不报错，`findBookDir` 的 `uncertain` 仍为 false，长笔记探测得到零笔记；删除重复书仍成功并留下孤儿笔记目录，`create` 还会新建第二个目录。 | `src/host/modules/notes/files/paths.ts:208-212`、`src/host/modules/notes/files/paths.ts:227-241`、`src/host/modules/library/duplicate.ts:60-64` | 已复现 | 对 `.book.json` 做结构校验；缺 `bookId`/类型错误按 `data-corrupt` 或不确定处理，不得当成“无笔记”；补真实 store 的删除/创建回归。 |
| BUG-310 | 备份中的长笔记 `.book.json` 损坏时虽记入 `failed` 并跳过该组，但 `remapLongNotes` 仍先删除每个匹配目标书的全部现有长笔记目录再写入幸存组；恢复返回成功并带 `failed`，目标书原有长笔记已被删掉。 | `src/host/modules/backup/notes.ts:107-108`、`src/host/modules/backup/notes.ts:147-155` | 已复现 | 匹配目标存在损坏组时不得先清理原笔记；应整项失败/回滚，或保留原目录直到能完整替换。 |
| BUG-311 | `reportSessionFailure` 在 `await sessionGone(...)` 后无条件 `releaseChat()` 并 `invalidateSession(bookId)`，未复查当前绑定；旧会话 s1 的 `alive:false` 迟到时，用户新选的 s2 会被释放并从宿主解绑。`alive:true` 的失败路径也会把旧错误写到新会话上。 | `src/client/modules/companion/use-companion.ts:118-126`、`src/client/modules/companion/use-companion.ts:142`、`src/client/modules/companion/use-companion.ts:186-190` | 已复现 | 让异步确认携带 binding/attempt token，返回后再次验证当前仍为该会话；过期的确认不得释放/解绑新绑定。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-312 | 备份条目是合法 JSON 但结构错误时仍会破坏本地数据：短笔记为 `{}`/`null` 时 `parsed` 为 null，但目标批注仍被删除且 `failed` 为空；长笔记 `.book.json` 缺少字符串 `bookId` 时被静默跳过。 | `src/host/modules/backup/notes.ts:30-41`、`src/host/modules/backup/notes.ts:107-110` | 已复现 | 验证数组/对象 schema；结构错误要报告失败并禁止删除本地数据。 |
| BUG-313 | 恢复仍会用默认设置覆盖损坏的目标 `companion.json`：`updateCompanionSettings` 以非严格模式读取并写回，即使没有任何书匹配，也会把损坏文件替换成默认设置，丢失原设置与可修复字节。 | `src/host/modules/backup/restore.ts:119-121`、`src/host/app.ts:57-58`、`src/host/modules/companion/settings-store.ts:138-143` | 已复现 | 恢复预检使用严格读取；损坏时保留字节并失败或跳过写入，不以默认值覆盖。 |
| BUG-314 | 一个无关目录的 `.book.json` 损坏会使所有尚无笔记目录的书 `list`/`create` 失败：`requireBookDir` 只要看到全局 `uncertain` 就抛 `data-corrupt`，没有把不确定性限定到对应书。 | `src/host/modules/notes/files/paths.ts:245-250`、`src/host/modules/notes/files/store.ts:103-112`、`src/host/modules/notes/files/probe.ts:25` | 已复现 | 将目录匹配/完整性校验限定到请求的 bookId；损坏目录只阻塞其所属书，或明确报全局警告但不阻断无关书。 |
| BUG-315 | 会话代次表上限 200 的淘汰会重新打开旧写入窗口：被淘汰 id 读回 `undefined`，与从未释放的会话捕获值相等，旧书迟到写入可重新加入上下文；等待中的合法写入也可能被静默丢弃，淘汰后释放计数归 1 还可能让旧代次重新匹配。 | `src/host/modules/companion/reading-context.ts:92-97`、`src/host/modules/companion/reading-context.ts:105`、`src/host/modules/companion/reading-context.ts:158`、`src/host/modules/companion/reading-context.ts:166-169` | 已复现 | 使用不复用的全局单调代次/墓碑并在有待处理写入时禁止淘汰；不能把缺失与已释放混为同一值。 |
| BUG-316 | `sessionAlive` 只检查归档 id，真正被删除的非归档会话仍返回 alive=true；`reportSessionFailure` 永远走失败分支，`ensureSession` 继续绑定旧 id 并失败，无法进入新建会话路径，发送一直卡住。 | `src/client/modules/companion/use-companion.ts:118-126`、`src/host/modules/companion/service.ts:92-97`、`src/client/modules/companion/session-recovery.ts:86` | 已复现 | 提供能确认会话真实存在的权威检查（DSH session 列表/查询）；确认删除后强制新建，不能让发送停在不存在的会话上。 |
| BUG-317 | 客户端先把代码 span 预切分、再在剩余片段跑行内正则，破坏跨 span 的 Markdown：加粗、链接、图片的标签/alt 中出现行内代码 span 时，不再生成 `<strong>`、链接或图片节点，退回字面文本或破图。 | `src/client/modules/markdown/render.ts:25-36`、`src/client/modules/markdown/render.ts:39-40` | 已复现 | 用能处理嵌套的 inline tokenizer/AST，或先识别完整链接/强调/图片再嵌代码 span；补这些组合的渲染用例。 |
| BUG-318 | 大段落用 `nodes.push(...inlinePlain(...))` 展开参数会触发 `RangeError`；约 320KB 段落可生成 16 万子节点并达到 V8 参数上限，阅读面板进入渲染失败。 | `src/client/modules/markdown/render.ts:30`、`src/client/modules/markdown/render.ts:35` | 已复现 | 改用循环 push 或 concat 合并数组，避免展开大数组。 |
| BUG-319 | 围栏前导空白全局限制为 0–3 空格后，列表内 4 空格缩进的合法围栏代码块不再被解析为代码；解析器没有先扣除列表容器缩进。 | `src/shared/markdown-fence.ts:9-10`、`src/shared/markdown.ts:63-80` | 已复现 | 在容器上下文内判断围栏缩进，或至少按列表缩进归一化后再匹配；补列表嵌套围栏用例。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-320 | 图片目的地文件名本身含成对反引号时被误判为代码 span 而不重写；CommonMark 中反引号属于路径字面量，结果图片仍为相对路径。 | `src/host/modules/reading/markdown-images.ts:22-23` | 已复现 | 从 code-span 检测中排除链接/图片目的地与标题，或改成真正的 inline 解析。 |

2026-12-21 复检确认 BUG-292～308 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
