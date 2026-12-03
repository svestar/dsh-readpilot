# ADR-031：Agent 工具契约与适配层

- **状态：** accepted
- **日期：** 2026-12-03
- **范围：** FTR-004、FTR-062、FTR-063、FTR-064

## 背景

Agent 工具目前共享 `ToolDefinition` 和 `ReaderToolApi`，但后者已膨胀为包含书库、读取、搜索、笔记、动作和语言的宽门面；各工具的输出结构、locator、截断字段和错误语义仍在按功能逐次补齐。继续这样推进会重复产生契约漂移，应该先冻结领域契约，再做工具适配。

## 决策

1. **统一领域契约，不统一业务语义**：所有工具共享 `DocumentLocation`、`ResourceRef`、`Evidence`、错误码、截断/覆盖/续读和动作状态规范；读取、检索、笔记、动作仍保留各自的结果形状，不强迫所有结果进入同一个 `{ ok, data }` 包装。
2. **统一工具定义方式**：新增 `defineReaderTool<TInput, TOutput>` 适配器，统一输入/输出 schema、错误映射、无损 JSON、prompt 元数据和注册；不为所有工具引入 `execute(action, args)` 之类的通用入口。
3. **工具是适配层**：工具只负责参数解析、调用领域服务和结构化返回；书名/章节/locator 解析、权限和业务规则由共享领域模块实现，不在工具内复制。
4. **依赖按能力拆窄**：工具依赖窄端口（如 `BookLookup`、`ReadingReader`、`NotesReader`），不再把完整 `ReaderToolApi` 传给每个工具；`ReaderToolApi` 只保留装配用途并逐步收窄。
5. **输入输出命名固定**：工具输入继续用 `book`（id 或标题），领域契约和输出用 `bookId`；位置统一使用 `bookId/chapterId/blockIndex/offset/page/quote`，旧 locator 字符串兼容。
6. **先迁移垂直切片**：先让 `reader_context`、`reader_read`、`reader_note` 使用新契约，验证 locator、range、笔记定位和截断语义；再迁移其余工具。迁移期间旧调用保持兼容。

## 备选方案

- 做一个覆盖全部工具的 `ReaderTool.execute(operation, payload)`：schema、类型和失败语义会退化，最终只是更大的 `ReaderToolApi`。
- 只保留现状、逐工具修补：每次新增能力都引入新的字段和位置口径，契约继续漂移。
- 一次性重写全部工具：改动面过大，无法在不冻结行为的情况下验证迁移收益。

## 后果

收益：位置、证据、错误和结果元数据可复用；工具更容易组合；输入 schema 与 TypeScript 类型有单一来源；新增能力不再复制解析逻辑。

代价：需要引入适配层和窄端口，迁移期间存在新旧两套工具定义；`ReaderToolApi` 的收窄会产生兼容性调整；需要契约测试和逐切片回归。

验证：先以 `reader_context`、`reader_read`、`reader_note` 的 locator/range 场景做回归，再迁移其余工具；旧的 offset/章节调用必须保持行为不变。具体优先级见 `docs/roadmap.md`。
