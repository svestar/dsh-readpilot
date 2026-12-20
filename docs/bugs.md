# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 前八轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式且旧 manifest 无大小过滤见 [FTR-046](features/FTR-046-backup-restore.md)；书库未扫描旧记录按路径存在性判定，仅确认消失才释放 duplicateOf 并清理旧主记录，权限/临时错误保留关系见 [FTR-045](features/FTR-045-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、书内 `data-dsh-readpilot*` 属性清洗剥离与仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突重分配、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、GC 读取失败保守保留与待恢复项暂停回收见 [FTR-025](features/FTR-025-note-history.md)；搜索 fallback 名称为任意非空 provider、内置 semantic/hybrid 降级标 literal 而自定义来源保留自身 provider/mode 并使用通用降级文案见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-20 对修复提交 `9839bbc..4964047` 的第九轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-216 | 书库根目录或卷暂时不可用时清空主记录与副本关系：扫描根无法读取时 `walk` 吞掉错误返回空书目，随后对每个索引路径 stat 得到 ENOENT 并把全部记录当作消失，释放 `duplicateOf`、删除旧主记录；目录恢复后记录会以新的路径哈希 id 出现（同内容多文件时可能被标副本），原 id 关联的笔记/进度/标签被孤立。 | `src/host/modules/library/index-store.ts:84-100`、`src/host/modules/library/index-store.ts:237-247`、`src/host/modules/library/scan.ts:85-89`、`src/host/modules/library/book.ts:170-177` | 已复现 | 扫描前确认根目录可访问；祖先路径错误不能判文件消失，根不可访问时保留整个索引。 |
| BUG-217 | id 冲突的历史迁移失败仍会发布隐藏笔记并删除其历史：`retargetSnapshots` 失败只设置 `uncertain`，却仍把新 id 笔记改为可见、把历史目录改名为新 id；后续按快照旧 id 校验绑定并裁剪历史。另在改写笔记 id 后才改名历史，中间崩溃会让重试看不到冲突而跳过迁移。 | `src/host/modules/notes/files/recovery.ts:239`、`src/host/modules/notes/files/recovery.ts:247`、`src/host/modules/notes/files/recovery.ts:254-259`、`src/host/modules/notes/files/history.ts:29-32` | 已复现 | 全部迁移成功后才将新身份/历史作为提交点；失败保留隐藏笔记与旧历史，支持重试；补快照改写失败用例。 |
| BUG-218 | `<title>` 的 RCDATA 实体往返仍可绕过 EPUB 错误属性清洗：实体解码后 `<title>` 文本里的 `</title><div data-dsh-readpilot-media-error=...>` 经 `outerHTML` 原样输出，清洗循环看不到元素，浏览器重新解析后生成了带保留属性的真实节点，可伪造错误页并绕过 URL 重写插入远程资源。 | `src/host/modules/reading/visual/epub/document.ts:117`、`src/host/modules/reading/visual/epub/document.ts:124-156`、`src/host/modules/reading/visual/epub/document.ts:168` | 已复现 | 序列化后重新解析校验并清洗，或对 RCDATA 文本转义；使用独立且书内容无法写入的错误通道。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-219 | 文件仍存在但本轮未扫描到的主记录会让副本 `duplicateOf` 继续悬空：主文件为空文件、被替换为目录、哈希/读取失败或移入被扫描排除的目录时 stat 成功，`waitsForUnscanned` 保留关系；副本在重复对话框/删除与备份恢复中仍无法处理。 | `src/host/modules/library/index-store.ts:92-94`、`src/host/modules/library/index-store.ts:193-209`、`src/host/modules/library/book.ts:206-229` | 已复现 | 区分暂时不可读与确定性排除；确定性排除或长期无法读取需释放关系或转为可操作状态。 |
| BUG-220 | 删除已消失主记录会丢失迁移过的 `bookId`：主记录来自改名/移动（`bookId != 路径哈希`），文件删除后扫描删除其记录；之后从回收站/移动恢复文件会得到新路径哈希 id 并成为副本，原 id 的批注/进度被孤立；无关联副本的消失记录却会保留。 | `src/host/modules/library/index-store.ts:230-236`、`src/host/modules/library/index-store.ts:237-247` | 已复现 | 清理关系时保留可复用 id/tombstone，或至少在恢复路径使用原 id；统一消失记录保留规则。 |
| BUG-221 | 扫描期间改名/移动可能把仍存在的书记为消失：目录走查已枚举旧路径、后续 stat/哈希前文件改名为新路径，新路径不在本轮快照，旧路径 stat ENOENT；记录被判消失并删除，驱动副本提升和 id 丢失。深度或 `maxFiles` 截断会使本轮走查不完整，修复判定时也需排除未完整访问的目录。 | `src/host/modules/library/scan.ts:79-91`、`src/host/modules/library/book.ts:170-205`、`src/host/modules/library/index-store.ts:84-100` | 代码审查 | 确认记录所在目录本轮被完整访问、扫描未被截断后再判定消失；必要时延迟一轮确认。 |
| BUG-222 | 隐藏笔记在 `.stale-*` 中的旧历史不会随 id 冲突迁移：迁移只处理 `.removing-*` 和当前历史目录；若旧历史已被前一次写入移入 `.history/<id>.stale-*`，迁移后 GC 因当前可见笔记已有历史而删除 stale 目录，恢复后的笔记历史永久为空。 | `src/host/modules/notes/files/recovery.ts:217-235`、`src/host/modules/notes/files/gc.ts:110-115` | 已复现 | id 冲突迁移同时识别/迁移属于隐藏笔记的 stale 历史，或保留至人工确认。 |
| BUG-223 | `setFrontMatterField` 误改嵌套键且不识别带尾随空格的结束分隔符：按行匹配任意缩进的 `docId:`/`id:` 并替换所有匹配，嵌套在 `meta:` 或块标量中的键被改但顶层未新增；`--- `（后带空格）虽然能被解析器接受却识别失败，导致整段重写并丢失未知字段。 | `src/host/modules/notes/files/snapshots.ts:72-87` | 已复现 | 只操作顶层 front-matter 键，兼容解析器认可的分隔符格式。 |
| BUG-224 | 恢复/迁移改写使用非原子 `writeFile`：快照 id 改写和隐藏笔记 id 改写直接覆盖，崩溃/磁盘满可能截断快照或唯一笔记副本。 | `src/host/modules/notes/files/recovery.ts:142`、`src/host/modules/notes/files/recovery.ts:239` | 代码审查 | 使用 `atomicWrite` 或相同目录临时文件+rename。 |
| BUG-225 | 结果回退提示仍把“来源为 semantic/hybrid”当作“已回退字面检索”：自定义 provider 名称为 semantic/hybrid 且保留来源/mode 时，`searchFallbackHintKey` 仅按 `fallback.from` 判断，显示“语义检索不可用，已回退为字面检索”，与实际 `provider`/`mode` 矛盾。 | `src/client/modules/notes/search-results.ts:90`、`src/client/modules/notes/SearchPanelView.ts:128` | 代码审查 | 按最终 provider/mode 或 `degradesToLiteral` 的结果选择提示。 |
| BUG-226 | 异常触发的 literal 回退仍按 provider 名称判断：自定义 provider 名为 semantic/hybrid 且无 `degradesToLiteral` 时，可重试异常会静默改用内置 literal；声明 `degradesToLiteral: true` 的自定义 provider 抛错时却不会回退。成功路径与异常路径规则不一致。 | `src/host/modules/search/service.ts:197` | 代码审查 | 异常回退与成功回退统一使用 `degradesToLiteral` 元数据，不以名称推断。 |
| BUG-227 | 非 `PluginError` 的 epub-doc 500 被客户端当作正常章节：章节缺失、容器/OPF 缺失或源变化等普通 Error 返回无结构化标记的 500 HTML；客户端解析不到错误标记就把“插件内部错误”当章节内容，既不进入错误状态也无法重试。 | `src/host/modules/reading/media.ts:35-41`、`src/client/modules/reader/epub-frame.ts:15-20`、`src/client/modules/reader/use-epub-paging.ts:121-128` | 代码审查 | 为可恢复的媒体错误提供统一结构化标记，客户端对未标记 500 也应进入错误状态。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-228 | 直接注入内置 provider 时无法正确改标 literal：`active !== fallback` 会阻止通过 `provider` 注入的内置 hybrid 在内部降级时改标，与新 `degradesToLiteral` 规则重复且冲突。 | `src/host/modules/search/service.ts:192` | 代码审查 | 统一以 `degradesToLiteral` 判断，去除基于实例比较的额外条件。 |
| BUG-229 | 通用 fallback 文案断言 provider 不可用：自定义 provider 仍可正常响应但仅返回部分结果时，UI 显示“提供商暂时不可用”，与事实不符。 | `src/client/locale/zh-workspace.ts:93`、`src/client/locale/en-workspace.ts:93` | 代码审查 | 改为只描述结果降级/可能不完整，不断言 provider 不可用。 |
| BUG-230 | 缺失探测在 `library-index` 写队列内执行 N 次 stat：网络盘或过期大索引会长时间持有队列，阻塞删除副本与其他扫描；stat 错误被吞掉，且函数不能注入测试。 | `src/host/modules/library/index-store.ts:72`、`src/host/modules/library/index-store.ts:84-100`、`src/host/modules/library/scan.ts:85-90` | 代码审查 | 在队列外完成探测、传入结果；记录非缺失错误并支持注入。 |
| BUG-231 | FTR-025 文档覆盖回退且描述过强：从 FTR-025/索引行删除了 `note-file-handlers.ts`、客户端历史文件和 API 集成测试引用，这些路径虽仍由 FTR-020/022/024 等登记，但笔记历史 FTR 不再直接指向历史处理器、客户端入口与 API 集成测试；“缺 docId 升级前快照仍隐藏不删，补该行可恢复”在 id 冲突迁移失败或 stale 历史场景下不成立。 | `docs/features/FTR-025-note-history.md:6-7`、`docs/features/FTR-025-note-history.md:11`、`docs/features/index.md:33` | 代码审查 | 恢复路径引用，按实际失败/保留语义补充限制与验收锚点。 |
| BUG-232 | 书库 FTR/ADR 与实际行为不一致：文档写“释放副本关系并清理旧记录”，代码只删除被引用为副本目标的消失记录，未被引用的主记录仍保留；根不可用和迁移 id 丢失未记录。 | `docs/features/FTR-045-book-identity.md:13`、`docs/decisions/ADR-020-book-identity.md:16` | 代码审查 | 统一消失记录清理策略并同步文档，补根不可用/恢复文件的限制说明。 |
| BUG-233 | 测试覆盖缺口：未覆盖书库根不可用、EACCES/EBUSY 保留、空文件/目录主记录、扫描期改名、恢复文件的 id 保留、隐藏笔记迁移失败/部分迁移/stale 历史、嵌套 front-matter 与尾随分隔符、非 PluginError 500、自定义 provider 名称的异常回退与直连内置 provider 改标；主阅读器 A→书库→B 的 baseline/bookId 分支仅直接修改 hook 参数，未经真实 `openBook`/`backToLibrary` 重新武装 skip。 | `tests/note-hardening.test.ts`、`tests/library-duplicate-relation.test.ts`、`tests/progress-precision.test.ts:369-379`、`tests/search-provider.test.ts:281`、`tests/epub-error-ui.test.ts` | 代码审查 | 为每条故障/竞态路径补 barrier 与故障注入用例，覆盖真实事件、切书和旧数据升级路径。 |
