# EPUB 视觉

- **ID：** FTR-010
- **名称：** EPUB 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/epub/index.ts`（`createEpubVisual`）；`src/host/modules/reading/visual/epub/archive.ts`（`createEpubArchive`）；`src/host/modules/reading/assets.ts`（`createReadingAssets`）；`src/host/modules/reading/formats/epub/index.ts`（`parseEpub` 的 `href`）；`src/host/api.ts`（`epubDocument`、`epubAsset`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/epub-visual.test.ts`；`tests/paging.test.ts`

## 行为

打开 EPUB 时，Host 按内容指纹、大小与 mtime 分版本解压到 `$DSH_HOME/dsh-readpilot/assets/<bookId>/<version>/`，原子切换并保留旧版本；同版本并发只重建一次，版本变化不复用旧 pending，返回前复核。Client 用 iframe 加载 `/api/dsh-readpilot/epub-doc`，Host 返回清洗 XHTML，并把 CSS、图片、字体 URL 改写为 `/api/dsh-readpilot/epub-asset`；非法百分号转义回退原路径。章节链接与资源 URL 带书 `contentKey` 版本（旧记录退回 mtime），归档按内容指纹、mtime 与大小校验，保留时间戳替换仍重建；iframe 入口 URL 仍带 mtime。沿用全局模式与一/两栏排版，滚轮/按钮翻页与章界切章；滚动与单页按高度推导 A4 页宽居中，双页跨度 `2 × A4 页宽 + 40px`，窄屏夹取，宽高变化重测。目录切章，选区预填伴读/笔记，搜索/笔记切章高亮。分页见 [FTR-019](FTR-019-paged-reading.md)。面板重挂载按当前章节重建 iframe。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createEpubVisual` | `src/host/modules/reading/visual/epub/index.ts:createEpubVisual` | 解压、清洗、改写 URL |
| `parseEpub` | `src/host/modules/reading/formats/epub/index.ts:parseEpub` | 写相对 OPF 的 href |
| `epubDocument` | `src/host/api.ts:epubDocument` | 返回清洗后章节 HTML |
| `epubAsset` | `src/host/api.ts:epubAsset` | 返回 CSS/图片/字体字节 |
| `useVisual` | `src/client/modules/reader/use-visual.ts:useVisual` | iframe 状态、切章与配色 |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | iframe 与分页容器 |
| `ReaderPanelView` | `src/client/modules/reader/ReaderPanelView.ts:ReaderPanelView` | 组合阅读器、TOC 与笔记层 |

## 约束与失败行为

iframe `sandbox="allow-same-origin"` 不启用脚本；script、事件属性、iframe/object/form、`javascript:` 与远程 URL 清除。资源须在解压根内，拒绝 `..`/绝对路径；CSS `url()` 改写为资源路由，远程置空；`srcset` 逐候选清洗，保留 `data:` 与本地，丢弃远程与 `javascript:`。加密、缺 container/OPF、路径穿越或损坏章节返回明确错误。多栏 CSS 分页不生成 CFI/印刷页码；固定宽高、浮动或分栏可能不理想；A4 页宽仅为框宽，双页每栏均分；背景色见 FTR-011，图片、字体与布局保持原书。

## 验收与测试

- 解压/清洗/路径：（`epub_visual_prepare_spine`）、（`epub_visual_sanitizes_document`）、（`epub_visual_asset_urls_and_path_guard`）。
- 版本/清洗/边界：（`epub_visual_document_urls_carry_version`）、（`epub_visual_asset_css_urls_carry_version`）、（`epub_visual_srcset_filters_remote_and_keeps_data`）、（`epub_visual_tolerates_malformed_percent_escape`）。
- 并发/替换：（`epub_visual_concurrent_prepare_shares_rebuild`）、（`epub_visual_prepare_rebuilds_when_version_changes`）、（`epub_visual_reads_survive_rebuild_switch`）、（`epub_visual_rebuilds_when_replacement_keeps_timestamp`）、（`epub_visual_assets_use_content_key_and_cache_headers`）。
- 恢复/偏好：（`visual_target_restores_epub_frame`）、（`reading_preferences_default_single_paged`）、（`reading_preferences_are_global_and_validate_values`）。
