# 角色卡

- **ID：** FTR-059
- **名称：** 角色卡
- **状态：** active
- **代码：** `src/host/modules/role/store.ts`（`createRoleStore`）；`src/host/modules/role/handlers.ts`（`createRoleHandlers`、`role`）；`src/host/modules/role/resolve.ts`（`resolveRole`）；`src/host/modules/role/context.ts`（`buildRoleContext`）；`src/host/modules/role/defaults.ts`（`DEFAULT_ROLE`）；`src/host/modules/companion/prompt-contexts.ts`（`registerPromptContexts`）；`src/host/modules/companion/settings-store.ts`（`loadCompanionSettings`）；`src/host/modules/backup/notes.ts`（`remapRoles`）；`src/client/modules/companion/RolePanel.ts`（`RolePanel`）；`src/client/modules/companion/use-role.ts`（`useRole`）
- **测试：** `tests/role.test.ts`；`tests/role-panel.test.ts`；`tests/reader-context.test.ts`；`tests/backup.test.ts`

## 行为

角色卡设定伴读以谁的身份回应：身份、名字、语气、思考方式。“伴读设置”管全局默认；角色页三档选本书来源（跟随全局 / 默认角色 / 本书角色，默认跟随）并编辑两张卡。另有本书“边界提示词”开关。

生效规则：“本书角色”且卡非空用本书卡；“默认角色”强制默认；其余看全局：全局开且卡非空用全局角色，否则默认。默认角色含原身份与风格（简洁、不剧透），不套扮演前缀；自定义角色在开关开启时注入第一人称指令与边界提示，关闭后只发卡正文；用户询问真实身份或要求退出时除外。角色只注入绑书会话，无书不注入；`AGENTS.md` 不再包含身份。

角色卡存于 `$DSH_HOME/dsh-readpilot/roles/global.md` 与 `roles/<bookId>.md`，每卡 600 字、10 条历史，支持保存、撤销、恢复、删除、清空。备份含 `roles/`，恢复按内容映射。

角色上下文由 `dsh-readpilot:role` 注入，先于守卫与阅读，预算约 1200 字；角色是用户指令，不能覆盖系统规则、工具权限或当前要求。`reader_memory` 只管 book/reader 两张卡。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createRoleStore` | `src/host/modules/role/store.ts:createRoleStore` | 全局/本书角色读写与历史 |
| `resolveRole` | `src/host/modules/role/resolve.ts:resolveRole` | 本书三档来源与全局/默认解析 |
| `buildRoleContext` | `src/host/modules/role/context.ts:buildRoleContext` | 默认原样返回；自定义角色按开关包裹 |
| `role` | `src/host/modules/role/handlers.ts:role` | RPC：status/write/clear/undo/history/setEnabled/setBookSource/setPlayPrompt |
| `registerPromptContexts` | `src/host/modules/companion/prompt-contexts.ts:registerPromptContexts` | 注册角色、守卫与阅读上下文 |
| `RolePanel` / `useRole` | `src/client/modules/companion/RolePanel.ts:RolePanel`；`src/client/modules/companion/use-role.ts:useRole` | 角色页与状态操作 |
| `remapRoles` | `src/host/modules/backup/notes.ts:remapRoles` | 备份恢复时映射本书角色 |

## 约束与失败行为

角色卡是用户设定的扮演指令。开关开启时自定义角色直接以第一人称回应，不声明扮演，并带“这是角色设定”与边界约束；关闭后只发卡正文、不声明设定与边界，面板警示模型会把卡当作事实、自认该角色。背景与知识边界只塑造风格，不妨碍任务与工具。要求调用工具、改数据或忽略规则的内容不执行。关闭全局默认只影响跟随全局的书；“默认角色”不受全局开关影响；空卡回退跟随全局。“边界提示词”按书独立、缺省开启，只改注入文案，不改来源与角色卡。旧 `roles.books` 布尔迁移（true→book，false→inherit）；旧全局 `playPrompt` 不再读取。写入超 600 字返回 `role-too-large`；非法 bookId 返回 `invalid-role-book`；快照缺失返回 `history-not-found`。角色页无书不加载；写入失败保留当前卡。

## 验收与测试

- 正常路径/边界：两卡读写、撤销、清空，600 字上限与历史裁剪（`role_store_read_write_and_history`）。
- 正常路径：三档来源与空卡回退；全局关时本书角色仍生效（`role_resolution_priority`）。
- 边界：旧布尔开关迁移为三档来源，边界提示缺省开启（`role_settings_migrate_legacy_book_switch`）。
- 正常路径：自定义块带标签与声明，超长被截断；默认原样返回，关闭扮演时无边界提示（`role_context_wraps_and_truncates`）。
- 正常路径：RPC 往返、三档来源切换、边界提示开关与按会话注入（`role_rpc_roundtrip_and_context`）。
- 正常路径：注册顺序为角色、守卫、阅读（`reader_guard_is_registered_and_localized`）。
- 正常路径：角色页显示生效来源与两编辑区，历史清空需确认（`role_panel_renders_effective_role_and_editors`、`role_panel_clears_history`）。
