# EPUB 视觉

- **ID：** FTR-010
- **名称：** EPUB 视觉
- **状态：** active
- **代码：** `src/host/modules/reading/visual/epub/index.ts`（`createEpubVisual`）；`src/host/modules/reading/visual/epub/archive.ts`（`createEpubArchive`）；`src/host/modules/reading/assets.ts`（`createReadingAssets`）；`src/host/modules/reading/formats/epub/index.ts`（`parseEpub` `href`）；`src/host/api.ts`（`epubDocument`、`epubAsset`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/VisualReader.ts`（`VisualReader`）；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）
- **测试：** `tests/epub-visual.test.ts`；`tests/epub-visual-versions.test.ts`；`tests/epub-visual-lifecycle.test.ts`；`tests/epub-visual-version-safety.test.ts`；`tests/paging.test.ts`；`tests/pdf-visual.test.ts`

## 行为

同源SHA-256解压metaVersion:2，旧/残缺/非法重建；每书2版；快照前后stat+构建后哈希复检；持有根不删换，prune按root，元数据失配抛`epub-version-busy`；`epub-asset`带`contentKey`，旧封面/PDF no-store，单进程。

## 接口与代码映射

入口见代码字段

## 约束与失败行为

iframe禁脚本/事件/嵌入/表单/`javascript:`/远程；资源拒越界/绝对路径，CSS/srcset去远程；加密/缺OPF/坏章节报错；多栏无CFI，A4仅框宽

## 验收与测试

（`epub_visual_prepare_spine`）（`epub_visual_sanitizes_document`）（`epub_visual_asset_urls_and_path_guard`）（`epub_visual_document_urls_carry_version`）（`epub_visual_asset_css_urls_carry_version`）（`epub_visual_srcset_filters_remote_and_keeps_data`）（`epub_visual_tolerates_malformed_percent_escape`）（`epub_visual_concurrent_prepare_shares_rebuild`）（`epub_visual_prepare_rebuilds_when_version_changes`）（`epub_visual_reads_survive_rebuild_switch`）（`epub_visual_rebuilds_when_replacement_keeps_timestamp`）（`epub_visual_assets_use_content_key_and_cache_headers`）（`epub_visual_prepare_heals_incomplete_version`）（`epub_visual_read_document_pins_prepared_version`）（`epub_visual_read_asset_pins_prepared_version`）（`epub_visual_stale_version_url_reads_matching_version`）（`epub_visual_retains_recent_versions_and_prunes_old`）（`epub_visual_read_lease_protects_version_from_prune`）（`epub_visual_cleans_residual_build_dirs_without_breaking_active_build`）（`epub_full_content_key_detects_middle_changes`）（`epub_visual_rebuilds_when_middle_bytes_change`）（`epub_visual_prepare_keeps_extracted_content_and_meta_from_same_snapshot`）（`epub_visual_prepare_lease_protects_ready_version_before_read`）（`epub_visual_prune_rechecks_hold_before_delete`）（`epub_visual_three_version_concurrent_reads_hold_leases`）（`epub_visual_failed_prepare_limits_published_versions`）（`epub_visual_treats_corrupt_meta_paths_as_incomplete`）（`epub_fallback_version_disables_immutable_cache_headers`）（`media_routes_disable_immutable_for_stale_cover_and_pdf_version`）（`visual_target_restores_epub_frame`）（`reading_preferences_default_single_paged`）（`reading_preferences_are_global_and_validate_values`）（`visual_reader_urls_use_content_key`）（`epub_visual_legacy_meta_rebuild`）（`epub_visual_legacy_version_ignored`）（`epub_visual_prepare_lease_root`）（`epub_visual_same_timestamp_change`）（`epub_stat_race`）（`epub_mtime_version`）（`epub_held_root`）（`epub_prune_cap`）（`epub_conflict_retryable`）。
