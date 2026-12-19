# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 前五轮复审确认的条目均已修复并移出。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，PDF 等格式首尾采样内容指纹与保留时间戳替换的缓存限制见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)，EPUB 版本清理与租约跨进程边界及快照完整复检成本见 [FTR-010](features/FTR-010-epub-visual.md)，对话收藏成功缓存短 TTL 与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-19 对修复提交 `447c442..214741c` 的第六轮复审。标注“已复现”的条目有定向复现，其余为代码审查；并发类条目依赖请求时序。修复方向只作参考，实施前先补失败测试。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-167 | `.doc` 先发布后清理旧快照：写入新绑定后如果旧快照删除失败或进程中断，旧代次快照会留在新 `.doc` 下；读取路径只凭 `.doc` 匹配便信任目录内容，`listHistory`/`restoreHistory` 会把旧内容当作新代次展示甚至恢复覆盖，错误也可能以原生错误抛出。 | `src/host/modules/notes/files/history.ts:119-125`、`src/host/modules/notes/files/history.ts:167-177` | 已复现 | 先暂存/清理旧快照成功后原子切换 `.doc`，或把旧代次隔离到不可读取的临时目录；读取时同时校验快照身份，历史清理错误统一包装。 |
| BUG-168 | 删除笔记的回滚操作全部吞掉错误：笔记临时文件已删除、历史清理失败后，如果回滚写回笔记或恢复历史也失败，`remove` 仍只抛原错误，但笔记路径可能不存在、历史可能停留在 `.removing-*` 或只部分恢复，调用方无法知道状态未恢复。 | `src/host/modules/notes/files/store.ts:233-237` | 已复现 | 回滚失败必须保留并叠加报告，或设计不会在失败后留下半状态的删除流程；补回滚失败的故障注入测试。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-169 | 删除窗口内并发列表轮询会先删历史：删除先给笔记改 dot-temp 再移动历史，而列表/孤儿历史清理不在书籍写锁内且 Notes 面板每 4 秒轮询；轮询落在两次重命名之间会把该笔记视为孤儿并删除历史，随后删除失败回滚时笔记恢复但历史已丢失。 | `src/host/modules/notes/files/store.ts:76-101`、`src/host/modules/notes/files/store.ts:222-227` | 已复现 | 删除准备阶段与列表/清理共用同一锁或原子标记；在确认笔记不可恢复前不得清理历史。 |
| BUG-170 | 递归历史清理中途失败无法回滚已删除快照：`rm(recursive)` 删除部分快照后遇到锁定条目抛错，catch 只把剩余目录改回原名并恢复笔记，已删除快照不可恢复。 | `src/host/modules/notes/files/store.ts:232-236`、`src/host/modules/notes/files/history.ts:96-104` | 已复现 | 使用可回滚的临时目录整体切换或在失败时保留原目录，不要把部分删除后的目录视为可恢复。 |
| BUG-171 | 备份恢复对 legacy 匹配也施加 64 MiB 上限：`legacyKeyOf` 超过上限直接返回 null，较大的旧 TXT/MD/EPUB 备份无法按旧采样键恢复；而 legacy 采样只读首尾 64 KiB，上限在恢复路径并不节省读量。 | `src/host/modules/backup/restore.ts:46-56` | 已复现 | legacy 备份匹配不限制大小，或为恢复使用独立的读取策略并说明上限。 |
| BUG-172 | 按需 legacy 键计算把格式纳入条件，跨格式改名无法迁移：旧索引记录为 `txt:N` 时，改名后 `md:N` 候选不计算 legacy key，导致新 `bookId`、笔记/进度/标签失去关联；内容指纹本身与格式无关。 | `src/host/modules/library/book.ts:239-251` | 已复现 | legacy 候选只按大小/内容和格式无关的条件筛选；补跨格式改名迁移测试。 |
| BUG-173 | 语义 Provider 首次读取设置失败仍使语义/混合搜索整体失败：provider 选择阶段在进入 semantic provider 前读取设置，异常被当作不可重试初始化失败，内部降级逻辑没有机会执行。 | `src/host/modules/search/index.ts:93`、`src/host/modules/search/service.ts:170-177` | 已复现 | 设置读取失败归为可重试或回退到字面结果；补 provider 初始化阶段故障测试。 |
| BUG-174 | PDF 页数尚未加载时侧栏目录/页码跳转变成空操作：`pdfPageCount` 为 0 时回退为 1，目标页被 clamp 到第 1 页，与当前页相同时返回 null，`jumpPdfPage` 不会被调用；旧实现加载期间可直接跳页。 | `src/client/modules/sidebar/use-sidebar-reader.ts:298`、`src/client/modules/sidebar/SidebarReaderView.ts:215-228`、`src/client/modules/sidebar/navigation.ts:127-140` | 已复现 | 使用 `screen.detail.pageCount` 作为回退，或分离“执行跳页”和“写入目标标记”。 |
| BUG-175 | 未渲染成功的目标书意图会长期滞留：从 A 打开指向 B 的资源但 B 失败/取消时，renderedBookRef 仍是 A，清除条件要求 target.bookId 等于 previousBookId，target=B 永不清理；之后切到 C 仍保留 B 的 target，再次被动打开 B 时若进度不匹配会永久阻止 followProgress。 | `src/client/modules/sidebar/use-sidebar-progress.ts:149-153`、`src/client/modules/sidebar/use-sidebar-reader.ts:159-162` | 代码审查 | 绑定加载尝试的 bookId/请求代次，资源失败、取消或换书时清除对应目标；补“目标书未渲染即取消”的用例。 |
| BUG-176 | PDF 页数尚未加载时进度可能写成 100%：`pdfPageCount` 为 0 时回退到 `toc.length`（通常 1），每页百分比被算成 100%；在首个 `pageView` 超过防抖时会把保存页 500 覆盖成 100% 并清空待写意图。 | `src/client/modules/sidebar/use-sidebar-progress.ts:92`、`src/client/modules/reader/use-reading-progress.ts:194` | 已复现 | 页数未知时不写百分比或延迟写入，等待页数加载后再提交目标页。 |
| BUG-177 | 新错误码 `pdf-too-many-pages` 未加入语义构建安全错误白名单及客户端映射：超过 2000 页的 PDF 构建得到 `status.error='internal'`，触发内部错误日志，UI 只显示通用失败提示。 | `src/host/modules/search/index-build.ts:10-18`、`src/client/modules/privacy/IndexBuildView.ts:27-34` | 已复现 | 加入 `SAFE_BUILD_ERROR_CODES` 和客户端本地化映射，补构建状态用例。 |

