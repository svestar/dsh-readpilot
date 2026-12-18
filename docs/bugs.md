# 待修复 Bug

本页记录已确认但尚未修复的缺陷。修复后删除对应行，并在相关 FTR 与测试中补上可验收行为；功能候选仍见 [roadmap](roadmap.md)。

2026-12-17 代码审计与 2026-12-19 五轮复审确认的条目均已修复并移出，当前没有待修复缺陷。已知限制记录在各 FTR：分页跳转的块内偏移精度见 [FTR-026](features/FTR-026-chat-jump.md)，PDF 等格式首尾采样内容指纹与保留时间戳替换的缓存限制见 [FTR-045](features/FTR-045-book-identity.md) 与 [FTR-009](features/FTR-009-pdf-visual.md)，EPUB 版本清理与租约跨进程边界及快照完整复检成本见 [FTR-010](features/FTR-010-epub-visual.md)，对话收藏成功缓存短 TTL 与客户端已知失效路径见 [FTR-051](features/FTR-051-conversation-favorite.md)。
