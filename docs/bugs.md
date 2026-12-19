# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 前六轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)，EPUB 版本清理/租约跨进程边界与快照完整复检成本见 [FTR-010](features/FTR-010-epub-visual.md)，笔记删除后回收目录延迟清理见 [FTR-025](features/FTR-025-note-history.md)，对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-19 对修复提交 `2303577..69624d0` 的第七轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-188 | 删除回滚失败后恢复的历史会在下一次列表中再次被删掉：笔记恢复失败但历史目录已经恢复时，`remove` 报告回滚失败，随后任一次列表都把隐藏的 `.removing-*.tmp` 视为不存在，`pruneOrphanHistories` 删除已恢复的历史目录；可恢复状态变成永久丢失，隐藏临时笔记也不会被识别或回收。 | `src/host/modules/notes/files/store.ts:93-94`、`src/host/modules/notes/files/store.ts:202-228`、`src/host/modules/notes/files/history.ts:82-100` | 已复现 | 回滚失败时保留可恢复记录并让列表/清理识别该状态；不得把隐藏中的笔记当作不存在去清理其历史。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-189 | 写入新代次时旧代次清理失败会留下被部分删除的旧历史：`writeHistory` 把旧目录改名为 `.stale-*`，新目录写入后递归删除旧目录；删除部分快照后失败时回滚只把残缺旧目录改回，且错误没有“回滚失败”标记。旧快照属于仍可能恢复的代次，失败写入会造成不可逆的历史丢失。 | `src/host/modules/notes/files/history.ts:170-191` | 已复现 | 旧代次删除延后到提交完成，或采用整体可恢复的隔离；回滚失败应显式叠加报告。 |
| BUG-190 | 上一本书的 PDF 页数污染下一本书的跳页和进度：`pdfPageCount` 只在离开 PDF 时重置，不随书切换；从 100 页 PDF 切到 500 页 PDF 且在第二个 `pageView` 返回前跳第 300 页时，`pdfTotal` 仍取 100，跳转被 clamp 到第 100 页，进度 target 也停在 100，页数到达后不重新应用；`pdfUnmeasured` 因旧 count 大于 0 而通过，百分比还可能按旧总页数计算。 | `src/client/modules/reader/use-visual.ts:77-84`、`src/client/modules/reader/use-visual.ts:220`、`src/client/modules/reader/use-visual.ts:230`、`src/client/modules/sidebar/use-sidebar-reader.ts:296`、`src/client/modules/sidebar/use-sidebar-progress.ts:59-62` | 已复现 | 把页数状态绑定到当前 bookId/视觉实例，切书时重置；页数到达后重新校验并应用待跳转目标。 |
| BUG-191 | 旧备份按 legacy 采样键恢复时仍拒绝跨格式目标：恢复逻辑要求 `candidate.format === old.format`，旧备份记录为 `txt`、目标文件改名为 `md` 即使扫描迁移已保留 bookId 也会跳过；文件较小时因精确键相同而不受影响，表现为按大小触发的隐性数据丢失。 | `src/host/modules/backup/restore.ts:59-63` | 已复现 | legacy 匹配不再限制格式，与扫描迁移的候选规则保持一致。 |
| BUG-192 | `duplicateOf` 的“未扫描侧保留”只覆盖一个方向：只扫描副本、不扫描主记录时，第一遍重写副本记录会丢掉 `duplicateOf`，第二轮无法重连，下一轮两者都扫描后主副角色可能按 mtime 翻转。相关新分支在已扫描记录的 `duplicateOf` 只可能来自第二轮同内容键分组，第三轮会在目标同内容时先 `continue`，实际不可达。 | `src/host/modules/library/index-store.ts:136-146`、`src/host/modules/library/index-store.ts:174-188` | 已复现 | 双向保留未扫描记录的关系并校验两端；删除不可达分支或改为真正检验“双方已确认不同”。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-193 | 被重新使用 id 的删除垃圾目录永不回收：删除提交后清理失败留下 `book.removing-*`，若随后重新创建整书笔记，列表清理因 activeIds 包含 `book` 而永远跳过该目录，隐藏快照长期累积。 | `src/host/modules/notes/files/history.ts:92-95`、`src/host/modules/notes/files/store.ts:230-231` | 已复现 | 用独立于活跃 id 的垃圾回收队列/时间条件回收 `.removing-*`，不要用当前活跃 id 决定保留。 |
| BUG-194 | 缺 `docId` 的残留快照仍绕过代次校验：`snapshotMatches` 在快照无 `docId` 时接受它，旧代次残留或 legacy 快照可被列出/读取/恢复；新测试只覆盖 `docId` 不匹配。 | `src/host/modules/notes/files/history.ts:39-41` | 已复现 | 写入时为快照建立可校验身份（或规范化标记），读取时区分合法的无 `docId` 快照与残留旧代次。 |
| BUG-195 | 公开的 note list/read/history 方法在非法 bookId 时同步抛错：`locked` 在返回 Promise 前调用 `assertBookId`，与之前的异步拒绝约定不同，破坏调用方的 `.catch()`/`Promise.allSettled` 处理。 | `src/host/modules/notes/files/store.ts:45-47`、`src/host/modules/notes/files/store.ts:273-283` | 已复现 | 把校验放进 async 任务或统一返回 rejected Promise；补非法 id 用例。 |
| BUG-196 | 主阅读器在页数未加载时的 PDF 导航会被初始跳过标记吞掉：用户打开 PDF 后在首个 `pageView` 返回前跳页，`pdfUnmeasured` 先返回，页数到达后 effect 再消费 `progressSkipRef` 跳过写回，用户跳转不会保存。 | `src/client/modules/reader/use-reading-progress.ts:272-280`、`src/client/modules/reader/use-reader-view.ts:209` | 已复现 | 把跳过标记只绑定首次恢复写入，用户导航必须清除或绕过该标记；补加载期间导航用例。 |
| BUG-197 | EPUB 版本冲突提示仍无法到达客户端界面：宿主抛出 `epub-version-busy`，但客户端只通过 iframe/媒体 URL 读取 EPUB，媒体路由返回纯 HTML 错误文本，`useVisual` 只处理 PDF 视觉错误；新增字典与 `retryable` 均无客户端消费路径。 | `src/host/modules/reading/visual/epub/archive.ts:288`、`src/host/modules/reading/media.ts:35-41`、`src/client/modules/reader/VisualReader.ts:295`、`src/client/modules/reader/use-visual.ts:77-84` | 代码审查 | 让 EPUB 视觉错误通过可识别的结构化响应到达客户端，或提供重试入口并展示具体文案。 |
| BUG-198 | PDF `destroy()` 失败会覆盖原始错误分类：`loadingTask.promise` 已抛出可分类格式错误时，`finally` 中的 `destroy()` 也拒绝会替换原异常，`corrupt-pdf`/`encrypted-pdf` 丢失，路由可能返回 500；视觉与文本解析路径都有此模式。 | `src/host/modules/reading/visual/pdf.ts:172-174`、`src/host/modules/reading/formats/pdf/index.ts:144-146` | 代码审查 | 保存加载错误并吞掉/记录 destroy 失败，确保原错误优先；补 destroy 失败测试。 |
| BUG-199 | 搜索 fallback 的 provider 来源被过度收窄：`SearchFallback.from` 的共享契约允许任意 provider 名称，但校验只允许 `semantic`/`hybrid`，自定义 provider 返回合法 fallback 会被判为 `search-provider-invalid`。 | `src/host/modules/search/provider.ts:154-162`、`src/shared/contracts/search.ts:87-92` | 已复现 | 接受任意非空 provider 名称，或同步收窄契约与文档并明确只支持内建 provider。 |
| BUG-200 | 不可重试的 provider 选择错误仍被标为可重试：`service` 中不可重试分支仍走 `providerInitFailure`，返回 `search-provider-unavailable` 且 `retryable=true`，调用方可能反复重试永久配置错误。 | `src/host/modules/search/service.ts:176`、`src/host/modules/search/failure.ts:28-33` | 已复现 | 按 `errorRetryable` 分流到 `search-provider-invalid`（retryable=false）等正确错误码。 |
| BUG-201 | 初始化回退丢失 hybrid 的 `limited` 标记：初始化阶段失败时直接使用 literal 结果，`truncated` 取自 literal；而 hybrid 内部回退会保留 `limited=true`，同一降级场景的完整性元数据不一致，UI 仅有时显示“部分结果”。 | `src/host/modules/search/service.ts:174-178`、`src/host/modules/search/service.ts:273`、`src/host/modules/search/hybrid.ts:34-38` | 已复现 | 初始化回退也设置 hybrid 降级对应的 limited/truncated 语义，或统一两者规则。 |
| BUG-202 | 测试与文档缺口：笔记测试未覆盖“写入新代次时部分删除旧历史”“恢复笔记失败后列表再次删除历史”“活跃 id 的垃圾回收”，`writeHistory` 暂存目录使用原始 `rename` 无法注入失败；未覆盖缺 `docId` 残留快照、未扫描副本方向、旧备份跨格式恢复、`pdfUnmeasured` 与 restore-skip 同时生效、自定义 provider fallback、非重试选择错误等。FTR-025 只写“可回收”，未说明活跃 id 回收目录保留与回滚失败隐藏笔记的恢复规则。 | `tests/note-files-recovery.test.ts:28-78`、`tests/note-files-recovery.test.ts:80-110`、`tests/note-files-recovery.test.ts:112-149`、`tests/library-index.test.ts`、`tests/backup-settings.test.ts:282-390`、`tests/sidebar-reader-sync.test.ts:218-247`、`tests/progress-precision.test.ts:228-278`、`tests/semantic-index-races.test.ts`、`docs/features/FTR-025-note-history.md:21` | 代码审查 | 为每条竞态/回滚路径补故障注入和真实 hook/事件测试，并同步文档中的保留与恢复规则。 |
