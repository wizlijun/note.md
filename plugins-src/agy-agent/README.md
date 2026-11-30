# AGY Agent for note.md

`notemd.agy-agent` connects the local Antigravity CLI (`agy`) to note.md's
shared agent workspace. It can run vault task templates from the plugin window,
answer sidecar `.note.md` questions, serve the host's standard agent-provider
commands (Smart Lookup, Ebook Import, Idea Spark, Trace Source, Memory, NEXT,
STRATA, Agency), or detach long jobs from the `notemd agy-agent` CLI.

设计文档：`docs/superpowers/specs/2026-11-30-agy-agent-plugin-design.md`

## Requirements

- note.md 6.905.6 or later
- Current native packages support macOS Apple Silicon and Intel; no Windows
  package is published yet
- Antigravity CLI (`agy`) installed and signed in (`agy --version`; sign in via
  `agy` or `agy acp --login`, or supply environment credentials such as
  `GEMINI_API_KEY` / `AGY_ADC_AUTH`)
- A vault configured in note.md

The plugin looks for the `agy` executable in three tiers: `NOTEMD_AGY_BIN` →
your login shell's `command -v agy` → common install locations
(`~/.local/bin/agy`, `/opt/homebrew/bin/agy`, `/usr/local/bin/agy`). Set
`NOTEMD_AGY_BIN` to the absolute executable path when a GUI-launched session
cannot discover `agy` automatically.

## Run model

Each run launches `agy` in headless `stream-json` mode with a per-run temporary
settings file and delivers the complete prompt as a single JSON line on `stdin`
followed by EOF (never on `argv`):

```sh
AGY_CLI_DISABLE_AUTO_UPDATE=true agy \
  --input-format stream-json \
  --output-format stream-json \
  --settings <per-run-settings.json> \
  --sandbox ...
```

Stdin envelope:

```json
{"event":"user","message":{"content":"<assembled prompt>"}}
```

If a task does not explicitly pin a model, the plugin reads the user's local
`~/.gemini/antigravity-cli/settings.json` (`NOTEMD_AGY_SETTINGS` overrides the
path in tests) without making any network or billable probe. Low-latency
structured stages (`fast` profile) route to `gemini-3.8-flash-medium` by
default. Markdown artifacts receive OKF provenance (`agy/<model-slug>`).

The plugin maps `agy` NDJSON events (`init`, `step_update`, `result`) into
note.md's shared live stream, task progress, history, token usage and artifact
records. CLI runs detach by default so they outlive note.md's temporary
300-second headless command process:

```sh
notemd agy-agent <task-id> -p "extra instructions"
notemd agy-agent <task-id> --wait
```

## Permissions & sandbox

Tasks declare `read-only`, `workspace-write`, or `danger-full-access` in
`policy.json`. Before each run, the plugin writes an isolated session settings
file (`--settings`, never saved to your global `~/.gemini/antigravity-cli/settings.json`)
combining Antigravity's `Deny > Ask > Allow` permission engine with native OS
sandboxing (`--sandbox`, backed by macOS `sandbox-exec` / Linux namespaces):

- **Headless non-blocking boundaries**: Any tool action that falls into `Ask`
  is automatically soft-denied in headless mode rather than hanging on an
  invisible terminal prompt.
- **`workspace-write` & `read-only`**: Constrained to the configured Vault with
  `allowNonWorkspaceAccess: false`; `.git/` and `.env` writes are denied, and
  `read-only` tasks deny all file writes and unapproved commands.
- **Note-scoped runs (`run-note` / scoped `run-task`)**: Execute from an empty
  temporary directory with `allowNonWorkspaceAccess: false` and canonicalized
  per-file `allow` / `deny` rules so sibling vault files outside the target
  scope are rejected.
- **`input_only` & `strict_readonly` (NEXT frozen v2)**: Run in an empty
  temporary directory outside the Vault with slash commands disabled and all
  file, command, network and MCP tools denied; `strict_readonly` also enforces
  hard wall-clock timeouts and `max_turns` budgets.
- **Controlled `research` (`vault-research`, NEXT kickoff v3)**: Read-only vault
  and bounded search tool allowlists (`command(notemd search)`), with all file
  writes, `execute_url(*)` and `mcp(*)` denied.

Review any custom MCP servers or `danger-full-access` policies before treating a
task label as a complete boundary.

## Task files & run records

Tasks live under `.notemd/agent-tasks/<id>/` and are shared safely with other
note.md agent providers. AGY Agent refreshes only its own `AGY.md` (`OWNED`),
while shared `task.json`, `AGENTS.md`, `policy.json` and `precheck.sh` are
created only when missing (`SHARED`) so multiple providers never overwrite one
another.

Derived run records, logs and per-run settings live under `.notemd/agent-runs/`
and are gitignored.

## Usage boundary

`notemd.agy-agent` invokes your local `agy` installation under your own
Antigravity account or API credentials strictly for **your own local
automation** inside note.md. Do not expose or wrap this plugin into a shared,
hosted, or multi-user service, which violates account and platform terms of
service.
