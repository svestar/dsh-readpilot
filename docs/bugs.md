# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278（7 条 P0、16 条 P1）已全部修复并移出；以下为复检发现未闭环的项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复见 [FTR-046](features/FTR-046-backup-restore.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收见 [FTR-025](features/FTR-025-note-history.md) 与 [FTR-088](features/FTR-088-note-history-binding.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-20 对 BUG-256～278 修复的复检；以下为仍未闭环的项。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-279 | `reader_notes` 的 `write`/`append` 仍把完整 `args` 传给 `createDraft`，但旧正文读取使用 `args.id`；同时传入已声明的 `id=A` 和未声明的 `noteId=B` 时，实际写入 B、回执却记录恢复 A。自动应用后撤销会把 A 恢复成旧内容（并覆盖用户后来对 A 的修改），B 保留工具写入内容；只传 `noteId` 时则没有撤销记录。 | `src/host/modules/notes/tools.ts:139-150`、`src/host/modules/notes/draft-handlers.ts:61-63` | 已复现 | 像 `reader_mark` 一样仅透传已声明字段，并以最终解析出的目标 id 读取旧正文和生成回执；补 `id`+`noteId` 组合注入测试。 |
| BUG-280 | 缺失会话判断只接受 `session-not-found`，但 DSH 运行时实际使用 `session/not-found` 或抛出 `sessions.retain: unknown session` 的普通 Error；会话被删除后无法识别，旧映射和 prompt 上下文不会释放，发送恢复也不会触发。 | `src/client/modules/companion/session-recovery.ts:7-12`、`src/client/modules/companion/use-companion.ts:131`、`src/client/modules/companion/use-companion.ts:182`、`src/client/modules/companion/use-companion.ts:339` | 已复现 | 按真实 DSH 错误码/错误形状识别缺失会话，并用适配层测试覆盖；不要用插件私有 `session-not-found` 代替。 |
| BUG-281 | 已确认会话缺失后的发送重试仍复用旧渲染的 `ensureSession`；`activeSessionId` 还是被删会话，重新 `bind` 失败后直接抛错，第二次 `prompt` 不会执行，FTR-005 的“重试一次”仍被破坏。 | `src/client/modules/companion/use-companion.ts:259-272`、`src/client/modules/companion/use-companion.ts:289-345` | 已复现（逻辑路径） | 确认会话缺失后清空绑定并用新会话执行重试；处理旧闭包/旧 render 的状态，补删除会话后发送用例。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-282 | 重复删除的数据检查仍不完整：只检查记忆卡/角色卡当前内容，遗漏 `memory/.history/<bookId>`、`roles/.history/<bookId>`；长笔记读取失败又被吞掉当“无长笔记”。带历史或读失败的副本会被判无数据并删除，数据变为孤儿。 | `src/host/modules/library/book-data.ts:44-50`、`src/host/modules/library/duplicate.ts:52-57` | 已复现 | 纳入记忆/角色历史目录检查；任何额外数据读取失败按“有数据”处理，不得 fail-open。 |
| BUG-283 | 重复删除只对替换文件做 stat/realpath，不重新核对内容身份：副本在扫描缓存窗口被外部改写时，删除主记录会丢失原内容；副本被替换成指向主文件的符号链接时，`realpath` 会把同一物理文件当作另一副本，删除后实际物理文件也消失。 | `src/host/modules/library/duplicate.ts:95-110` | 已复现 | 删除前重新验证内容键/内容身份，拒绝符号链接或解析到同一物理文件的“替换”；保持“不删最后一个物理副本”的保证。 |
| BUG-284 | 严格 JSON 错误没有按存储/书隔离：`sessions.json` 损坏会让 library state/rescan 全部失败，某本书 `.book.json` 损坏会阻塞所有长笔记操作；同时 `progress.json`、`library-meta.json`、`settings.json` 仍会把损坏数据当默认值并在下次写入覆盖。 | `src/host/lib/fs-json.ts:42-46`、`src/host/modules/companion/session-store.ts:5-7`、`src/host/modules/notes/files/paths.ts:226-239`、`src/host/modules/reading/progress-store.ts:19-21`、`src/host/modules/library/meta-store.ts:121-139`、`src/host/modules/library/settings.ts:29-36` | 已复现 | 为各 store 提供稳定错误码和按书/按 store 的隔离；剩余用户数据文件也改为损坏即报错或先备份，不静默覆盖。 |
| BUG-285 | `notes/` 目录保护只覆盖恢复路径：用户已有 `notes/` 目录时恢复会跳过标记，但之后正常创建任意长笔记仍由 `ensureRoot` 写入 `.dsh-readpilot-notes`，下一次扫描仍会隐藏该目录里的书。 | `src/host/modules/notes/files/paths.ts:209-218`、`src/host/modules/library/book.ts:176-183` | 已复现 | 只在目录确由插件创建/拥有时写 marker；已有用户目录时使用其他隔离方式或拒绝自动接管。 |
| BUG-286 | 恢复队列覆盖仍不完整：progress/presets 已走共享写入队列，但短笔记、长笔记、memory/role 恢复仍直接 `rm`/`writeFile`；与正常编辑并发时会互相覆盖恢复内容。 | `src/host/modules/backup/notes.ts:9-29`、`src/host/modules/backup/notes.ts:58-132`、`src/host/modules/backup/notes.ts:156-209` | 代码审查 | 复用各 store 的 enqueueWrite 键，或恢复期间建立全局写入屏障。 |
| BUG-287 | `openToken` 只在 `openBook`/`backToLibrary` 时递增；组件卸载后迟到的 `open` 响应仍会 `rememberReaderScreen`，覆盖全局当前屏缓存，影响下次挂载恢复和侧栏读取。 | `src/client/modules/reader/use-reader-view.ts:72`、`src/client/modules/reader/use-reader-view.ts:175-227` | 已复现 | 卸载时也使 open token 失效；旧请求不得修改全局 reader screen 缓存。 |
| BUG-288 | 已解绑会话的上下文清理可被迟到的 `companionContext` 写入覆盖；较早 apply 在清理后继续写 readings/contexts，旧会话重新获得该书上下文。 | `src/host/modules/companion/service.ts:61-80`、`src/host/modules/companion/reading-context.ts:63-125` | 已复现 | 与 per-session 写入串行化，或在写入前重新校验当前绑定并带代次。 |
| BUG-289 | 图片版本映射拒绝 book 目录外的相对路径，但 library 内的 `../images` 仍可通过资源守卫；该图片 URL 回退到书内容键，替换图片后仍命中一年 immutable 缓存。 | `src/host/modules/reading/open.ts:138-161`、`src/host/modules/reading/assets.ts:179-189` | 已复现 | 以 library 根解析/验证并生成图片内容版本；补嵌套 book 引用 `../images` 用例。 |
| BUG-290 | 行内代码扫描不遵循反引号长度/结构规则：alt/title 含反引号的有效图片不再重写；多反引号代码 span 内的图片却仍会被重写，渲染和内容都被改变。 | `src/host/modules/reading/markdown-images.ts:2-20` | 已复现 | 使用完整的 CommonMark code-span 分词规则，或按位置跳过真正的代码 span。 |
| BUG-291 | 围栏开始语法在章节切分与块解析之间不一致：带 title/info string 的 ` ``` ` 围栏被章节切分当作代码，块解析却因 info string 规则不认而继续解析标题和图片；`~~~` 扩展后也有同样问题。 | `src/host/modules/reading/formats.ts:44`、`src/host/modules/reading/formats.ts:116-120`、`src/shared/markdown.ts:78` | 已复现 | 两个模块共用同一围栏解析器，按 CommonMark 的 info string 与开闭规则统一行为。 |

来源：2026-12-20 全量复审；P2 记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
