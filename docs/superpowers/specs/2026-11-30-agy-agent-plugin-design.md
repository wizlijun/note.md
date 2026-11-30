# AGY 无头智能体插件设计（`notemd.agy-agent`）

日期：2026-11-30  
状态：已确认（Approved）  
基线：`note.md` `main` `6eb2d322`（宿主 `6.1130.1`），本机 Antigravity CLI `agy 1.5.20`（`/Users/bruce/.local/bin/agy`）  
对标：
- `plugins-src/claude-agent/`（CLI `stream-json` + 每 run 私有 `--settings` 权限渲染）
- `plugins-src/codex-agent/`（`stdin` 投递完整 Prompt + `StreamState` 机器结果提取 + `OWNED`/`SHARED` 模板共存 + `policy.json`）
- `plugins-src/deepseek-agent/`（9 个完整内置任务模板集，含 `ai-read-ebook`）
- `plugins-src/agent-run-core/`（共享任务锁、幂等表、进度快照、`RunRecord` / 1 MiB `terminal_result`、OKF 自动补签、`--runner` 脱离执行）

标注约定：**[待确认]** 需用户在实现前拍板；**[设计判断]** 为对齐现有三个 Agent 插件与 `agy` 实测行为得出的默认方案，用户可推翻。

---

## 1. 意图与定位

用户日常使用 Google Antigravity CLI（`agy`）作为无头（headless）Agent，但 `note.md` 目前仅提供 `Claude Agent`（`notemd.claude-agent`）、`Codex Agent`（`notemd.codex-agent`）与 `DeepSeek Agent`（`notemd.deepseek-agent`）三个执行后端。

本设计新增第四个官方无头 Agent 插件 **`AGY Agent`（`notemd.agy-agent`）**[待确认]，完整复用 `agent-run-core` 与 v2 原生插件协议，使用户在以下全部入口中可以无缝选择 `agy`：

1. **插件独立窗口**：浏览 `.notemd/agent-tasks/` 任务模板、实时查看流式回复与工具调用、查看/清理运行历史、配置并发上限（1–5，默认 3）与用量展示方式。
2. **主窗口伴生笔记（`.note.md`）Agent 工作区**：单篇笔记定向答疑（`run-note`）。
3. **宿主跨插件中转（`host.agent.*`）**：供 Smart Lookup（`search-plan` / `search-summary` / `vault-research`）、Ebook Import（`ai-read-ebook` / 主题设计）、Idea Spark、Trace Source、Memory、NEXT（`next-task-kickoff-v2` / `v3`）、STRATA、Agency 等插件统一调度。
4. **命令行脱离运行**：`notemd agy-agent <task> [-p ...] [--wait]`。

---

## 2. 目标、非目标、反目标

### 目标
- **契约零分叉**：100% 复用 `agent-run-core` 的锁、进度、`RunRecord`、1 MiB `.result`、OKF 署名与 `HarnessCapabilities` 结构，不改 v2 插件协议（`plugin-protocol`）。
- **单装即可用**：当用户仅安装 `AGY Agent`（未装 Claude/Codex/DeepSeek 插件）时，内置全部 9 个标准任务模板（含 `ai-read-ebook`），所有宿主与业务插件功能均可独立闭环运行。
- **多插件零冲突**：与已安装的 Claude / Codex / DeepSeek 插件共享 `.notemd/agent-tasks/` 与 `.notemd/agent-runs/`，不互相覆盖对方文件，不制造 Git auto-sync 噪音。
- **真实安全边界**：基于 `agy` 原生权限引擎（`Deny > Ask > Allow`）与 OS 终端沙箱（macOS `sandbox-exec` / Linux namespaces），逐模式落实普通任务、单笔记 Scoped、`input_only`、`strict_readonly` 与 `research` 五类隔离边界；无法证明隔离的场景严格 fail-closed。

### 非目标
- **不做多轮交互式会话续传 UI**：对齐现有三个无头 Agent 插件，每次运行为独立无状态任务（单次运行内部可包含多步工具调用与子代理），`conversation_id` 仅写入 `RunRecord.session_id` 供日志溯源，不提供 `--conversation` 历史聊天恢复界面。[设计判断]
- **不将插件私有参数暴露到宿主系统设置**：`manifest.v2.json` 不声明 `contributes.settings`，并发额度等运行参数统一在插件窗口内 `SettingsPage.svelte` 管理。

### 反目标（出现即失败）
- 通过命令行 `-p "<prompt>"` 直接拼接大段笔记或冻结上下文包（撞 OS `ARG_MAX` 上限，且在 `ps` 进程参数中泄露用户私有笔记内容）。
- 修改或污染用户全局 `~/.gemini/antigravity-cli/settings.json`。
- 在 `harness-status` 探测中发起真实模型请求消耗用户配额或触发交互式浏览器登录挂起。
- 为没有公开 API 目录单价的 Antigravity 专属代号模型编造美元费用估算。

---

## 3. 外部事实依据（`agy 1.5.20` 本机实查与官方文档交叉核验）

依据官方在线文档（`docs/cli/headless.md`、`docs/cli/reference.md`、`docs/permissions.md`、`docs/sandbox.md`、`docs/settings.md`、`docs/ide/extensions/acp.md`）及本机 `agy 1.5.20` 实测：

