# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 全量复审的 BUG-256～278 与复检补录的 BUG-279～291、BUG-292～308 与后续补录的 BUG-309～320 与后续补录的 BUG-321～327 均已修复并移出；以下为继续复检确认的阻塞项。不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式、旧 manifest 无大小过滤与用户自有 `notes/` 目录存在时跳过长笔记恢复/拒绝接管见 [FTR-046](features/FTR-046-backup-restore.md) 与 [FTR-020](features/FTR-020-long-notes.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id，复活继承原主副身份或继任副本（`wasDuplicateOf`），删除主记录按用户数据归属保留有数据一侧，按书额外用户数据只判定不迁移，硬链接不视为同一物理文件）、连续两轮不可读退休、探测代次仅进程内有效、Windows 路径按小写归一化、改名候选限当前根见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、待恢复归属未定时写入只跳历史（正文可写，目录/`.doc`/旧快照保留）、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收、单本 `.book.json` 损坏按目录隔离见 [FTR-025](features/FTR-025-note-history.md)、[FTR-088](features/FTR-088-note-history-binding.md) 与 [FTR-020](features/FTR-020-long-notes.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；会话缺失只按结构化错误码与 retain 的 `unknown session` 识别、`sessions.json` 损坏时书库降级但其他损坏数据报错不覆盖见 [FTR-003](features/FTR-003-companion.md)、[FTR-005](features/FTR-005-companion-panel.md) 与 [FTR-001](features/FTR-001-library.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-23 对 BUG-321～327 修复的复检；以下按 must-fix 标准记录，其余进入 [hardening](hardening.md)。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-328 | 备份长笔记的 `.book.json` 中 `bookId` 只要是非空字符串就放行：`"bad id!"` 等非法格式不会增加 `failures`/`corrupt`，会被当成普通未匹配书跳过；恢复继续清理目标书的长笔记，数据仍会被删除。 | `src/host/modules/backup/long-notes.ts:13-15`、`src/host/modules/backup/long-notes.ts:77-86` | 已复现 | 复用真正的 `bookId` 格式校验；非法格式按损坏组计入 `corrupt` 并在清理目标前中止长笔记恢复。 |
| BUG-329 | 短笔记的逐条校验仍不完整：没有校验必需 `quote`、`kind`、`color` 及可选锚点字段类型；有效壳记录加 `quote: 123` 会通过恢复，之后本地批注搜索抛 `text.toLowerCase is not a function`，工具路径还可能调用无效的 `quote.slice`。 | `src/host/modules/backup/notes.ts:16-24`、`src/host/modules/backup/notes.ts:47` | 已复现 | 按 `NoteRecord` 完整校验所有必需/可选字段类型，或在恢复与存储共用一个校验器。 |
| BUG-330 | `companion.json` 预检只验证顶层 `notes`/`memory`/`roles` 是对象，不校验嵌套 map：如 `memory.books` 是数组或字符串仍通过，随后被归一化为 `{}` 并写回，损坏原字节与未匹配书设置一起丢失。 | `src/host/modules/backup/restore.ts:101-105`、`src/host/modules/companion/settings-store.ts:56-63`、`src/host/modules/companion/settings-store.ts:82-88`、`src/host/modules/companion/settings-store.ts:144-150` | 已复现 | 预检覆盖 `memory.books`、`bookReaders`、`roles.books`、`playPrompts` 等嵌套结构，或使用严格设置加载器；任何写入前报 `data-corrupt`。 |
| BUG-331 | 确认会话返回 `gone` 后，`dropSession()` 还有解绑 RPC 的 await；期间用户选择 `s2`，旧调用返回后仍执行 `forgetSession`/`releaseChat` 清掉新绑定。宿主 `session {sessionId:null}` 也不带预期会话条件，会删除该书当时已有的任意映射。 | `src/client/modules/companion/use-companion.ts:304-308`、`src/client/modules/companion/use-companion.ts:321-330`、`src/client/modules/companion/session-recovery.ts:79-84`、`src/client/modules/companion/session-recovery.ts:137-141`、`src/host/modules/companion/service.ts:63-81` | 已复现 | 解绑 RPC 带上预期 sessionId 做条件更新；每个 await 后重新校验 binding token，过期调用不能 forget/release。 |
| BUG-332 | `ensureSession` 在最后一次 token 检查后还有 provisional `session` RPC、policy/rename 等等待：用户期间选择新会话，旧流程仍会 `rememberSession`/`bindSession` 覆盖；发送阶段又从当前绑定重新起算 token，把旧草稿实际发给新会话。 | `src/client/modules/companion/use-companion.ts:271-278`、`src/client/modules/companion/use-companion.ts:294-300`、`src/client/modules/reader/use-reader-companion.ts:90-92` | 已复现 | 新建流程返回实际创建的 reference/session 并在每个 await 后确认仍是发起时的目标；不能在发送时用当前绑定重算旧尝试的 token。 |
| BUG-333 | 启动补建/首次写入不建立会话归属：host 重启后 `sessions.json` 已把 s1 绑到 B、内存 readings 为空，`syncCompanionContexts`/`ensureSessionReading` 的普通 apply 只建无 `boundBookId` 的条目；旧书 A 随后到达会放行并把 B 的上下文改成 A。 | `src/host/modules/companion/reading-context.ts:136-142`、`src/host/modules/companion/reading-context.ts:190-195`、`src/host/modules/companion/service.ts:205-227`、`src/host/modules/companion/service.ts:84-90` | 已复现 | 启动补建和首次写入从权威 sessions 映射建立 owner；没有 owner 时按不确定/fail-closed 处理，不能视为任意书可写。 |
| BUG-334 | 旧发送的 `prompt` 成功返回后没有 token 校验，仍会 `setChatError('')`、`setDraft('')`、`clearQuote()`；用户已切到新会话并输入内容时，刚输入的草稿与全局 quote 会被清空。 | `src/client/modules/companion/use-companion.ts:331-340` | 已复现 | 成功分支同样校验发起时的绑定 token 后再更新界面；quote 等全局输入状态按实例/绑定作用域处理。 |
| BUG-335 | 新的围栏预扫描把表格、脚注解析会消费的行也算入围栏状态：如表格行以 ``` 开始，扫描器从该行起认为 inFence，块解析却把该行当表格且从未设置 fenceLines，后续内容被忽略，或最终冒出一个空代码块；无闭合时后续正文、章节文本和搜索内容全部消失。 | `src/shared/markdown.ts:53`、`src/shared/markdown.ts:68-79`、`src/shared/markdown.ts:85-95`、`src/shared/markdown.ts:115-125`、`src/shared/markdown-fence.ts:73-78` | 已复现 | 让扫描器与块解析共用同一消费流程或传入已消费行范围；表格/脚注读取的行不得改变围栏状态，补无闭合与有闭合回归。 |
| BUG-336 | 原 HARD-045 的容器状态泄漏现升级为章节丢失：`scanMarkdownFences` 只在行首 0 空格时重置列表容器，列表后 1–3 空格顶层段落后，4 空格围栏被误当列表内代码并吞掉真实标题；以列表标记开头的表头也会被扫描器当作列表容器，造成同样后果。 | `src/shared/markdown-fence.ts:80`、`src/shared/markdown-fence.ts:88-89`、`src/host/modules/reading/formats.ts:104-113` | 已复现 | 容器状态由同一 Markdown 块解析流程驱动，只在真实列表项中建立、列表结束时正确退出；不能独立预扫推断。 |

2026-12-23 复检确认 BUG-321～327 均已修复并移出；P2 加固项记录于 [hardening](hardening.md)。

## 高优先级（P0）

当前没有已确认的 P0 缺陷。

## 中优先级（P1）

当前没有已确认的 P1 缺陷。
