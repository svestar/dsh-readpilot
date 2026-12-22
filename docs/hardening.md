# 加固待办（非阻塞）

本页记录已确认、但不作为当前发布阻塞项的加固问题。它们不同于 [bugs.md](bugs.md) 中的待修复阻塞缺陷，也不是 [roadmap.md](roadmap.md) 中的未实现功能；多数来自既有实现、升级兼容、安全对抗长尾、低概率边界或测试缺口。这里不要求随每轮发布清零；修复后删除对应行，并同步相关 FTR、代码与测试。

来源：2026-12-20 第十一轮复审（`09843cd..55e5d30`）中未列入阻塞项的问题，2026-12-20 全量复审的 P2 项，以及 2026-12-21 对 BUG-309～320 修复复检确认的 hardening 项。这里的级别用于排序，不表示当前发布阻塞。

## 加固项

| ID | 问题与影响 | 位置 | 级别 | 建议 |
|---|---|---|---|---|
| HARD-001 | 浏览器 immutable 缓存会继续提供升级前的章节 HTML：章节 URL 只带内容版本，`epub-doc` 仍使用一年 immutable；升级前打开的模板/SMIL 章节或正文为合法 `<pre>` 的章节会绕过新清洗和新标记，正常章节也可能命中 legacy 错误回退。 | `src/host/modules/reading/media.ts:92`、`src/host/http.ts:50-51`、`src/client/modules/reader/VisualReader.ts:295`、`src/client/modules/reader/screen.ts:72-74`、`src/host/modules/reading/visual/epub/document.ts:226` | 中 | 将清洗器/标记版本纳入章节缓存键，或在语义变更时使旧章节 URL 失效。 |
| HARD-002 | 外部 SVG 资产仍可发起远程请求：章节保留 `<use href="evil.svg#icon">`，SVG 资产以原始字节返回，内部 `<image href="http://...">` 未经清洗，Chrome 会加载该 SVG 并请求远程资源。 | `src/host/modules/reading/visual/epub/asset.ts:33-42`、`src/host/modules/reading/visual/epub/document.ts:169-185`、`src/client/modules/reader/VisualReader.ts:293` | 中 | 对 SVG 资产同样按白名单清洗或移除，禁用外部引用和嵌入资源；在真实浏览器中验证。 |
| HARD-003 | CSS 转义可绕过 `url(...)` 重写：正则只匹配字面 `url(`，`u\72l(...)` 在浏览器解码后仍会远程请求。 | `src/host/modules/reading/visual/epub/css.ts:30-39`、`src/host/modules/reading/visual/epub/document.ts:153-158`、`src/host/modules/reading/visual/epub/document.ts:193-199`、`src/host/modules/reading/visual/epub/asset.ts:36-39` | 中 | 解析 CSS token/转义，或直接禁止非本地 URL 与未知转义形式；补浏览器回归用例。 |
| HARD-004 | 各类 URL 型 HTML/SVG 属性仍未过滤：`<body background>`、`<table background>`、SVG `fill="url(...)"`、`filter`、`mask`、`clip-path`、`marker-start` 等会保留并触发 Chrome 请求。 | `src/host/modules/reading/visual/epub/document.ts:145-191` | 中 | 对 HTML/SVG 的 URL 属性做完整白名单/命名空间检查，禁止外部 URL；补真实浏览器用例。 |
| HARD-005 | 目标根不可访问时备份恢复仍会匹配索引记录：`reconcileLibraryDirectory` 失败时返回该根的活动索引，恢复流程仍可能把元数据匹配到无法验证的旧 id。 | `src/host/modules/library/scan.ts:54-61`、`src/host/modules/backup/restore.ts:40-72` | 中 | 恢复匹配前确认目标根可访问且记录可验证；否则拒绝匹配或标记 pending。 |
| HARD-006 | FTR-045 的 PDF 指纹描述不准确：正文写“PDF 首尾 64KiB”，实际内容键还包含 `size`；ADR-020 的说法与当前文本不一致。 | `docs/features/FTR-045-book-identity.md:11`、`src/host/modules/library/book.ts:67-79`、`docs/decisions/ADR-020-book-identity.md:13` | 低 | 统一文档为“大小+首尾 64KiB采样”并同步 ADR。 |
| HARD-007 | 搜索结果提示缺少“确实回退到 literal”的条件：自定义未声明 `degradesToLiteral`、名为 `semantic`/`hybrid` 的 provider 返回 `cause:'unavailable'` 时，provider/mode 仍为 semantic，却显示“语义检索暂时不可用，已回退为字面检索”。 | `src/client/modules/notes/search-results.ts:90-98`、`src/host/modules/search/service.ts:192-193`、`docs/features/FTR-069-search-multi-target-ui.md:13` | 低 | 同时要求最终 `provider`/`mode` 为 literal 才显示语义专属提示，并补自定义 provider 用例。 |
| HARD-008 | 旧版原子临时文件升级后仍会被重复恢复：新清理只覆盖 `.partial`，旧版 `.removing-<tag>.<file>.tmp.<pid>.<hex>.tmp` 仍匹配 `NOTE_TEMP_PATTERN`，会与原隐藏笔记一起被恢复。 | `src/host/modules/notes/files/recovery.ts:12`、`src/host/modules/notes/files/recovery.ts:106-110` | 低 | 升级启动时清理旧命名的原子临时文件，或在恢复解析时显式排除。 |
| HARD-009 | `parseFrontMatter` 对非标准结束分隔符更严格：`--- # comment`、`----`、`---x` 以前能识别 front matter，现在整个文件都当正文，后续写入可能用文件名派生 id 并把旧 YAML 重复进正文。 | `src/host/modules/notes/files/paths.ts:130` | 低 | 明确支持的结束定界符语法；若不支持，应在读取时识别并提示/迁移，避免静默丢失元数据。 |
| HARD-010 | 无 docId、无 `.doc` 的 legacy 笔记不再缓存解析结果：`bindHistoryDoc` 返回 `keep:true` 导致 `resolveRecord` 置 `resolved=false`，每次 list/read 都重新读文件和 stat。 | `src/host/modules/notes/files/store.ts:59`、`src/host/modules/notes/files/history.ts:57-58` | 低 | 区分“没有历史绑定”和“绑定存在但待恢复”，对前者恢复正常缓存。 |
| HARD-011 | SMIL 清理未覆盖全部动画元素：`<animateColor>` 仍保留；FTR/测试只验证了五个元素。 | `src/host/modules/reading/visual/epub/document.ts:135`、`tests/epub-error-ui.test.ts:278-285` | 低 | 按 SVG 动画元素全集移除，或结构性禁用 SVG 动画；测试覆盖全部移除元素。 |
| HARD-012 | 测试与覆盖缺口：未覆盖带数据 tombstone 复活、复活轮副本未扫描、Windows 大小写改名、跨根同内容切换、恢复目标根不可访问、章节 HTML 升级缓存、旧原子临时文件、非标准 front matter、无 docId legacy 缓存；EPUB 未用真实浏览器测 DSD/SMIL/外部 SVG/CSS 转义/URL 属性；部分测试只断言 `.tmp` 而未检查 `.partial` 或旧临时命名。 | `tests/library-duplicate-relation.test.ts`、`tests/note-hardening.test.ts`、`tests/note-migrate.test.ts`、`tests/epub-error-ui.test.ts`、`tests/search-provider-fallback.test.ts`、`tests/pdf-destroy.test.ts` | 低 | 为每条加固项补真实浏览器/故障注入/兼容性用例；更新已失效的临时文件断言。 |

