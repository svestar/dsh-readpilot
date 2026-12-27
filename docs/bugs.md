# 待修复 Bug

本页只记录已确认但尚未修复的缺陷；修复并复检后删除对应行，并在相关 FTR 与测试中保留可验收行为。功能候选见 [roadmap](roadmap.md)，不阻塞发布的加固项见 [hardening](hardening.md)，各功能的已知限制见 [功能索引](features/index.md)。BUG 编号递增，历史记录以版本历史为准。

## 阻塞项

| ID | 问题与影响 | 位置 | 验证 | 修复方向 |
|---|---|---|---|---|
| BUG-394 | P2：自动 `scrollIntoView` 定位选区会触发 scroll，误走解锁并清掉未对应进度提示；延迟 effect 可能把当前回退章写回，覆盖用户旧进度。只把 scroll 全部压住同样会破坏真实滚动的解锁。 | `src/client/modules/reader/use-reader-agent.ts:183`、`src/client/modules/reader/use-reader-agent.ts:219`、`src/client/modules/reader/use-reading-progress.ts:189`、`src/client/modules/reader/use-reader-view.ts:52-55` | 代码审查；hook 探针直接跑 `useReaderView` 的 scroll 回调曾出现清提示和 `c001` 写回；未完成实际选区动作的端到端验证。 | 区分定位选区与阅读导航，不让程序滚动解除或重置未对应保护；保留真实滚动和显式导航行为，补生产路径回归。 |
