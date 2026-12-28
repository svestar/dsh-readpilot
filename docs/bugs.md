# 待修复 Bug

本页只记录已确认但尚未修复的缺陷；修复并复检后删除对应行，并在相关 FTR 与测试中保留可验收行为。功能候选见 [roadmap](roadmap.md)，不阻塞发布的加固项见 [hardening](hardening.md)，各功能的已知限制见 [功能索引](features/index.md)。BUG 编号递增，历史记录以版本历史为准。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-395 | 解析器章节合并迁移不重算旧比例：解析升级把旧章节合入更大的新章节后，旧 `chapterFraction`/`percent` 仍直接套到新章节，进度在合并后的章节内可能明显偏前/偏后。解析升级由插件负责，不能把这种偏移留作 hardening。 | `src/host/modules/reading/chapter-migration.ts:180-182`、`src/host/modules/reading/chapter-migration.ts:216-220` | 代码审查（由 HARD-074 升回） | 按旧章节内容在合并后新章节中的偏移重算 `chapterFraction`/`percent`；补章节合并后的进度迁移与打开位置测试。 |
| BUG-396 | v15 解析升级时，同标题且正文完全相同的重复章节被 `buildChapterMapping` 放弃映射；章 id、标题、正文都未变也会把进度标 `chapterUnresolved` 并回退首章，批注可能失绑。用户未改书内容，属于插件解析升级兼容问题，不能作为用户自行承担的限制。 | `src/host/modules/reading/chapter-migration.ts:47-67`、`src/host/modules/reading/chapter-migration.ts:214`、`src/host/modules/reading/chapter-migration.ts:274-281` | 代码审查（由 HARD-146 升回） | 旧/新同 id 章节标题与正文相同时按同章映射，或对重复章节以 id/顺序消歧；补同标题同正文升级迁移用例。 |