1. **长 Prompt 输入方式（关键实测结论）**
   - 本机实测 `agy -p=""` 立即报错 `Error: empty prompt. Usage: agy --print "your prompt here"`（`exit 1`）；裸写 `-p` 会把后续标志（如 `--model`）误吞为 prompt 字符串（`exit 2`）。
   - `agy --input-format stream-json --output-format stream-json`（不传 `-p`）支持从 `stdin` 读取单行 JSON 消息：
     ```json
     {"event":"user","message":{"content":"<完整任务提示词>"}}
     ```
     写入后立即关闭 `stdin`（EOF），`agy` 会完整跑完当前轮次（含内部工具循环），输出最终 `{"event":"result", ...}` 并以 `exit 0` 退出。既无 `ARG_MAX` 限制，也不在 `ps` 暴露正文。
2. **输出流协议（`--output-format stream-json`）**
   - `stdout` 严格输出单行 NDJSON，仅含三类顶层 `"event"`；诊断、认证提示、权限软拒绝告警全部走 `stderr`：
     - `{"event":"init","conversation_id":"...","init":{"cwd":"...","tools":[...],"permission_mode":"...","model":"..."}}`
     - `{"event":"step_update","step_update":{"conversation_id":"...","step_index":N,"state":"ACTIVE"|"DONE","step_type":"user_input"|"agent_response"|"tool"|"checkpoint","text_delta":"...","tool_name":"...","tool_info":{"name":"...","parameters":{...},"output":"...","error":{...}},"subagent_info":{...},"usage":{...}}}`
     - `{"event":"result","result":{"conversation_id":"...","status":"SUCCESS"|"ERROR"|"CANCELED"|"INTERRUPTED"|"INVALID"|"WAITING"|"RUNNING","response":"...","error":"...","duration_seconds":...,"num_turns":...,"usage":{"input_tokens":...,"output_tokens":...,"thinking_tokens":...,"cache_read_tokens":...,"total_tokens":...}}}`
   - 本机实测发现 `result` 还带有文档未列出的 `"finished_reason"` 等扩展字段，因此解析层严禁 `deny_unknown_fields`。
3. **会话级临时配置（`--settings`）与权限引擎**
   - 本机 `agy --help` 实证支持 `--settings <json-or-filepath>`（*"Settings for this session only, never saved"*），可传入每 run 私有的 JSON 配置文件路径。
   - 权限评估严格遵循 **`Deny > Ask > Allow`** 优先级，支持 `read_file(path|*)`、`write_file(path|*)`、`command(prefix|regex:...|*)`、`unsandboxed(...)`、`read_url(domain|*)`、`execute_url(domain|*)`、`mcp(server/tool|server/*|*)`。
   - 无头模式下无交互终端，落入 `Ask` 的工具调用会被 **soft-denied**（工具收到拒绝结果，进程不挂起）。
   - `agy` 命令匹配器对包含 `$(...)`、反引号、算术展开、花括号展开、文件描述符重定向或危险子命令标志的复合命令自动禁用前缀匹配并回退到 `Ask`（无头即拒绝），天然防止通过 `command(notemd search)` 前缀注入任意 shell 命令。
4. **工作目录与终端沙箱**
   - `agy` 无 `--cwd` 标志，直接将子进程启动时的 `cwd` 作为主工作区根目录；`--add-dir <dir>` 可挂载额外工作区目录。
   - `--sandbox` 启用原生 OS 沙箱（macOS `sandbox-exec` Seatbelt，Linux kernel namespaces）：默认无外网，文件系统仅挂载工作区、系统只读目录及 `read_file`（只读挂载）/ `write_file`（读写挂载）显式允许的路径。
5. **模型与认证状态**
   - 用户在 TUI `/model` 选择的默认模型以**展示名称**（如本机实查 `"model": "Gemini 4 Carbon (High)"`）存储在 `~/.gemini/antigravity-cli/settings.json`；`--model` 命令行标志同时接受 slug（如 `gemini-4-carbon-high`）与展示名，且在无头模式下遇到未知模型会严格报错退出（`exit 1`，不静默回退）。
   - `agy` 无独立的免费 `auth status` 子命令；无 TTY 未登录运行会立即报错 `authentication required`，macOS Keychain 锁定时报错 `failed to retrieve token: secret keyring is locked`。
   - 环境变量 `AGY_CLI_DISABLE_AUTO_UPDATE=true` 可禁用后台自更新，避免多并发无头进程竞争 `~/.gemini/antigravity-cli/updater/update.lock`。

---

## 4. 传输协议对比：CLI `stream-json` vs `agy acp`

`agy` 同时提供单向流式 CLI 与 `agy acp`（ACP v1 stdio 服务）。对比如下：