EPUB 清洗属于对抗性长尾，逐标签、逐属性列举的收益会持续下降；建议将外部资源禁用、沙箱/CSP 或清洗模型升级作为独立的结构性加固任务，而不是继续追加单点黑名单。

## 全量复审 P2 项

| ID | 问题与影响 | 位置 | 级别 | 建议 |
|---|---|---|---|---|
| HARD-013 | EPUB 允许 `data:text/css` 样式表，内部 `@import` 可在 headless Chrome 发起远程 CSS/图片请求；远程阻断只覆盖显式 URL 和本地 CSS。 | `src/host/modules/reading/visual/epub/document.ts:44`、`src/host/modules/reading/visual/epub/document.ts:175-182`、`src/host/modules/reading/visual/epub/css.ts:18` | 中 | 移除/拒绝 data 样式表和远程 @import，或改用完全禁用外部资源的结构性方案。 |
| HARD-014 | `reader_digest` 遍历所有已解析章节，包含 `skip` 的标题页，同时标题页文本又合并进下一章；图谱多出章节、重复内容并虚增字数。 | `src/host/modules/reading/tool-service.ts:99-105`、`src/host/modules/reading/formats/epub/index.ts:48-62` | 低 | 过滤 `skip` 章节，或与 TOC/搜索的过滤规则统一。 |
| HARD-015 | 字面搜索遍历所有章节，不跳过 EPUB `skip` 标题页；同一内容出现两次，还会返回跳转到隐藏章节的结果。 | `src/host/modules/search/provider.ts:219-238`、`src/host/modules/reading/formats/epub/index.ts:45-58` | 中 | 在字面搜索中应用与语义索引/阅读器一致的 skip 过滤。 |
| HARD-016 | 语义索引身份只含内容键、模型和配置指纹，不含解析器/分块版本；升级改变章节切分后可能复用旧向量和旧偏移。 | `src/host/modules/search/index-store.ts:18-27`、`src/host/modules/search/index-store.ts:110-114`、`src/host/modules/reading/parse.ts:7` | 中 | 将解析器和 chunk 版本纳入索引身份，变更时重建。 |
| HARD-017 | Unicode 小写扩展（如 `İ`）使字面搜索的命中索引与原文偏移不一致，摘要/引用/定位错位。 | `src/host/modules/search/provider.ts:209-250`、`src/host/modules/search/local-sources.ts:58-70` | 低 | 建立小写字符串到原文字符的映射，或限制大小写折叠范围。 |
| HARD-018 | 嵌入响应体大小限制只在 `response.text()` 完整缓冲后检查；chunked 或伪造 content-length 的响应会先占用大量内存。 | `src/host/modules/search/embeddings.ts:100-114` | 低 | 流式读取并设置硬上限，或使用可限制的 fetch body reader。 |
| HARD-019 | 隐私清理由无关缓存读取阻断：清语义索引仍先读翻译缓存/书库，清翻译仍先读语义/书库，任一 I/O 失败导致请求的清理解除失败。 | `src/host/modules/privacy/service.ts:91-101`、`src/host/modules/privacy/service.ts:215-235` | 低 | 按目标依赖读取，清理前避免无关 store 的失败耦合。 |
| HARD-020 | 自定义 SearchProvider 的额外 `kind` 字段会覆盖强制注入的 `text`，结果被当作 annotation/note 等类型解析但缺少对应字段。 | `src/host/modules/search/service.ts:212` | 低 | 用 `{ ...match, kind: 'text' }` 或剥离 provider 的 `kind`。 |
| HARD-021 | 旧数据中同一会话挂在两本书时，上下文同步按更新时间升序只初始化最旧绑定；`sessionBook`/选择器使用最新绑定，模型上下文和 UI 指向不同书。 | `src/host/modules/companion/service.ts:171-198`、`src/host/modules/companion/service.ts:207-222`、`src/host/modules/companion/session-list.ts:38-47` | 中 | 与选择器使用同一“最新绑定优先”规则，忽略旧重复项。 |
| HARD-022 | 同一 `noteDrafts` create 草稿被并发 apply 时会创建两篇长笔记；写入成功但删除草稿失败后重试也会重复创建。 | `src/host/modules/notes/drafts.ts:170-189` | 中 | 按草稿 id 串行化或增加幂等标记；先提交正文再安全消费草稿。 |
| HARD-023 | 当前绑定的会话已归档时，选择器过滤掉后仍无条件把当前会话加回；UI 显示不可用会话，选中后失败。 | `src/host/modules/companion/session-list.ts:125-135` | 低 | 归档过滤与当前绑定回退统一，已归档时清空/切回可用会话。 |
| HARD-024 | 记忆/角色卡/长笔记历史裁剪发生在正文原子写入提交之前；主写入失败时旧历史已删除、当前内容快照重复，编辑未成功却损失历史。 | `src/host/lib/card-store.ts:130-140`、`src/host/lib/card-store.ts:156-166`、`src/host/modules/notes/files/store.ts:178-186` | 低 | 正文提交成功后再裁剪/提升历史，失败时保持旧历史。 |
| HARD-025 | PDF 页视图加载 effect 依赖整个 `screen`；翻页导致 chapter sync 更新 screen 后会重复请求同一页并闪烁 loading。 | `src/client/modules/reader/use-visual.ts:104-258` | 中 | 依赖收窄到 book/page/相关布局值，分离元数据更新与资源加载。 |
| HARD-026 | 侧栏在聊天跳转失败或章节加载失败时进入不可恢复错误页，TOC/翻页栏/内容消失且无重试/返回。 | `src/client/modules/sidebar/SidebarReaderView.ts:155-160`、`src/client/modules/sidebar/use-sidebar-reader.ts:75`、`src/client/modules/sidebar/use-sidebar-reader.ts:81` | 中 | 非致命导航错误保留当前阅读器并显示可关闭/重试的提示。 |
| HARD-027 | 阅读器 action 轮询连续 5 次 RPC 失败后 `disabledRef` 永久锁死，短暂离线后不再取动作且无恢复路径。 | `src/client/modules/reader/use-reader-actions.ts:19-22`、`src/client/modules/reader/use-reader-actions.ts:71-78` | 中 | 连续失败只做退避，成功/可见性/书变化时重置；避免永久禁用。 |
| HARD-028 | 侧栏到主阅读器的进度同步只带 chapterId/chapterFraction，没有 page/percent；扫描版 PDF 只有一个 `scan` 章节，侧栏翻页不会让主阅读器跟随。 | `src/client/modules/sidebar/use-sidebar-progress.ts:187-192`、`src/client/modules/reader/progress-sync.ts:3-8`、`src/client/modules/reader/use-reader-sync.ts:29-40` | 中 | 事件携带 page/percent 和 scanOnly 标识，主阅读器据此同步 PDF 页。 |
| HARD-029 | 自适应 PDF 比例使用模块级单一 viewport；主阅读器和侧栏同时显示 PDF 时会用对方容器尺寸算比例，且非零时不订阅后续 resize。 | `src/client/modules/reader/pdf-viewport.ts:12-25` | 低 | viewport 按 viewer/book 所有者隔离，切书时重新订阅。 |
| HARD-030 | 笔记的章节/颜色筛选跨书保留且不随选项消失重置；切书后旧筛选可能隐藏全部批注且无控件可清除。 | `src/client/modules/notes/NotesBodyView.ts:23`、`src/client/modules/notes/NotesBodyView.ts:59-64`、`src/client/modules/notes/NotesBodyView.ts:148-170` | 中 | 按书重置筛选，或在选项失效时自动清除。 |
| HARD-031 | 隐私状态只在挂载、构建和清理后刷新；打开隐私面板不重新读取，缓存数停在旧值，首次加载失败也无重试。 | `src/client/modules/privacy/use-privacy.ts:31`、`src/client/modules/privacy/use-privacy.ts:40-42`、`src/client/modules/reader/use-reader-panel.ts:33`、`src/client/modules/privacy/PrivacyPanel.ts:123` | 中 | 面板打开/可见时刷新，失败提供重试。 |
| HARD-032 | 快捷键处理不检查 `event.repeat`，长按 `i`/`f`/`b` 会反复开关或添加/删除书签。 | `src/client/modules/reader/use-reader-shortcuts.ts:80`、`src/client/modules/reader/shortcuts.ts:39` | 低 | 忽略重复 keydown（或有状态切换需确认）。 |
| HARD-033 | 阅读器快捷键只排除 shortcut panel，设置/帮助/笔记/预设等浮层打开且焦点在非交互区域时会穿透翻页、开关沉浸、书签和搜索。 | `src/client/modules/reader/use-reader-shortcuts.ts:78`、`src/client/modules/settings/SettingsDrawer.ts:40` | 低 | 全局浮层状态纳入快捷键门控，Escape 处理阻止事件继续传播。 |
| HARD-034 | 翻译 provider 列表只加载一次，首次 RPC 失败后设置页无法显示可选 provider，直到面板重挂载。 | `src/client/modules/translation/use-reader-translation.ts:79`、`src/client/modules/translation/TranslationSettings.ts:23` | 低 | 打开设置时重试/刷新，失败保留重试入口。 |
| HARD-035 | 长笔记轮询条件缺少 `chatOpen`，关闭伴读面板后仍每 4 秒调用 `noteFiles.list`。 | `src/client/modules/reader/use-reader-notes.ts:59`、`src/client/modules/notes/use-long-notes.ts:120` | 低 | 将 `chatOpen` 纳入轮询/加载门控。 |
| HARD-036 | 翻译同意 UI 在 `localStorage` 写入失败时仍显示已同意/已启用，但翻译路径读取存储会再次要求同意，状态源不一致。 | `src/client/modules/translation/use-reader-translation.ts:218`、`src/client/modules/translation/use-reader-translation.ts:226`、`src/client/modules/translation/use-reader-translation.ts:278`、`src/client/lib/translation-preferences.ts:72` | 低 | 写存储失败时拒绝设置状态或显示明确错误；统一同意状态来源。 |
| HARD-037 | 预设存储 I/O 失败（EACCES/EPERM/EISDIR 等）被包装成 `invalid-prompt`，原始 OS 报错/路径传给 UI，并让 `list` 整体失败。 | `src/host/modules/prompts/handlers.ts:27-30`、`src/client/modules/companion/PromptPresetManager.ts:90`、`src/client/modules/companion/PromptPresetManager.ts:105`、`src/client/modules/companion/PromptPresetManager.ts:120` | 中 | 仅格式/校验错误用 invalid-prompt；内部 I/O 走脱敏 500，UI 按新错误处理。 |
| HARD-038 | 动作回执撤销把任意内部错误包装成 400 `undo-failed` 并携带原始消息。 | `src/host/modules/actions/service.ts:103-106` | 低 | 区分业务失败与内部 I/O；内部错误走脱敏 500。 |
| HARD-039 | 一次 `take` 返回的所有动作共用同一个 15 秒租约；客户端串行处理较慢时后面的动作过期、被重排并重复执行。 | `src/host/modules/actions/store.ts:92-107`、`src/client/modules/reader/use-reader-actions.ts:55-70` | 低 | 单动作租约或按执行进度续租，避免整批同截止时间。 |
| HARD-040 | 导出的 `api.handleRpc` 对非 `PluginError` 返回原始错误码和消息（可能含绝对路径），与正式 HTTP 路由的 500 脱敏行为不一致。 | `src/host/api.ts:72-84` | 低 | 在 facade 复用统一错误规范化，或把 facade 标记为内部测试接口并限制外传。 |
| HARD-041 | 插件 dispose 只清理书库监视；PDF/EPUB renderer promise、打开的 document 和语义索引构建任务没有确定性销毁，卸载后可能继续运行或占用资源。 | `src/host/app.ts:277-279`、`src/host/modules/reading/assets.ts:58-75`、`src/host/modules/reading/visual/pdf.ts:109-184` | 低 | 为 reader renderer/索引构建提供 dispose，并在 app 卸载时 await 全部清理。 |
| HARD-042 | 同一轮扫描中 tombstone 复活、其继承的主记录消失且另一副本存活时，复活记录可凭 mtime 成为 canonical，存活副本被置为其副本。 | `src/host/modules/library/index-store.ts:159-160`、`src/host/modules/library/index-store.ts:225-254`、`src/host/modules/library/record-roles.ts:13-31` | 中 | 同时消失的主记录需先确定存活的继任者，再比较复活记录；避免只按 mtime 选 canonical。 |
| HARD-043 | 会话代次/关闭墓碑超过 200 条后被回收：已释放会话的迟到写入到达时 `entryOf` 会以新开放条目重建并接受；已改绑会话丢失 `previousBookId` 后也可能被旧书写入覆盖。排队中的写入已保护，但回收后才到的写入会重开。 | `src/host/modules/companion/reading-context.ts:90-97`、`src/host/modules/companion/reading-context.ts:119-128`、`src/host/modules/companion/reading-context.ts:136-141`、`src/host/modules/companion/reading-context.ts:189-196` | 中 | 关闭墓碑不要被可回收条目淘汰，或使用不可复用的全局代次/完整绑定历史；超过容量时也不能重开已释放会话。 |
| HARD-044 | 恢复长笔记时沿用备份里的旧目录名：`.book.json` 重写为目标 id，但目录后缀仍是旧 id。之后该 `.book.json` 再损坏时 `nameMayOwn` 只认目标 id 的 8 位后缀，目录被当成外书损坏，笔记隐藏且 `create` 新建第二个目录。 | `src/host/modules/backup/long-notes.ts:127`、`src/host/modules/notes/files/dirs.ts:35-38`、`src/host/modules/notes/files/dirs.ts:62-68` | 中 | 恢复时按目标 id 生成目录名，或使用不依赖目录名的归属索引；补“恢复后再损坏”的用例。 |
| HARD-045 | `containerIndent` 只在行首 0 空格时重置；列表后以 1–3 个空格开头的顶层段落后，紧跟的 4 空格围栏会被错误当成列表内代码块。 | `src/shared/markdown.ts:101-102`、`src/shared/markdown.ts:168-182` | 中 | 按 Markdown 块结构跟踪列表容器，列表结束/非列表行时正确退出容器，而不是依赖行首绝对空格数。 |
| HARD-046 | 客户端新解析器支持 alt 中含 `]` 的图片（代码 span/转义），但宿主图片重写正则仍排除含 `]` 的 alt；相对图片地址不会重写，浏览器按应用源站请求而破图。 | `src/host/modules/reading/markdown-images.ts:3`、`src/client/modules/markdown/inline.ts:54-71` | 低 | 统一 host/client 的图片 alt 解析规则，或改用共享 tokenizer 来找重写目标。 |
| HARD-047 | 链接标签内允许裸自动链接 `<https://...>`，`allowLinks=false` 没有拦住该分支，生成嵌套 `<a>`（无效 HTML）。 | `src/client/modules/markdown/inline.ts:90-98`、`src/client/modules/markdown/inline.ts:166-174` | 低 | 在禁止嵌套链接的递归解析上下文中也禁用 autolink。 |
| HARD-048 | `parseImage` 不检查 `![`，任何 `!` 后跟 `](dest)` 都会变成图片；宿主不识别这种非 `![` 形式，相对路径不会重写。 | `src/client/modules/markdown/inline.ts:81-87`、`src/client/modules/markdown/inline.ts:142-143` | 低 | 只有 `start+1` 为 `[` 时才进入图片解析，补普通感叹号文本用例。 |
| HARD-049 | 裸 URL 正则会把紧邻的反引号代码 span 吞进 URL；同一文本以前按 URL + code 渲染。 | `src/client/modules/markdown/inline.ts:175-183` | 低 | 裸 URL 遇到反引号时停止，或让代码 span 优先分词。 |
| HARD-050 | 任务列表 `- [ ] task` 的 `containerIndent` 按整行计算为 6，而不是列表项内容缩进 2；深层围栏会被错误接受/提前闭合。 | `src/shared/markdown.ts:165-170` | 低 | 用列表标记后的内容起点计算缩进，和普通列表项保持一致。 |
| HARD-051 | 链接/alt 标签内的 `bracketEnd` 识别反斜杠，但 `findDelimiter`/`parseInline` 未完整处理其他转义；`[a \*b\*](url)` 会产生错位 `<em>`。这是旧的全局转义缺陷，新标签内解析暴露了它。 | `src/client/modules/markdown/inline.ts:41-61` | 低 | 统一反斜杠转义分词，在链接标签和强调解析中共享。 |
| HARD-052 | 未闭合的 `[^`、`[a](` 路径仍为既有平方复杂度，大段畸形输入可长时间占用客户端主线程；不是本轮引入。 | `src/client/modules/markdown/inline.ts:41-79` | 低 | 用一次扫描记录分隔符/括号位置，避免每个起点重新扫描后缀。 |
| HARD-053 | 隐私测试 `privacy_stats_ignore_indexes_for_removed_books` 在完整 verify 中偶发写 `ghost.json` 时 ENOENT；单独重跑和后续完整 verify 均通过，未证实与本轮改动相关。 | `tests/privacy.test.ts:79` | 低 | 排查测试 setup 中 embeddings 目录创建与语义初始化完成的时序，或显式等待/隔离 fixture。 |
