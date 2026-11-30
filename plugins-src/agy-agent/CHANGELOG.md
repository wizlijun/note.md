# AGY Agent 更新日志

## 未发布

## 1.0.0 — 2026-11-30

- 初始发布 `AGY Agent`（`notemd.agy-agent`）：连接本机 Google Antigravity CLI（`agy`）与 note.md 共享智能体工作区，支持插件独立窗口、伴生笔记答疑、宿主跨插件调度与 `notemd agy-agent` CLI 脱离运行。
- 采用 `agy --input-format stream-json --output-format stream-json` 无头流式协议，经 `stdin` 单行 JSON 投递完整提示词，支持实时流式文本、工具步骤去重、Token 用量统计与 OKF 署名（`agy/<model-slug>`）。
- 按运行生成隔离 `--settings` 会话配置并结合 `--sandbox` 原生沙箱，完整支持 `workspace-write`、`read-only`、`danger-full-access`、单笔记 Scoped、`input_only`、NEXT 冻结 v2 `strict_readonly` 与 v3 `research` 权限边界，以及 `max_turns` 预算与 `capacity` 并发锁终态记录。
- 内置 9 个标准任务模板，采用 `OWNED`（`AGY.md`）+ `SHARED` 双表机制与 Claude / Codex / DeepSeek 智能体插件无冲突共存。