| 维度 | **方案 A：`agy --input-format stream-json --output-format stream-json`（选用）** | 方案 B：`agy acp --stdio` |
|---|---|---|
| **长 Prompt 投递** | `stdin` 写入单行 JSON 后关 EOF，不占 `argv`、不漏进 `ps` | JSON-RPC `session/prompt` 经 `stdin` 发送 |
| **会话级配置隔离** | 原生支持 `--settings <run.json>`、`--mode`、`--model`、`--disable-slash-commands` | `agy acp` 命令行**不支持** `--settings`、`--mode`、`--model`、`--disable-slash-commands` |
| **实时工具调用流** | `step_update` 原生携带 `tool_name`、`tool_info.parameters`、`subagent_info` | 需维护完整双向 ACP 消息与 diff 帧投影 |
| **权限执行模型** | 预编译确定性 `--settings`（`Deny > Ask > Allow`）+ `--sandbox`，无人值守零阻塞 | 需客户端在 `session/request_permission` 回调中逐条判定，后台无人值守时仍退化为静态规则 |
| **状态机复杂度** | 单向只读解析器（~200 行，同 `codex-agent`），无握手死锁面 | 双向 JSON-RPC 连接 + 会话状态机 + 专用 `stub_acp` 桩（~600+ 行） |

**结论**：`deepseek-agent` 当初选用 ACP 是因为 `dsh --profile headless` 无结构化流；而 `agy` 的 `stream-json` 已原生具备完整的 `stdin` 投递、实时工具流、Token 统计和 `--settings` 细粒度权限隔离，**选用方案 A** 更简洁、隔离控制力更强。[设计判断]

---

## 5. 插件架构与详细设计

### 5.1 标识、命名与工程目录 [待确认]

提供两组命名方案供确认（下文暂以候选 A 书写）：

| 字段 | **候选 A（推荐，简短贴合 CLI 名）** | **候选 B（完整产品名）** |
|---|---|---|
| 插件 ID | `notemd.agy-agent` | `notemd.antigravity-agent` |
| 源码目录 | `plugins-src/agy-agent/` | `plugins-src/antigravity-agent/` |
| 二进制名 | `bin/notemd-agy-agent` | `bin/notemd-antigravity-agent` |
| 英文名称 / 菜单 | `AGY Agent` / `AGY Agent…` | `Antigravity Agent` / `Antigravity Agent…` |
| 中文名称 / 菜单 | `AGY 智能体` / `AGY 智能体…` | `Antigravity 智能体` / `Antigravity 智能体…` |
| 日文名称 / 菜单 | `AGY エージェント` / `AGY エージェント…` | `Antigravity エージェント` / `Antigravity エージェント…` |
| 德文名称 / 菜单 | `AGY Agent` / `AGY Agent…` | `Antigravity Agent` / `Antigravity Agent…` |
| CLI 子命令 | `notemd agy-agent <task> [-p ...] [--wait]` | `notemd agy-agent <task> [-p ...] [--wait]` |
| 二进制覆盖环境变量 | `NOTEMD_AGY_BIN` | `NOTEMD_AGY_BIN` |
| `HarnessStatus.harness` | `"Antigravity CLI"` | `"Antigravity CLI"` |
| OKF 署名 Actor | `agy/<model-slug>`（回退 `agy/<plugin_ver>`） | `antigravity/<model-slug>` |

工程文件结构完全对齐 `plugins-src/codex-agent/` 与 `plugins-src/claude-agent/`：

```text
plugins-src/agy-agent/
├── manifest.v2.json
├── README.md
├── CHANGELOG.md
├── package.json / vite.config.ts / vitest.config.ts / tsconfig.json / index.html
├── backend/
│   ├── Cargo.toml              # 依赖 notemd-plugin-sdk + agent-run-core
│   ├── src/
│   │   ├── main.rs             # 无参 serve()；--runner <runDir> 脱离执行
│   │   ├── plugin.rs           # NotemdPlugin 实现：7 个命令 + 9 个 UI RPC 方法
│   │   ├── discover.rs         # agy 探测、PATH 组装、settings.json 默认模型本地解析
│   │   ├── policy.rs           # 读取共享 policy.json (read-only | workspace-write | danger-full-access)
│   │   ├── settings.rs         # 生成每 run 私有 agy --settings JSON（5 种隔离模式）
│   │   ├── argv.rs             # 组装 agy 命令行参数与 stdin user JSON 信封
│   │   ├── stream.rs           # stream-json 状态机投影 → agent_run_core::Event + Usage
│   │   ├── engine.rs           # setsid 进程组、锁/precheck、轮次上限与双模超时、killpg 取消、落盘
│   │   ├── runner.rs           # CLI detach 执行入口
│   │   └── task.rs             # 9 个内置模板（OWNED 刷新 AGY.md，SHARED 仅缺失时创建）
│   ├── templates/              # ai-read-ebook, answer-note-question, search-plan, search-answer,
│   │                           # search-summary, selfcheck, vault-research
│   └── tests/
│       └── capacity.rs         # 真实二进制 --runner 并发锁与 capacity 终态集成测试
└── src/                        # Svelte 5 独立窗口（复用统一组件结构与四语词条）
    ├── main.ts / App.svelte
    ├── components/             # HarnessBanner, TaskList, RunStream, RunLog, ArtifactLinks,
    │                           # UsageSummary, HistoryList, SettingsPage
    └── lib/                    # bridge.ts, events.ts, settings.ts, strings.ts, task-groups.ts, ...
```

### 5.2 `manifest.v2.json` 关键契约

