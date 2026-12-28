# 书库配置

- **ID：** FTR-001
- **名称：** 书库配置
- **状态：** active
- **代码：** `src/host/api.ts`（`configureLibrary`、`state`）；`src/host/modules/library/book.ts`（`scanLibrary`、`bookIdFor`）；`src/host/modules/library/scan.ts`（`refreshWatch`）；`src/client/modules/reader/use-reader-state.ts`（`useReaderState`）；`src/client/modules/reader/use-reader-panel.ts`（`configure`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/library.test.ts`；`tests/client-request-races.test.ts`

## 行为

用户可在阅读面板输入一个绝对目录，或通过目录选择器选择目录，然后点击“创建书库”。`configureLibrary` 校验路径、按需创建目录、把该目录注册为 DSH 工作区（已注册则复用），并将 `libraryDir` 与 `workspaceId` 写入 `$DSH_HOME/dsh-readpilot/settings.json`。书库列表在 Host 内缓存 30 秒，短时间内重复请求不再扫描目录；`rescan` 与重新配置书库会强制刷新并清理派生缓存，面板的“重新扫描”按钮调用 `rescan`，不读扫描缓存。Host 提供 `fs` 服务时监听书库根目录的直接子项变化，变更事件立即失效扫描缓存；监听不可用或初始化失败时回退到 30 秒 TTL。面板挂载时立即调用 `state`。配置完成后 `state` 递归扫描该目录（深度 3，最多 2000 个文件，文件元数据并发读取），返回书籍列表与阅读进度。识别 `.txt`、`.md`、`.markdown`、`.epub`、`.pdf`，四种格式均可读；EPUB/PDF 的解析分别由 FTR-006 与 FTR-007 负责。书籍 id 由绝对路径的 SHA-1 前 16 位生成（Windows 路径按小写计算），文件修改不会改变 id；`contentKey` 是独立的内容指纹，用于缓存与身份判断（规则见 FTR-045）。封面 URL 带指纹（旧记录回退 mtime）：EPUB/TXT/MD 为全文哈希，保留时间戳替换也不复用旧图；PDF 等按首尾采样，中间字节变化且时间戳不变时仍可能复用。首次加载失败时显示真实错误和“重试”按钮；首次请求会在短延迟后自动重试一次，面板重挂载时先用最近快照恢复界面。配置成功后切到书库页并采用返回快照；请求返回前面板卸载时迟到的响应被丢弃，不改快照、不切屏，也不改写全局当前屏缓存。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `configureLibrary` | `src/host/api.ts:configureLibrary` | 校验路径、创建工作区、保存设置 |
| `state` | `src/host/api.ts:state` | 汇总设置、书籍、进度与会话映射 |
| `scanLibrary` | `src/host/modules/library/book.ts:scanLibrary` | 递归扫描目录并过滤电子书 |
| `refreshLibraryWatch` | `src/host/modules/library/scan.ts:refreshWatch` | 监听书库根目录并在变更时失效扫描缓存 |
| `bookIdFor` | `src/host/modules/library/book.ts:bookIdFor` | 由路径生成稳定书籍 id |

## 约束与失败行为

路径必须是绝对路径且为目录，否则返回 `invalid-path`。当前环境缺少 `workspaceRegistry` 时返回 `workspace-unavailable`，设置不会写入。扫描跳过隐藏目录、`node_modules`、`AGENTS.md`、空文件与无法读取的目录；同一路径重复配置复用已有工作区，不重复创建。书籍原地读取，不复制原文件。`sessions.json` 损坏时 `state`/`rescan` 降级为空会话映射并照常返回书目，且不改写损坏文件；`settings.json` 损坏时读取报错且不覆盖。

## 验收与测试

- 正常路径：配置目录后返回非空 `workspaceId`，重复配置不再创建工作区（`configure_creates_workspace`）。
- 正常路径：书库根目录变更事件使缓存失效，下一次 `state` 扫描到新文件（`library_scan_watch_invalidates_cache`）。
- 正常路径：封面 URL 使用内容指纹，保留时间戳替换后 URL 变化（`book_cover_url_uses_content_key`）。
- 正常路径：点击“重新扫描”调用宿主 `rescan`（不是 `state`），返回快照更新界面（`reader_refresh_uses_rescan_endpoint`）。
- 正常路径：配置成功后切到书库页并采用返回快照（`reader_configure_switches_to_library`）。
- 失败：配置请求返回前面板卸载，迟到响应不切屏、不改全局当前屏缓存（`reader_unmounted_configure_is_discarded`）。
- 失败：会话映射损坏时书库快照仍返回书目，`rescan` 同样不失败（`state_keeps_books_when_sessions_file_is_corrupt`）。
- 失败：设置损坏时读取报错且原文件不变（`settings_corrupt_file_is_reported_and_kept`）。
