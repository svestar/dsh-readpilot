# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-20 第十轮复审的 BUG-234～250 已全部修复并移出。以下为第十一轮复审确认的阻塞项；不阻塞发布的加固项见 [hardening](hardening.md)。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线绑定书/键并离开书库清空见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式且旧 manifest 无大小过滤见 [FTR-046](features/FTR-046-backup-restore.md)；书库根不可访问保留索引、扫描完整性/竞态延迟确认、消失或确定性排除记录保留为 tombstone（不自动清理，恢复文件按路径/内容键复用原 id）、连续两轮不可读退休与探测代次仅进程内有效见 [FTR-045](features/FTR-045-book-identity.md)、[FTR-087](features/FTR-087-library-scan-integrity.md) 与 [ADR-020](decisions/ADR-020-book-identity.md)；EPUB 版本清理/租约跨进程边界、媒体错误识别依赖同源 iframe、RCDATA 转义与多轮重解析、书内 `data-dsh-readpilot*` 属性清洗剥离、template/声明式 shadow 与 SMIL 移除、非业务 500 脱敏结构化标记与旧无标记错误页兜底（正常章节带 `data-dsh-readpilot-document` 标记时跳过）、仅可重试错误显示重试见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名与 id 冲突事务式迁移（暂存 `.history/<id>.staging-*`，多 stale/归属不明保守保留）、缺 docId 快照规范化与升级前缺 docId 快照保留（补该行可恢复）、绑定存在而笔记缺 docId 不阻断读写、归属不明隐藏笔记保留目录、`.partial` 原子中间文件清理、GC 读取失败保守保留与待恢复项暂停回收见 [FTR-025](features/FTR-025-note-history.md) 与 [FTR-088](features/FTR-088-note-history-binding.md)；搜索降级统一按 `degradesToLiteral` 判定（内置 semantic/hybrid 与声明该标记的自定义 provider 均改标 literal，未声明的自定义保留自身 provider/mode），fallback 以 `cause` 区分整体不可用与部分降级、缺省按 partial 处理见 [FTR-071](features/FTR-071-semantic-search.md)、[FTR-066](features/FTR-066-search-scope.md) 与 [FTR-069](features/FTR-069-search-multi-target-ui.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。

来源：2026-12-20 对修复提交 `09843cd..55e5d30` 的第十一轮复审，仅列发布阻塞项。

## 高优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-251 | 带用户数据的 tombstone 复活后仍形成不可删除的重复关系：本轮让存活副本优先成为 canonical；若用户数据实际在复活主记录 P 上，P 会变成 `duplicateOf C`，删除 P 因“副本已有数据”被拒，删除 C 又因剩余 P 有数据被拒，与 BUG-234 同类但发生在相反的数据分布上。 | `src/host/modules/library/index-store.ts:151`、`src/host/modules/library/index-store.ts:164`、`src/host/modules/library/index-store.ts:227-231`、`src/host/modules/library/duplicate.ts:97-112` | 已复现 | 主副本选择需结合用户数据归属，允许安全迁移数据后删除；补数据在复活记录或两侧的用例。 |

## 中优先级

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-252 | tombstone 角色修复不是持久状态：复活 P 的那一轮若存活副本 C 因目录暂时不可读或扫描截断不在 `resolved` 中，P 会被写成无 `duplicateOf` 的活跃记录；下一轮两者都扫描后，P 的新 mtime 又让它成为 canonical，C 重新变成副本。 | `src/host/modules/library/index-store.ts:151-164`、`src/host/modules/library/index-store.ts:197-206`、`src/host/modules/library/index-store.ts:227-231` | 已复现 | 为复活记录持久标记原 tombstone/主副身份，或在后续扫描按原 canonical 与数据归属重算，不只依赖一轮 `wasCanonical`。 |
| BUG-253 | Windows 仅大小写改名产生新 id 与两条活跃记录：`book.txt` → `Book.txt` 且内容变化时，`byPath` 的精确字符串比较未命中，`findRename` 也未命中；`bookIdFor` 在 win32 大小写归一化，`allocateId` 却把旧记录键当作占用，派生出新 id。旧记录因 Windows 大小写不敏感 stat 仍成功而未被墓碑化，原 id 的笔记/进度孤立。 | `src/host/modules/library/index-store.ts:113-130`、`src/host/modules/library/book.ts:62-65` | 已复现 | Windows 路径比较按同一归一化规则处理，已存在大小写等价路径视为同一记录；补大小写改名用例。 |
| BUG-254 | `write`/`restore` 销毁被 `bindHistoryDoc` 标记为 `keep` 的待恢复历史：`bindHistoryDoc` 返回 `{docId:null, keep:true}` 时，`writeHistory` 不遵守 `keep`，把目录改名为 `.stale-*`，写入新快照后标记 `.committed` 并删除；原 `.doc` 与隐藏笔记旧快照永久丢失，隐藏文件仍 pending。 | `src/host/modules/notes/files/history.ts:99-102`、`src/host/modules/notes/files/history.ts:125-132`、`src/host/modules/notes/files/history.ts:160-164`、`src/host/modules/notes/files/store.ts:176`、`src/host/modules/notes/files/store.ts:262` | 已复现 | `writeHistory` 不得对保留中的目录执行提交删除；等待恢复归属确定后再迁移或按安全方式合并，并断言旧 `.doc`/快照在写入后仍存在。 |
| BUG-255 | `findRename` 会把其他书库的活动记录当作改名候选：从书库 A 切到 B，B 中存在与 A 旧书相同内容的文件时，扫描复用 A 记录的 `bookId` 并覆盖索引路径为 B，A 的记录被静默删除；切回 A 会再次发生。根过滤只处理根不可访问时的返回列表，没有约束跨根改名迁移。 | `src/host/modules/library/index-store.ts:131-139` | 已复现 | 改名候选只允许来自当前书库根；跨根记录不得被路径迁移复用，补同内容跨根测试。 |