- `engines.notemd`: `">=6.905.6"`（若本次随宿主分类映射更新，本地与线上兼容门槛在发布阶段单独核验）。
- `activation.events`：
  `["onCommand:open", "onCommand:run", "onCommand:run-note", "onCommand:run-task", "onCommand:run-status", "onCommand:run-cancel", "onCommand:harness-status", "onCli:agy-agent"]`（满足宿主 `agent_provider::is_provider` 的三命令约定，旧宿主亦可零改动动态发现）。
- `contributes.menus`：`location: "plugins"`, `submenu: "ai"`, `command: "open"`。
- `contributes.cli`：`subcommand: "agy-agent"`，必填参数 `task`，可选标志 `-p/--prompt` 与 `--wait`（内联等待上限 300s，对齐 `claude-agent` / `deepseek-agent`）。
- `capabilities`：`["ui", "toast", "vault.read", "editor.open", "notify", "settings"]`（不声明 `"agent"`，确保通过宿主 `agent_provider.rs` 最小权限契约测试）。
- `request_timeout_seconds`: `300`。

### 5.3 可执行探测、环境变量与健康状态（`discover.rs`）

1. **三级探测链**（复用 `agent_run_core::discover`）：
   - 显式传入或环境变量 `NOTEMD_AGY_BIN`
   - 登录交互 Shell `/bin/zsh -lic 'command -v agy; echo "__NOTEMD_PATH__$PATH"'`（`OnceLock` 缓存）
   - 常见安装位置：`~/.local/bin/agy`、`/opt/homebrew/bin/agy`、`/usr/local/bin/agy`
2. **子进程运行环境**：
   - `PATH`：使用登录 Shell 拼合后的 `runtime_path()`，确保 MCP Server、`notemd` CLI、Node/Python 等工具链在 GUI 启动下同样可达。
   - 固定注入 `AGY_CLI_DISABLE_AUTO_UPDATE=true`，防止无头任务触发自更新或锁冲突。
   - 保留/透传认证相关环境变量（若宿主环境存在）：`GEMINI_API_KEY`、`GOOGLE_GEMINI_BASE_URL`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_PROJECT`、`GOOGLE_CLOUD_QUOTA_PROJECT`、`GOOGLE_CLOUD_LOCATION`。绝不把任何密钥写进 Vault 或日志。
3. **`harness-status` 与环境告警补充**：
   - 执行 `probe_version(&agy, &[], &path, Duration::from_secs(2))` 读取 `agy --version`（如 `"1.5.20"`），**绝不发起联网 `agy models` 或计费模型请求**。
   - 调用 `agent_run_core::harness::recent_environment_warning(&runs_root, SELF_PLUGIN_ID)` 检查最近一次本插件运行是否因凭证/配额失败。
   - **共享库微调**：当前 `agent-run-core/src/harness.rs` 的 `ENVIRONMENT_FAILURES` 含 `"authenticate"` 但不含 `"authentication"`（无法命中 `agy` 未登录时的 `"authentication required"`），也不含 `"keyring"`（无法命中 macOS 锁屏/SSH 下的 `"secret keyring is locked"`）。在 `ENVIRONMENT_FAILURES` 中新增 `"authentication"` 与 `"keyring"` 两个子串并补充单测。

### 5.4 模型解析、路由与 OKF 署名

1. **本地零开销读取用户默认模型**：
   - 读取 `~/.gemini/antigravity-cli/settings.json`（支持环境变量 `NOTEMD_AGY_SETTINGS` 覆盖路径，保证单测与宿主真实配置彻底隔离）中的 `"model"` 字段。
   - **展示名 → 标准 Slug 映射**：`agy` 在 `settings.json` 中存展示名（如 `"Gemini 4 Carbon (High)"`、`"Orchestrator (Carbon)"`）。`discover.rs` 内置已知官方展示名映射表（覆盖 `Orchestrator (Carbon)` → `gemini-pro-orchestrator`、`Orchestrator (Neon)` → `gemini-pro-orchestrator-neon`、`Orchestrator (Argon)` → `gemini-pro-orchestrator-argon` 等非对称命名）及通用规则（如 `"Gemini 4 Carbon (High)"` → `"gemini-4-carbon-high"`、`"Claude Sonnet 5.5 (Medium)"` → `"claude-sonnet-5-5-medium"`）。
   - 对于用户自定义模型（`customModelsConfig`，如 `gemini-api://.../models/gemini-2.5-pro`），向 `--model` 透传原值，OKF 署名提取安全 ASCII slug（仅保留 `[a-z0-9._-]`，绝不含空格、冒号或括号，防止破坏 `okf.rs` 的无引号 YAML flow mapping `generated: { by: ..., at: ... }`）。
2. **`model_profile` 路由（`HarnessCapabilities.model_routing`）**：
   - `invocation_override: true`。
   - `fast` profile：默认映射为 **`"gemini-3.8-flash-medium"`**[用户定]，用于 `search-plan` 等低延迟结构化阶段。
   - `default` profile：若 `settings.json` 配置了 `"model"`，解析并报告具体 slug（`available: true`）；若用户未显式保存 `"model"`（使用服务端默认模型），运行时不传 `--model` 让 `agy` 采用账号默认模型，`default_profile` 仍标记 `available: harness_available`（`model: None`，与 `claude-agent` 对齐），OKF 署名优先取流中 `init.model`，若无则回退为 `agy/<plugin_version>`。

