# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 前七轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式且旧 manifest 无大小过滤见 [FTR-046](features/FTR-046-backup-restore.md)；EPUB 版本清理/租约跨进程边界、快照完整复检成本与媒体错误识别依赖同源 iframe 且非业务 500 不返回结构化错误见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名派生、缺 docId 快照规范化与公开方法异步拒绝约定见 [FTR-025](features/FTR-025-note-history.md)；搜索 fallback 名称为任意非空 provider 且降级计为不完整见 [FTR-071](features/FTR-071-semantic-search.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-19 对修复提交 `8d75dbc..9fca3ba` 的第八轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-203 | 历史垃圾回收遇到非 ENOENT 读取错误时按“不属于当前笔记”继续处理并删除目录：回滚后留在 `.history/<id>.removing-*` 的历史，在列表读取 `.doc`/快照遇瞬时 EACCES/EBUSY 时，身份校验捕获错误返回 false，`handleRemoving`/`handleStale` 随即删除整个目录；活跃笔记历史会永久丢失。 | `src/host/modules/notes/files/recovery.ts:82`、`src/host/modules/notes/files/recovery.ts:95-100`、`src/host/modules/notes/files/recovery.ts:106-108`、`src/host/modules/notes/files/recovery.ts:115-118`、`src/host/modules/notes/files/recovery.ts:169-170` | 已复现 | 读取失败视为“无法确认”，保留目录并跳过回收；仅 ENOENT/明确身份不符才允许删除。 |
| BUG-204 | 待恢复隐藏笔记缺少有效 front-matter id 时失去历史保护：`pendingIds` 只从 `meta.id` 取，整书笔记的 id 从文件名派生或 front-matter 被破坏时恢复项没有 id；若回滚失败留下隐藏笔记且列表再次无法恢复它，下一次 GC 会删除正常的 `.history/book`。 | `src/host/modules/notes/files/recovery.ts:65-66`、`src/host/modules/notes/files/recovery.ts:193`、`src/host/modules/notes/files/recovery.ts:207`、`src/host/modules/notes/files/recovery.ts:213` | 已复现 | 恢复项保存实际解析出的有效 id（含文件名/book 回退），并在任何隐藏笔记待恢复时保守跳过相关历史回收。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-205 | 隐藏笔记恢复可能产生两个同 id 笔记：删除回滚失败后留下隐藏 book 笔记，用户在任意列表前调用 `create(kind:'book')` 只检查 `book.md`，创建成功；随后列表把旧笔记恢复为 `book-recovered.md`，front-matter 仍为 `id: book`。列表返回两个同 id 记录，`requireNote`/`read`/`write`/`remove` 只操作排序靠前的一个，另一个历史会被代次变化丢弃。 | `src/host/modules/notes/files/recovery.ts:35-40`、`src/host/modules/notes/files/recovery.ts:67-72`、`src/host/modules/notes/files/store.ts:133-148` | 已复现 | `create` 前先恢复/识别隐藏笔记；恢复时若 id 冲突则重新分配或拒绝恢复，保证笔记 id 唯一。 |
| BUG-206 | 主记录缺失时副本的 `duplicateOf` 永久指向不存在记录：只扫描到副本、主记录文件已删除时，保留下来的关系没有对象可维护，主索引不会恢复；副本在重复对话框中因按当前书目分组而被忽略，`deleteDuplicate` 返回 `not-duplicate`，备份恢复也会跳过带 `duplicateOf` 的候选。 | `src/host/modules/library/index-store.ts:155-159`、`src/host/modules/library/index-store.ts:189-201`、`src/host/modules/library/duplicate.ts:91-95`、`src/client/modules/library/BookDialogs.ts:185-188` | 已复现 | 区分“暂时未扫描但文件可访问”与“主记录已消失/不可访问”；后者释放关系。 |
| BUG-207 | 离开阅读器时旧恢复跳过基线未清理，下一本书可能覆盖已保存进度：打开 PDF/EPUB、测量尚未完成时返回书库，书库分支提前返回且保留 `skipBaselineRef`/`progressSkipRef`；打开另一本书重新武装 skip 后，首个 progress effect 因旧 baseline 不等于新恢复键立即把 skip 置 false，页数到达后写回新恢复初值（普通 PDF 为章首页/0%），覆盖已保存页。 | `src/client/modules/reader/use-reading-progress.ts:277-288`、`src/client/modules/reader/use-reader-view.ts:184-223`、`src/client/modules/reader/use-reader-view.ts:362-369` | 已复现 | skip 与 baseline 绑定到恢复键/书代次，离开 book screen 或重新武装恢复时清空；补 A→书库→B 用例。 |
| BUG-208 | `providerFor` 返回自定义 provider 并自带 fallback 时结果被误标为 literal：校验放宽后自定义 fallback 可通过，但 service 无条件设置 `providerName = fallback.name; resultMode = 'literal'`；此时内置 literal provider 并未被调用，返回元数据与实际来源不符。 | `src/host/modules/search/service.ts:191-192` | 已复现 | 仅在真正切换到内置 literal 并调用它后改标；其他 provider 保留实际来源和模式。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-209 | 升级前合法生成的缺 `docId` 快照会变得不可见：有 `docId` 的笔记现在要求快照 `meta.docId === docId`，但旧版本在恢复 docId 后写出的快照原始内容可能没有 `docId`；升级后列表/读取/恢复跳过它们，后续裁剪还可能删除，缺少迁移或兼容说明。 | `src/host/modules/notes/files/snapshots.ts:31-33` | 代码审查 | 提供旧快照迁移/规范化，或在 FTR-025 明确这项升级不兼容并保留可恢复副本。 |
| BUG-210 | `snapshotContent` 规范化会丢弃未知 front-matter 字段：缺/错配 `docId` 的快照被重新序列化时只保留内置字段，用户添加的字段和原始格式在历史恢复时丢失。 | `src/host/modules/notes/files/snapshots.ts:69-84` | 代码审查 | 规范化时保留未知字段/原始格式，或只替换 `docId` 行而不重写整个 front-matter。 |
| BUG-211 | 自定义 provider 的 fallback UI 文案仍写死为语义检索回退：客户端只看 `fallback.from` 非空就显示“语义检索不可用，已回退为字面检索”，自定义来源会显示错误文案，provider 标签也可能为空。 | `src/client/modules/notes/SearchPanelView.ts:133`、`src/client/locale/zh-workspace.ts:93`、`src/client/locale/en-workspace.ts:93` | 代码审查 | 按实际 fallback 来源/模式选择文案，或使用不特指语义检索的通用降级提示。 |
| BUG-212 | EPUB 书内内容可伪造媒体错误页：章节中任意 `data-dsh-readpilot-media-error="true"`（及 code/message/retryable）属性会通过清洗器保留，客户端误判加载失败并显示错误/Retry，绕过正常阅读内容。 | `src/client/modules/reader/epub-frame.ts:15-20`、`src/host/modules/reading/visual/epub/document.ts:124-155` | 代码审查 | 清洗 EPUB 内容时剥离保留的 data 命名空间，或改用书内容无法写入的错误通道。 |
| BUG-213 | `retryable` 被解析但未使用：不可重试业务错误（如 `invalid-epub`）仍显示启用状态下的 Retry，点击只会重复确定性失败；FTR 已提供的重试提示没有消费方。 | `src/client/modules/reader/epub-frame.ts:20`、`src/client/modules/reader/VisualReader.ts:287-288`、`src/client/modules/reader/use-epub-paging.ts:121-126` | 代码审查 | 按 `retryable` 控制是否显示/启用重试，或把该能力明确为手动重载。 |
| BUG-214 | 文档与已实现行为不一致：FTR-025 声称非法 `.doc`/快照不删历史并保护待恢复项，但上述 GC fail-open 与缺 id 场景可违背；`docs/bugs.md` 提到的“缺 docId 快照规范化”“回滚失败恢复命名派生”在 FTR-025 没有对应的已知限制说明。 | `docs/features/FTR-025-note-history.md:19`、`docs/bugs.md` | 代码审查 | 同步 GC 保守策略、旧快照兼容和回滚恢复命名规则，并补可验收测试锚点。 |
| BUG-215 | 测试覆盖缺口：未覆盖 GC 非 ENOENT 读失败、隐藏笔记无有效 id、`create` 前存在隐藏笔记导致双 id、旧备份主记录已删除后的 `duplicateOf`、离开书库再打开另一本书的 restore-skip 基线、`providerFor` 返回自定义 fallback；PDF destroy 测试未断言完成顺序，sidebar 页数测试未驱动真实 300→实际页数→夹取顺序，旧快照迁移也未覆盖。 | `tests/note-files-recovery.test.ts`、`tests/api-reading.test.ts:360-374`、`tests/progress-precision.test.ts:324-358`、`tests/sidebar-pdf-book-switch.test.ts:266-272`、`tests/pdf-destroy.test.ts:24-31`、`tests/semantic-index-races.test.ts:363-372` | 代码审查 | 为每条故障/竞态路径补 barrier 和故障注入用例，覆盖真实事件、切书和旧数据升级路径。 |
