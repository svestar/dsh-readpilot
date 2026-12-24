# 工作区技能

- **ID：** FTR-060
- **名称：** 工作区技能
- **状态：** active
- **代码：** `src/host/modules/prompt/skills.ts`（`WORKSPACE_SKILLS`、`workspaceSkillBody`）；`src/host/modules/library/workspace-skills.ts`（`ensureWorkspaceSkills`）；`src/host/modules/library/state.ts`（`createWorkspaceSync`）；`src/host/modules/prompt/catalog.ts`（`PROMPT_RULES`）
- **测试：** `tests/workspace-skills.test.ts`；`tests/prompt.test.ts`

## 行为

书库状态同步时，在 `<library>/.dsh/skills/` 下维护 `dsh-readpilot-notes` 与 `dsh-readpilot-memory` 两个插件技能。DSH 从项目 `.dsh/skills` 发现 `SKILL.md`，把名称与描述放入 skill catalog，按需加载正文；插件不依赖宿主注册 skill 的私有接口。

技能文件包含稳定的 `name` / `description` frontmatter 和由 `dsh-readpilot:skill` 标记包裹的正文。文件缺失时创建；只有唯一完整且非嵌套的标记配对才识别为管理块，按当前 `settings.workspaceLanguage` 替换正文，并在 frontmatter 缺失、为空或缺少 `name` / `description` 时只补回这两个字段，保留 `license` 等未知字段；没有标记、标记畸形或不是唯一配对的同名文件视为用户所有，不覆盖。语言切换只改正文。技能与提示词同步按书库共用同一写队列串行执行，临时文件使用随机名并在失败时清理。

`AGENTS.md` 不再包含笔记与记忆细则：短批注/长笔记选择、草稿应用、状态回报、记忆开关与压缩写回全部由对应技能承载。技能是工作区级、按需加载，不替代每轮常驻的引用和写入边界；默认不剧透属于 FTR-059 的默认角色卡风格。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `WORKSPACE_SKILLS` | `src/host/modules/prompt/skills.ts:WORKSPACE_SKILLS` | 技能名称、描述与中英文正文 |
| `workspaceSkillBody` | `src/host/modules/prompt/skills.ts:workspaceSkillBody` | 按工作区语言选择正文 |
| `ensureWorkspaceSkills` | `src/host/modules/library/workspace-skills.ts:ensureWorkspaceSkills` | 创建、替换或保留 `.dsh/skills` 下的 SKILL.md |
| `createWorkspaceSync` | `src/host/modules/library/state.ts:createWorkspaceSync` | 状态加载时同步 AGENTS 与技能 |

## 约束与失败行为

没有绑定书本的会话仍能看到工作区技能目录，但技能正文要求先确定书籍；没有当前书时先让用户打开或指定书。书库目录不可写时同步失败，`ReaderState.promptSync` 返回错误，书库页面仍可用。已打开的会话不保证立即重载 catalog，新建会话可见。技能不写书籍数据，不改变 RPC、工具 schema 或权限。

## 验收与测试

- 正常路径：首次同步生成两个技能，带 frontmatter、管理标记和对应流程（`workspace_skills_created_with_frontmatter`）。
- 正常路径：删除技能后下一次状态加载会重建（`workspace_skills_repair_deleted_on_state`）。
- 边界：frontmatter 被删但标记仍在时补回 name/description（`workspace_skills_repair_missing_frontmatter`）。
- 边界：空 frontmatter 被识别并补齐，不产生第二份头部（`workspace_skills_repair_empty_frontmatter`）。
- 边界：修复时保留 `license` 等未知 frontmatter 字段（`workspace_skills_preserve_extra_frontmatter`）。
- 正常路径：切换书库语言后正文切换，frontmatter 不变（`workspace_skills_follow_language`）。
- 边界：用户所有或无标记的同名技能不被覆盖（`workspace_skills_preserve_user_owned_file`）。
- 边界：标记孤立、重复或嵌套的技能文件不被覆盖（`workspace_skills_preserve_malformed_marker_file`）。
- 正常路径：AGENTS 不再包含笔记/记忆细则，也不引用技能名（`reading_prompt_defers_notes_and_memory_to_skills`）。
- 失败恢复：原子写失败清理临时文件（`workspace_skills_atomic_write_cleans_temp_after_failed_rename`）。
- 并发：同书库并发同步串行执行，结果一致且无临时文件残留（`workspace_skills_concurrent_sync_is_serialized`）。