### 5.5 五种安全隔离模式与每 Run 私有 `--settings` 矩阵（`settings.rs` + `argv.rs`）

所有运行统一通过 `stdin` 发送单行 `{"event":"user","message":{"content": prompt}}\n` 后关闭 `stdin`；每 run 动态生成的配置写入 `<vault>/.notemd/agent-runs/<task_id>/settings/<run_id>.json`（`input_only` / `strict_readonly` / `research` 写入各自的临时隔离目录），通过 `--settings <file>` 传入，并发运行互不干扰。

| 运行模式 | 适用任务 | 进程 `cwd` | CLI 标志 | 生成的 `--settings` 核心策略 |
|---|---|---|---|---|
| **1a. 普通任务 (`workspace-write`)** | `selfcheck`、全库 `answer-note-question`、全库 `ai-read-ebook` 及默认自定义任务 | `<vault>` | `--input-format stream-json --output-format stream-json --mode accept-edits --sandbox` | `enableTerminalSandbox: true`, `toolPermission: "proceed-in-sandbox"`, `allowNonWorkspaceAccess: false`, `artifactReviewPolicy: "always-proceed"`, `notifications: false`；若有本地镜像源目录则追加规范化路径 `allow: ["read_file(<src_dir>)"]` + `deny: ["write_file(<src_dir>)", "write_file(.git/)", "write_file(.env)"]` |
| **1b. 普通只读任务 (`read-only`)** | `policy.json` 声明 `read-only` 的常规任务 | `<vault>` | `--input-format stream-json --output-format stream-json --sandbox` | `agentMode: ""`, `toolPermission: "request-review"`（未显式放行的命令全部 soft-deny，防止通过沙箱内 shell 写工作区），`allowNonWorkspaceAccess: false`, `deny: ["write_file(*)"]` |
| **1c. 完全放行 (`danger-full-access`)** | `policy.json` 显式声明 `danger-full-access` 的任务 | `<vault>` | `--input-format stream-json --output-format stream-json --dangerously-skip-permissions` | `artifactReviewPolicy: "always-proceed"`, `notifications: false` |
| **2. 单笔记 Scoped 任务** | `run-note` 或带 `note_path` 的 `run-task`（如单篇答疑、单本电子书 AI 先读、电子书主题设计 inventory 只读） | 新建每 run 空 `TempDir`（使整个 `<vault>` 处于 non-workspace 受控态） | `workspace-write`：`--input-format stream-json --output-format stream-json --mode accept-edits --sandbox`；`read-only`：去掉 `--mode accept-edits` | **P0 实证关键约束**：`allowNonWorkspaceAccess: false`（设为 `true` 会开放全盘只读；保持 `false` 时仅 `permissions.allow` 中规范化后的路径被放行，同目录兄弟文件立即 `TOOL_ERROR` 拒绝），`toolPermission: "request-review"`, `artifactReviewPolicy: "always-proceed"`；`allow` **仅精确列出规范化路径**：目标笔记读写（若 `policy.json` 为 `read-only` 则禁全部 `write_file(*)`，将可读范围严格锁在 inventory 目录）、源文档目录只读 `read_file(<source_dir>)`、`<vault>/AGENTS.md` 只读；`deny: ["write_file(<source_dir>)", "command(*)"]` |
| **3. `input_only` 冻结包** | `search-plan`, `search-answer`, `search-summary`, `agency-observe-v1`, `governed-document-review`, `strata-extract-v1` | 新建空 `TempDir`（Vault 外，结束后销毁） | `--input-format stream-json --output-format stream-json --disable-slash-commands --sandbox` | `agentMode: ""`, `toolPermission: "strict"`, `allowNonWorkspaceAccess: false`, `disableSlashCommands: true`, `artifactReviewPolicy: "always-proceed"`, `permissions.deny: ["read_file(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "read_url(*)", "execute_url(*)", "mcp(*)"]`；使用编译内置指令，忽略磁盘被篡改模板 |
| **4. `strict_readonly` / `readonly_context`** | `next-task-kickoff-v2` 及 `strict_readonly: true` 任务 | 新建空 `TempDir`（Vault 外，结束后销毁） | 同 `input_only` + `--print-timeout <N>s` | 同 `input_only` 全工具 `deny`；执行前强制校验 `validate_next_kickoff_task`（禁 `precheck`、禁文件 `deliverable`、`timeout_seconds` 1..=600 绝对总超时、`max_turns` 1..=40） |
| **5. 受限自主检索 (`research`)** | `next-task-kickoff-v3`、`vault-research` | `kickoff-v3`：空 `TempDir`；`vault-research`：`<vault>` | `--input-format stream-json --output-format stream-json --disable-slash-commands --sandbox` | `agentMode: ""`, `toolPermission: "request-review"`, `allowNonWorkspaceAccess: false`；`allow`: 规范化后的 `["read_file(<vault>)", "command(notemd search)"]`（`vault-research` 另加 `"command(notemd memory context)"`；`kickoff-v3` 另加 `"read_url(*)"`）；`deny`: `["write_file(*)", "execute_url(*)", "mcp(*)"]` |

