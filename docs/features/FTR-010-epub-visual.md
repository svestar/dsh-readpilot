# EPUB 视觉

- **ID：** FTR-010
- **名称：** EPUB 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/epub/index.ts`（`createEpubVisual`）；`src/host/modules/reading/visual/epub/archive.ts`（`createEpubArchive`）；`src/host/modules/reading/assets.ts`（`createReadingAssets`）；`src/host/modules/reading/formats/epub/index.ts`（`parseEpub` 的 `href`）；`src/host/api.ts`（`epubDocument`、`epubAsset`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/epub-visual.test.ts`；`tests/epub-visual-versions.test.ts`；`tests/paging.test.ts`；`tests/pdf-visual.test.ts`

## 行为

按全文 SHA-256 与 mtime 解压到 `$DSH_HOME/dsh-readpilot/assets/<bookId>/<version>/`：`meta.json`/OPF/spine 齐全才完整，残缺/冲突目录重建；同版本并发共享，变化不复用旧 pending。每书留近 2 版；读取持租约；启动/新建清 `.build-*`（跳过活跃）。`prepare` 返回版本根，文档/资源/封面固定读。iframe 取 `epub-doc` 清洗 XHTML，CSS/图片/字体改写为 `epub-asset`，坏转义回退；资源/iframe/正文图 URL 带 `contentKey`（旧记录回退 mtime）。媒体路由读 `v`：匹配当前 `contentKey`/mtime 读当前，过期选保留版，缺失回退当前；归档校验指纹/mtime/大小，同时间戳替换重建。沿用全局模式、一/两栏、翻页与切章；A4 宽按高度推导居中，双页 `2 × A4 页宽 + 40px`，窄屏重测；切章高亮与选区预填。分页见 [FTR-019](FTR-019-paged-reading.md)，重挂载重建。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createEpubVisual` | `src/host/modules/reading/visual/epub/index.ts:createEpubVisual` | 解压、清洗、改写 URL |
| `VisualReader` | `src/client/modules/reader/VisualReader.ts:VisualReader` | iframe 与分页容器 |

## 约束与失败行为

iframe `sandbox="allow-same-origin"` 禁脚本；script、事件属性、iframe/object/form、`javascript:`、远程 URL 清除。资源限解压根，拒 `..`/绝对路径；CSS `url()` 改写为资源路由、远程置空；`srcset` 逐候选去远程与 `javascript:`、留 `data:`/本地。加密、缺 container/OPF、穿越、坏章节报错；残缺版下次重建。多栏无 CFI/印刷页码；固定尺寸/浮动/分栏不理想；A4 仅框宽、双页均分；原书排版保持，背景见 FTR-011。

## 验收与测试

- （`epub_visual_prepare_spine`）、（`epub_visual_sanitizes_document`）、（`epub_visual_asset_urls_and_path_guard`）。
- （`epub_visual_document_urls_carry_version`）、（`epub_visual_asset_css_urls_carry_version`）、（`epub_visual_srcset_filters_remote_and_keeps_data`）、（`epub_visual_tolerates_malformed_percent_escape`）。
- （`epub_visual_concurrent_prepare_shares_rebuild`）、（`epub_visual_prepare_rebuilds_when_version_changes`）、（`epub_visual_reads_survive_rebuild_switch`）、（`epub_visual_rebuilds_when_replacement_keeps_timestamp`）、（`epub_visual_assets_use_content_key_and_cache_headers`）。
- （`epub_visual_prepare_heals_incomplete_version`）、（`epub_visual_read_document_pins_prepared_version`）、（`epub_visual_read_asset_pins_prepared_version`）、（`epub_visual_stale_version_url_reads_matching_version`）、（`epub_visual_retains_recent_versions_and_prunes_old`）、（`epub_visual_read_lease_protects_version_from_prune`）、（`epub_visual_cleans_residual_build_dirs_without_breaking_active_build`）、（`epub_full_content_key_detects_middle_changes`）、（`epub_visual_rebuilds_when_middle_bytes_change`）。
- （`visual_target_restores_epub_frame`）、（`reading_preferences_default_single_paged`）、（`reading_preferences_are_global_and_validate_values`）、（`visual_reader_urls_use_content_key`）。