## 低优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-178 | legacy 无 `.doc` 扫描把 ENOENT 包装为 `invalid-note`：快照在 `readdir` 与读取之间被并发删除或外部移除时，列表/读取/恢复等操作失败；其他读取路径对消失的快照是按约定跳过。 | `src/host/modules/notes/files/history.ts:53-60` | 代码审查 | 仅非 ENOENT 错误报 `invalid-note`，ENOENT 按消失快照跳过。 |
| BUG-179 | 未扫描的 legacy 副本记录会在目标迁移后被错误清除 `duplicateOf`：A 已扫描并迁移为全量键、D 本轮未扫描仍为旧键时，最终校验比较不同代次的 key 并删除关系；下一轮 D 扫描后主副本归属可能翻转。 | `src/host/modules/library/index-store.ts:174-181` | 已复现 | 目标/依赖的 key 代次不一致时视为未确认变化，保留关系或等待下一轮校验。 |
| BUG-180 | 备份恢复的 `ambiguous` 结果未展示：Host 返回歧义列表，但 BackupPanel 只显示 matched/skipped/notes 等字段，用户无法知道哪些书因候选不唯一被跳过。 | `src/client/modules/library/panels.ts:88` | 代码审查 | 在恢复结果 UI 中展示歧义书数或逐项提示。 |
| BUG-181 | 视觉 PDF 渲染路径没有同步错误分类：仍对页数超限抛 `invalid-pdf`，也未识别 `UnknownErrorException` 中的 `FormatError`；直接 `pageView`/`pdfPage` 调用与文本解析路径的错误码不一致。 | `src/host/modules/reading/visual/pdf.ts:141-170`、`src/host/modules/reading/visual/pdf.ts:156-158` | 代码审查 | 复用解析路径的分类/错误码与本地化，统一页数上限和损坏 PDF 行为。 |
| BUG-182 | EPUB 版本冲突的 `open-failed` 分支缺少测试且提示不可见：该分支仅在哈希前缀碰撞或元数据缺失且持有租约时可达；客户端字典优先显示通用“无法打开文件”，`retryable` 也没有 UI 消费路径。 | `src/host/modules/reading/visual/epub/archive.ts:274-288` | 代码审查 | 补冲突租约测试，使用可展示的重试文案或明确不向外暴露该分支。 |
| BUG-183 | `SearchProviderResult.fallback` 绕过结果校验：新增字段未在 `validateSearchProviderResult` 中验证，自定义 provider 可返回不符合 `SearchFallback` 契约的 `from/reason`。 | `src/host/modules/search/provider.ts:29-30`、`src/host/modules/search/provider.ts:155-178` | 代码审查 | 校验 fallback 的字段与类型，非法时丢弃或报错。 |
| BUG-184 | 滚轮累计状态未按 `bookId` 重置：两本书使用相同章节 id、模式和视觉类型时，上一本的累计位移会带入下一本，可能在未实际翻页时标记意图。 | `src/client/modules/sidebar/use-sidebar-progress.ts:52-57` | 代码审查 | 把 `bookId` 加入 wheel scope，切书时清零累计值。 |
| BUG-185 | 文本翻页目标缺少 TOC index 保护：当前章节不在 TOC 且位于末页时 `index=-1`，`toc[0]` 被当作下一章，产生空操作意图；EPUB 对应逻辑已有保护。 | `src/client/modules/sidebar/navigation.ts:114-122` | 代码审查 | 加 `index >= 0` 判断，未找到章节时返回 null。 |
| BUG-186 | 收藏频道与成功缓存存在保留泄漏：成功缓存 TTL 过期后不会主动清理，最后一个按钮卸载时 `bookLookups` 仍占用，导致 `bindingChannels` 不回收；随会话数增长可能累积。 | `src/client/modules/companion/ConversationFavorite.ts:34-35`、`src/client/modules/companion/ConversationFavorite.ts:71-79` | 代码审查 | 在 TTL 过期/定时器或 LRU 中清理缓存，订阅清理时仅在没有缓存时回收频道。 |
| BUG-187 | 测试覆盖缺口：侧栏滚动测试直接调用纯函数，未经过 `onSidebarWheel`/真实事件路径；笔记失败测试未覆盖发布 `.doc` 后清理失败、部分递归删除、回滚失败、删除窗口内并发 list；未测试大文件 legacy 备份、跨格式改名、未扫描 legacy 副本；也未断言 `pdf-too-many-pages` 的构建映射和 provider 设置读取失败回退。 | `tests/sidebar-progress-intent.test.ts:136-227`、`tests/note-files-regressions.test.ts:126-154`、`tests/backup-settings.test.ts`、`tests/library-index.test.ts`、`tests/semantic-index-races.test.ts:149-252` | 代码审查 | 为每类竞态与迁移路径补 barrier/故障注入用例，覆盖真实 hook/event 路径和错误码契约。 |