**关于无头单轮同步执行与空沙箱路径锚点（实机联调确认）**：
- `agy --input-format stream-json` 在首条消息后关闭 `stdin`（EOF），若模型调用异步的 `invoke_subagent` / `schedule` / `run_workflow` 并结束当前轮次等待回调，进程会因 `stdin` EOF 提前退出。`engine.rs` 对所有开启工具的运行追加强约束：严禁调用异步子代理/定时工具，必须在当前主轮次同步完成读写；当 `cwd` 为隔离空 `TempDir`（`Scoped` 与 `kickoff-v3`）时，显式注入规范化后的 Vault 真实绝对根路径与目标/产物绝对路径。

**关于 `max_turns` 的引擎级强制执行**：
`agy` CLI 无 `--max-turns` 参数。当 `TaskDef.max_turns` 非空时，`engine.rs` 在实时消费 `step_update` 流时统计已执行的工具步骤数（按唯一 `step_index` 且 `step_type == "tool"` 计数）；一旦超过 `max_turns`，引擎立即对子进程组发送 `killpg(SIGTERM)` 并落盘明确的超限 `Error` 记录，确保预算硬约束不降级。

### 5.6 任务模板共存机制（`task.rs`）

沿用 `codex-agent` 已验证的 **`OWNED` + `SHARED` 双表机制**，内置全部 **9 个标准模板**（`ai-read-ebook`、`answer-note-question`、`governed-document-review`、`search-answer`、`search-plan`、`search-summary`、`selfcheck`、`strata-extract-v1`、`vault-research`）：

- **`OWNED`（每次插件更新幂等刷新）**：每个任务目录下的 `AGY.md`（写入 `agy/<model-slug>` 署名约定与协议红线，如绝不手写 `✦`、只许 `open → answered`、绝不写 `human:`）。当 `cwd` 不在任务目录而在 `<vault>` 时，普通任务自动将 `AGY.md` 拼入运行 Prompt。
- **`SHARED`（仅在文件不存在时创建，永不覆盖其他插件已写入副本）**：`task.json`、`AGENTS.md`、`policy.json`、`precheck.sh`。
- **受控任务防篡改**：`governed-document-review`、`strata-extract-v1`、`agency-observe-v1` 的任务定义与指令始终从二进制编译常量读取，忽略磁盘修改。

### 5.7 流式事件映射与 Token/Cost 口径（`stream.rs`）

`StreamState` 逐行解析 `agy` 的 `stream-json`：

1. **`init`**：记录 `conversation_id` 与可选 `init.model`，输出 `Event::System { subtype: "init" }`。
2. **`step_update`**：
   - `step_type == "agent_response"`：
     - 提取 `text_delta`（非空时发射 `Event::Text { text }`）。
     - 跟踪 `last_response_step: Option<u64>`：当进入新的 `agent_response` `step_index`（例如工具调用前有一段说明，工具调用后有最终答复）时，普通模式在两段文本间补 `\n\n`（防止前端 `events.ts` 将两段独立消息粘连）；`for_machine_result` 模式（用于 `next-task-kickoff-v3`）则在进入新 `agent_response` `step_index` 时清空 `machine_text` 累加器，确保 `terminal_result` 只包含最后一段干净的协议 JSON。
     - 防重保护：针对短回复在 `DONE` 一次性给出全文、长回复在 `ACTIVE` 逐片给出 `text_delta` 的特征，在 P0 Spike 中核验 `DONE` 事件的 `text_delta` 是仅含尾片还是重复全文，并在状态机中用单测锁死精确拼接语义。
   - `step_type == "tool"`：
     - 用 `seen_tool_steps: HashSet<u64>` 按 `step_index` 去重，每个工具调用仅在首次出现时发射一次 `Event::ToolUse { name, brief }`。
     - `brief` 依次从 `tool_info.parameters` 的 `"CommandLine"`、`"Path"`、`"TargetFile"`、`"AbsolutePath"`、`"DirectoryPath"`、`"Query"`、`"Url"`、`"SearchPath"` 提取首行并截断至 120 字符。
   - 含 `subagent_info`：按 `step_index` 去重，发射 `Event::ToolUse { name: "Subagent", brief }`。
3. **`result`**：
   - `status == "SUCCESS"` → `is_error: false`；其余状态 → `is_error: true`，错误文本优先取 `result.error`（非空），否则取 `result.response` 或 `format!("AGY ended with status {status}")`。
   - `Usage` 归一化（经 P0 实测确认）：
     - `agy` 上报的 `input_tokens` 已为扣除 `cache_read_tokens` 后的非缓存输入桶（例如 Turn 2 `input_tokens: 2651, cache_read_tokens: 8011, output_tokens: 39, total_tokens: 2690`），不得二次扣减 `cache_read_tokens`。
     - `thinking_tokens` → `Usage.reasoning_tokens`（已包含在 `output_tokens` 内，不重复计费）。
     - `agy` 的 `total_tokens` 仅统计 `input_tokens + output_tokens` 而不含 `cache_read_tokens`；因此 `Usage.reported_total_tokens` 留 `0`，由 `Usage::total_tokens()` 按互斥桶汇总（`input + cache_read + cache_write + output`），确保总计与分项自洽（同 `claude-agent`）。
     - `cost`：若上游报文未来携带美元费用字段则标记 `CostKind::ProviderReported`；对于无公开 API 单价表的 Antigravity 模型保持 `cost: None`，仅如实展示精确 Token 用量，不猜测单价。[设计判断]

