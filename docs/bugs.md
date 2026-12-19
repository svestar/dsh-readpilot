# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 前七轮复审确认的条目均已修复并移出，当前没有待修复缺陷。已知限制记录在各 FTR：分页跳转的块内偏移精度、PDF 页数未知时越界跳转的探测/夹取请求与恢复跳过基线见 [FTR-026](features/FTR-026-chat-jump.md)、[FTR-019](features/FTR-019-paged-reading.md) 与 [FTR-035](features/FTR-035-workspace-sidebar-reader.md)；PDF 等格式首尾采样内容指纹、保留时间戳替换缓存限制与扫描期 legacy 键 64 MiB 上限见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)；备份 legacy 候选只限全文哈希格式且旧 manifest 无大小过滤见 [FTR-046](features/FTR-046-backup-restore.md)；EPUB 版本清理/租约跨进程边界、快照完整复检成本与媒体错误识别依赖同源 iframe 且非业务 500 不返回结构化错误见 [FTR-010](features/FTR-010-epub-visual.md) 与 [FTR-058](features/FTR-058-error-localization.md)；笔记删除后回收目录延迟清理、回滚失败隐藏笔记恢复命名派生、缺 docId 快照规范化与公开方法异步拒绝约定见 [FTR-025](features/FTR-025-note-history.md)；搜索 fallback 名称为任意非空 provider 且降级计为不完整见 [FTR-071](features/FTR-071-semantic-search.md)；对话收藏成功缓存短 TTL/容量上限与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。
