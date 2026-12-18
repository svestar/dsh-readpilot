# 提示词预设

- **ID：** FTR-042
- **名称：** 提示词预设
- **状态：** active
- **代码：** `src/host/modules/prompts/store.ts`（`createPromptPresetStore`、`DEFAULT_PROMPT_PRESETS`、`DEFAULT_PROMPT_PRESETS_EN`）；`src/shared/prompt-render.ts`（`renderPrompt`）；`src/host/modules/prompts/handlers.ts`（`createPromptHandlers`）；`src/client/modules/reader/SelectionNote.ts`（`SelectionToolbar`）；`src/client/modules/companion/PromptPresetManager.ts`（`PromptPresetManager`）；`src/client/modules/reader/use-reader-composer.ts`（`useReaderComposer`）
- **测试：** `tests/prompt-presets.test.ts`

## 行为

选区浮动栏“提示词”菜单渲染提示词填入伴读 composer 打开对话。占位符：`{{selection}}` 选区、`{{book}}` 书名、`{{chapter}}` 章节、`{{notes}}` 最近最多 8 条批注；未知占位符保留。内置解释、术语、精译等十二个模板。

“提示词管理”弹窗左侧列表，右侧编辑名称/模板、插入变量、预览，可新建、删除、恢复默认，需确认。标题≤40 字、模板≤4000 字非空；新 id 由 Host 生成。存于 `$DSH_HOME/dsh-readpilot/presets.json`，只存覆盖 `{version:5,overrides,hidden}`，默认在代码。v1-v4 迁移：未编辑内置丢弃，编辑内置与自定义进 overrides；v1 补回新增内置，其余缺失写 hidden。Host 按工作区语言返回；未覆盖内置跟随语言，覆盖与自定义保留原文。保存与当前语言默认相同的内置删覆盖；其他写入 overrides。文件缺失读默认，首次保存/重置写盘。单次扫描替换模板占位符：`$&`、`$1` 与变量值中的 `{{...}}` 按字面量处理，未知保留。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createPromptPresetStore` | `src/host/modules/prompts/store.ts:createPromptPresetStore` | 预设 list/save/remove/reset 与校验 |
| `DEFAULT_PROMPT_PRESETS` / `DEFAULT_PROMPT_PRESETS_EN` | `src/host/modules/prompts/store.ts:DEFAULT_PROMPT_PRESETS`；`DEFAULT_PROMPT_PRESETS_EN` | 中文/英文内置模板 |
| `renderPrompt` | `src/shared/prompt-render.ts:renderPrompt` | 替换四个占位符，按字面量插入 |
| `createPromptHandlers` | `src/host/modules/prompts/handlers.ts:createPromptHandlers` | RPC `prompts` 的 list/save/delete/reset |
| `SelectionToolbar` | `src/client/modules/reader/SelectionNote.ts:SelectionToolbar` | 选区预设菜单与套用入口 |
| `PromptPresetManager` | `src/client/modules/companion/PromptPresetManager.ts:PromptPresetManager` | 预设增删改与恢复全部默认 |
| `useReaderComposer` | `src/client/modules/reader/use-reader-composer.ts:useReaderComposer` | 加载预设、装配变量、填入 composer |

## 约束与失败行为

预设全局生效。`{{notes}}` 只用已加载短批注，不读长笔记或记忆；按加载顺序取前 8 条。套用只预填草稿并聚焦 composer，不自动发送。Host 不可用时菜单可开但列表为空；保存/删除/重置失败在弹窗内报错且不关闭。恢复全部默认删除自定义提示词并重置内置项，需确认；已删内置项可找回。

## 验收与测试

- 正常路径：默认种子、编辑、新建/删除、恢复默认（`prompt_presets_seed_edit_reset_and_delete`）；按钮在底部，需确认，取消不重置（`prompt_preset_reset_lives_in_footer_and_requires_confirmation`）。
- 正常路径：v1 保留新默认、不复活已删（`prompt_presets_migrate_new_defaults_once`）；v2 未编辑内置丢弃、自定义保留（`prompt_presets_simplify_untouched_defaults_on_v2`）。
- 正常路径：v4 编辑内置写覆盖、缺失内置写隐藏（`prompt_presets_v4_migrates_edited_and_hidden`）。
- 正常路径：未覆盖内置按工作区语言显示，覆盖保留原文（`prompt_presets_localize_unedited_builtins`）；RPC 语言由 Host 决定（`prompts_rpc_uses_host_workspace_language`）。
- 边界：未修改内置删覆盖，切语言仍本地化；修改才写覆盖（`prompt_presets_save_unchanged_builtin_keeps_localization`）。
- 边界：英文工作区把内置改为中文默认写覆盖（`prompt_presets_other_language_default_is_an_edit`）。
- 边界：空/超长标题或模板、未知/非法 id 被拒（`prompt_presets_validate_input`）。
- 正常路径：四个占位符替换，选区/书名字面量中的 `$&`、`$1` 不展开（`render_prompt_replaces_placeholders_literally`）。
- 边界：变量值占位符不二次展开（`render_prompt_replaces_placeholders_in_one_pass`）。