---

## 6. 全仓周边对齐清单

宿主核心运行时（`agent_provider.rs`、`ui_rpc.rs`、主窗口 `AgentWorkspace`）已完全动态化，无需修改协议即可识别新插件；周边 UI 分类、构建脚本与消费方白名单需同步更新以下位置：

### 6.1 宿主分类、菜单与首页图标
1. `src/lib/plugins/categories.ts`：
   - `OFFICIAL_PLUGIN_CATEGORIES` 加入 `'notemd.agy-agent': 'ai'`
   - `PLUGIN_AI_ROLES` 加入 `'notemd.agy-agent': 'execute'`
2. `src-tauri/src/plugin_host.rs`：
   - `plugin_menu_group_for_plugin` 官方 ID 映射加入 `"notemd.agy-agent" => Some("ai")`（及镜像契约测试）
3. `src/lib/home-apps/catalog.ts`：
   - `ICONS` 加入 `'notemd.agy-agent': { glyph: 'agent', tone: 'blue' }`（在现有 `'blue' | 'teal' | 'ochre'` 三色低饱和色板中复用）
4. `src-tauri/src/plugin_runtime/agent_provider.rs`：
   - 契约单测将 `../plugins-src/agy-agent/manifest.v2.json` 纳入 `is_provider` 与权限边界断言。

### 6.2 构建、安装、市场索引与测试脚本
1. `.gitignore`：加入 `plugins-src/agy-agent/backend/target/`
2. `scripts/dev-install-plugin.sh`：加入 `agy-agent` 本地编译与安装分支
3. `scripts/release-plugins.sh`：加入 `agy-agent` 双架构（`aarch64-apple-darwin` / `x86_64-apple-darwin`）打包签名分支
4. `scripts/check-agent-ui-browser.mjs`：加入 `'agy-agent'` 真实 Chromium 640×420 窗口交互回归
5. `scripts/gen-plugin-index.mjs` 与 `plugins-registry/src/page.ts`：同步官方 AI 分类与市场展示元数据

### 6.3 业务消费方插件白名单对齐 [待确认]
以下 4 个消费方插件维护了显式 Provider 白名单或名称映射，建议同步纳入 `notemd.agy-agent`：
1. `plugins-src/ebook-import/backend/src/plugin.rs` 与 `src/lib/topic-agent.ts`：`TOPIC_DESIGN_PROVIDERS` 加入 `notemd.agy-agent`。
2. `plugins-src/agency/backend/src/{bridge.rs, cli.rs, task.rs}` 与 `src/lib/domain.ts`：`PROVIDERS` 允许列表加入 `notemd.agy-agent`。
3. `plugins-src/strata/backend/src/task.rs`：提取任务允许 Provider 列表加入 `notemd.agy-agent`。
4. `plugins-src/next/src/lib/kickoff/client.ts`：外发确认说明补充 `notemd.agy-agent` 的服务商标识（明确提示快照/检索内容将发送至 Google Antigravity 所选模型服务）。

---

## 7. 失败面与容错设计

| 故障情形 | 判定依据 | 处理策略 |
|---|---|---|
| 未安装 `agy` | 三级探测均返回 `None` | `HarnessStatus { ok: false, hint: Some("agy executable not found — install Antigravity CLI, or point NOTEMD_AGY_BIN at it") }`，禁用运行按钮并给出明确指引 |
| 未登录 OAuth / API Key 缺失 | 运行返回 `authentication required` 或 `GEMINI_API_KEY` 报错 | 记录 `Status::Error`；下次 `harness-status` 通过 `recent_environment_warning` 在窗口顶部横幅高亮提示终端执行 `agy` 或 `agy acp --login` 登录 |
| macOS Keychain 被锁定 | 运行返回 `secret keyring is locked` | 同上，归入环境级警告，明确提示解锁系统钥匙串 |
| 未知或已下线 `--model` | `agy` 无头严格校验并以 `exit 1` + `invalid model selection` 退出 | 不静默换模型，原样将可用模型提示落入 `RunRecord.result` 并标记 `Status::Error` |
| 工具触发 `Ask` 权限 | 无头模式自动 soft-deny 并在 `stderr` 打印通知 | 模型在受限边界内继续完成回复；`stderr` 尾部 2 KiB 保留于 `RunRecord.stderr_tail` 供排障，不将正常后台 `stderr` 噪音误判为运行失败 |
| `max_turns` 超限 | `engine.rs` 观测唯一工具步数 `> max_turns` | `killpg(SIGTERM)` → 3s 升级 `SIGKILL`，落盘 `Status::Error` 并写明超过 `max_turns` 上限 |
| 静默超时 / 绝对超时 | 普通任务超过 `timeout_seconds` 无新行；`strict_readonly`/`research` 到达绝对截止时刻 | `killpg(SIGTERM)` → `SIGKILL`，落盘 `Status::Timeout` |
| 同任务 / 同目标并发冲突 | `flock` 非阻塞加锁返回 `WouldBlock` | 写入 `failure_kind: "capacity"` 记录，`run-status` 返回 `status: "capacity"`，窗口弹 `busy` 提示 |
| 协议读循环防死锁 | `$activate` / `on_ui_request` 同步调用 | Vault 解析与运行循环一律 `tokio::spawn` 异步执行，初始同步直读 `shared.json` 种子，绝不在读循环内 `await host.request` |

