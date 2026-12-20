# 笔记草稿

- **ID：** FTR-022
- **名称：** 笔记草稿
- **状态：** active
- **代码：** `src/host/modules/notes/drafts.ts`（`createNoteDraftStore`）；`src/host/modules/notes/note-file-handlers.ts`（`toolNoteFiles`）；`src/host/modules/notes/draft-handlers.ts`（`createDraftHandlers`、`noteDrafts`、`noteDraftCreate`）；`src/host/modules/notes/tools.ts`（`reader_notes`）；`src/client/modules/notes/use-long-notes.ts`（`useLongNotes`）；`src/client/modules/notes/apply-state.ts`（`nextActiveOnApply`）；`src/client/modules/notes/DraftNotice.ts`（`DraftNotice`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）；`src/host/api.ts`（`setAutoApplyNotes`）
- **测试：** `tests/note-drafts.test.ts`；`tests/prompt.test.ts`；`tests/note-apply-state.test.ts`；`tests/workspace-skills.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

伴读用 `reader_notes` 查看长笔记（`index`/`read`），或按明确要求生成草稿（`create`/`write`/`append`）。草稿存 `$DSH_HOME/dsh-readpilot/drafts/<bookId>/<draftId>.json`，含目标笔记、标题、正文与 `baseHash`；不写 `notes/` 文件。面板可见时 4 秒轮询；新草稿逐个预览，展示过即标记；长笔记页留草稿卡、diff（≤80 行）与“应用/拒绝”。应用按 `baseHash` 验冲突，经 `create`/`write` 落盘并写历史，成功删草稿，冲突保留。应用只刷新草稿与列表。

伴读设置提供全局开关“自动应用笔记”，默认关。开启后 `noteDraftCreate` 建草稿即应用；写入仍经 `baseHash` 检查并留历史，失败保留草稿并返回错误。开关存 `companion.json` 的 `autoApplyNotes`，全局生效，经设置队列读取最新值。

`reader_notes` 只在用户明确要求时写；`body`/`text` 是正文，技能禁止写“未保存”等状态行，不能声称已保存。流程见 FTR-060。伴读会话只读，通用文件工具不能写笔记；应用是唯一落盘路径，历史见 [FTR-025](FTR-025-note-history.md)。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteDraftStore` | `src/host/modules/notes/drafts.ts:createNoteDraftStore` | 草稿应用与路径安全 |
| `noteDrafts` | `src/host/modules/notes/draft-handlers.ts:noteDrafts` | UI list/apply/reject |
| `noteDraftCreate` | `src/host/modules/notes/draft-handlers.ts:noteDraftCreate` | 工具建草稿；自动应用即应用 |
| `toolNoteFiles` | `src/host/modules/notes/note-file-handlers.ts:toolNoteFiles` | 工具 index/read |
| `reader_notes` | `src/host/modules/notes/tools.ts:reader_notes` | Agent 入口；写只出草稿 |
| `useLongNotes` / `LongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes`；`src/client/modules/notes/LongNotesView.ts:LongNotes` | 草稿轮询、应用/拒绝与 diff |

## 约束与失败行为

标题 ≤80，正文 ≤200000 字符，每书最多 50 条草稿。`book` 必须是书库中的书；目标不存在返回 `note-not-found`。应用时 `baseHash` 不一致返回 `note-conflict` 且草稿保留；整书笔记重复创建返回 `note-exists`。拒绝或应用即删除。草稿卡不可改正文，需拒绝重写或应用后外部编辑。自动应用仅跳过确认，仍查冲突并保留失败草稿。

## 验收与测试

- 正常路径：追加草稿应用后含新内容、草稿消失，拒绝不写文件（`note_draft_append_apply_and_reject`）；整书笔记（id `book`）可追加并应用（`note_draft_append_book_note`）；新建主题草稿应用后生成文件（`note_draft_create_and_apply`）。
- 边界：基准笔记改动后应用冲突，草稿保留、正文不覆盖（`note_draft_conflict_keeps_draft`）；技能禁止写“未保存”等状态进正文（`workspace_skills_created_with_frontmatter`）；应用不开预览、仅已打开的同一篇跟随更新（`note_apply_keeps_preview_closed`、`note_apply_syncs_open_preview`）。
- 边界：同批未见草稿只标已展示一条，关闭后弹下一条（`draft_notice_marks_only_the_shown_draft_seen`）。
- 边界：草稿目标只认声明的 `id`，未声明的 `noteId` 不改目标（`note_draft_write_targets_only_the_declared_id`）。
- 并发：开关切换与草稿创建并发时按设置队列读取最新值（`note_draft_auto_apply_reads_settings_through_queue`）。
