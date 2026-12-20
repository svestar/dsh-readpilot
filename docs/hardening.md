# 加固待办（非阻塞）

本页记录已确认、但不作为当前发布阻塞项的加固问题。它们不同于 [bugs.md](bugs.md) 中的待修复阻塞缺陷，也不是 [roadmap.md](roadmap.md) 中的未实现功能；多数来自既有实现、升级兼容、安全对抗长尾、低概率边界或测试缺口。这里不要求随每轮发布清零；修复后删除对应行，并同步相关 FTR、代码与测试。

来源：2026-12-20 第十一轮复审（`09843cd..55e5d30`）中未列入阻塞项的问题。这里的级别用于排序，不表示当前发布阻塞。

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