---

## 8. 分期实施与验证计划

### P0：本机 `agy 1.5.20` 最小真机探针核验（实现前必做，隔离在临时目录）
在空 `TempDir` 中用极小 prompt 实测确认 4 个运行时细节并归档证据：
1. **流式分片时序**：确认 `agent_response` 在多 chunk 流式输出时，`DONE` 帧的 `text_delta` 是仅含尾片还是重复全文，锁死拼接无重无漏。
2. **Usage 桶关系**：确认 `result.usage` 中 `input_tokens` 与 `cache_read_tokens` 是互斥桶还是包含关系，锁死 `Usage` 归一化公式。
3. **`input_only` 与 Scoped 读隔离**：在 `TempDir` 内验证 `permissions.deny: ["read_file(*)"]` 是否 100% 阻断任意路径读取，以及 Scoped 模式（`cwd=TempDir` + `allowNonWorkspaceAccess: true` + `allow: ["read_file(<single_file>)"]`）是否真正拒绝读取同 Vault 下未授权的兄弟文件；若某项无法严格保证，则对应能力位 fail-closed。
4. **`research` 模式下 `notemd search` 执行**：确认 `command(notemd search)` 前缀放行与 `--sandbox` 组合时，`notemd search` 读取本地索引是否正常。

### P1：`agent-run-core` 微调与 `plugins-src/agy-agent` 本体实现
1. `agent-run-core/src/harness.rs` 补充 `"authentication"` 与 `"keyring"` 环境错误匹配及单测。
2. 实现 `plugins-src/agy-agent` 前后端与 9 个内置任务模板。
3. 编写全套离线测试（不依赖本机登录态或外网）：
   - `discover.rs`：探测优先级、`settings.json` 展示名 → slug 解析、自定义模型安全 actor 归一化。
   - `settings.rs` & `argv.rs`：5 种隔离模式生成的 `--settings` JSON 与命令行参数断言、并发运行独立 settings 文件路径断言。
   - `stream.rs`：`init` / `step_update`（流式分片、多段消息分隔、`for_machine_result` 仅留末段 JSON、工具步去重）/ `result`（成功、各类失败状态、Usage 归一化）单测。
   - `engine.rs`：假 `agy` shell 桩脚本端到端验证 `stdin` JSON 接收、成功落盘与 OKF 署名、`strict_readonly`/`kickoff-v2`/`kickoff-v3` 预检拦截、`max_turns` 强制中止、取消、超时、子进程残留 `stderr` fd 不卡死收尾、锁冲突 `capacity`。
   - `plugin.rs`：`notemd_plugin_sdk::serve_io` 内存管道测试，证明 `$activate` 与 `run.start` 绝不阻塞协议循环。
   - `tests/capacity.rs`：真实 `notemd-agy-agent --runner` 子进程并发锁集成测试。
   - 前端 `pnpm --filter agy-agent test`（Vitest）：事件归并、组件渲染、布局与设置页保存回滚测试。

### P2：全仓对齐、构建安装与实机端到端验收
1. 完成 §6 的宿主分类、图标、构建脚本及经用户确认的业务插件白名单接入，更新双语 `CHANGELOG.md` / `CHANGELOG.zh-CN.md` 未发布区。
2. 运行宿主契约门禁：`cargo test`（`agent_provider`、`adapter`、`plugin_host`）、`pnpm test`（含 `categories`、`catalog`、`copies.test.ts`）、`node scripts/check-agent-ui-browser.mjs`（640×420 真实 Chromium 验收）。
3. 使用隔离测试 Vault 执行 `./scripts/dev-install-plugin.sh agy-agent` 并实机验证 `harness-status`、`selfcheck`、`search-plan`（`fast` 模型 + `input_only`）与单篇 `answer-note-question` 闭环。

---

## 9. 已确认决策记录（2026-11-30）

1. **插件命名与 ID**：**[用户定]** 采用 **`AGY Agent`（`notemd.agy-agent`）**，CLI 子命令 `agy-agent`，OKF 署名 `agy/<model-slug>`。
2. **`fast` 模型映射**：**[用户定]** 默认映射到 **`gemini-3.8-flash-medium`**。
3. **业务消费方白名单范围**：**[用户定]** 本期同步接入 `ebook-import`（主题设计）、`agency`、`strata`、`next` 四个业务插件。
4. **交付边界**：**[用户定]** 按 P0 → P1 → P2 在当前工作区 `main` 完成探针验证、插件实现、门禁测试与本地验收。
