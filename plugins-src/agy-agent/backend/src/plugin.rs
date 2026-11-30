//! The `NotemdPlugin` implementation for AGY Agent: resident window UI methods,
//! host relay commands (`run-task`, `run-note`, `run-status`, `run-cancel`,
//! `harness-status`), and CLI execution (`notemd agy-agent <task> [-p …] [--wait]`).
use crate::{discover, engine, policy, runner, task, SELF_PLUGIN_ID};
use agent_run_core::scaffold::RunMeta;
use agent_run_core::task::check_task_id;
use agent_run_core::{harness, lock, prompt, record, InvocationModelRequest, ModelProfile};
use notemd_plugin_sdk as sdk;
use sdk::plugin_protocol as proto;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

const WINDOW: &str = "main";
const NO_VAULT: &str = "no vault configured";
const NOTE_TASK: &str = "answer-note-question";
const HARNESS_NAME: &str = "Antigravity CLI";
const FAST_MODEL: &str = "gemini-3.8-flash-medium";
const VERSION_PROBE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(2);

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
struct NotifySpec {
    title_ok: String,
    title_fail: String,
    #[serde(default)]
    open_path: Option<String>,
    #[serde(default)]
    expect_file: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum UsageDisplay {
    #[default]
    Tip,
    Result,
}

fn usage_display(params: &Value) -> Result<UsageDisplay, String> {
    match params.get("usage_display") {
        None | Some(Value::Null) => Ok(UsageDisplay::Tip),
        Some(value) => serde_json::from_value(value.clone())
            .map_err(|_| "bad 'usage_display': expected 'tip' or 'result'".to_string()),
    }
}

fn completion_usage_tip(display: UsageDisplay, rec: &record::RunRecord) -> Option<String> {
    (display == UsageDisplay::Tip)
        .then(|| agent_run_core::usage::compact_run(rec.status, rec.usage.as_ref()))
}

fn apply_invocation_model(def: &mut task::TaskDef, params: &Value) -> Result<(), String> {
    let request =
        InvocationModelRequest::from_context(params).map_err(|error| error.to_string())?;
    if let Some(model) = request.model() {
        def.model = Some(model.to_string());
        return Ok(());
    }
    match request.model_profile() {
        None => {}
        Some(ModelProfile::Default) => def.model = None,
        Some(ModelProfile::Fast) => def.model = Some(FAST_MODEL.into()),
    }
    Ok(())
}

fn relayed_start_params(context: &Value, task_id: &str, prompt: &str, note_path: &str) -> Value {
    json!({
        "task": task_id,
        "prompt": prompt,
        "use_context": false,
        "note_path": note_path,
        "notify": context.get("notify").cloned().unwrap_or(Value::Null),
        "usage_display": context.get("usage_display").cloned().unwrap_or(Value::Null),
        "model_profile": context
            .get("model_profile")
            .cloned()
            .unwrap_or(Value::Null),
        "model": context.get("model").cloned().unwrap_or(Value::Null),
        "invocation_id": context.get("invocation_id").cloned().unwrap_or(Value::Null),
        "input_hash": context.get("input_hash").cloned().unwrap_or(Value::Null),
    })
}

fn harness_capabilities(
    default_model: Option<String>,
    available: bool,
) -> agent_run_core::HarnessCapabilities {
    agent_run_core::HarnessCapabilities {
        tasks: vec![
            task::AGENCY_OBSERVE_TASK.into(),
            task::GOVERNED_DOCUMENT_REVIEW_TASK.into(),
            task::STRATA_EXTRACT_TASK.into(),
            task::SEARCH_PLAN_TASK.into(),
            task::SEARCH_ANSWER_TASK.into(),
            task::SEARCH_SUMMARY_TASK.into(),
            task::VAULT_RESEARCH_TASK.into(),
        ],
        search_plan_schemas: vec![1],
        terminal_result: true,
        input_only_isolation: true,
        strict_readonly: true,
        readonly_context: true,
        kickoff_protocol_versions: vec![2, 3],
        model_routing: agent_run_core::ModelRoutingCapabilities {
            invocation_override: true,
            profiles: agent_run_core::ModelRoutingProfiles {
                fast: agent_run_core::ModelProfileCapability {
                    model: Some(FAST_MODEL.into()),
                    available,
                },
                default_profile: agent_run_core::ModelProfileCapability {
                    model: default_model,
                    available,
                },
            },
            // `agy models` fetches over the network; keep status probing local.
            selectable_models: Vec::new(),
        },
    }
}

fn run_delivered(spec: &NotifySpec, rec: Option<&record::RunRecord>) -> bool {
    rec.map(|r| r.status) == Some(record::Status::Success)
        && spec
            .expect_file
            .as_deref()
            .is_none_or(|path| std::path::Path::new(path).is_file())
}

fn notify_params(spec: &NotifySpec, delivered: bool) -> Value {
    if delivered {
        json!({
            "title": spec.title_ok,
            "action": spec.open_path.as_ref().map(|path| json!({"kind":"open_path", "path":path}))
                .unwrap_or_else(|| json!({"kind":"open_plugin_window", "plugin_id":SELF_PLUGIN_ID, "window":WINDOW})),
        })
    } else {
        json!({
            "title": spec.title_fail,
            "action": { "kind": "open_plugin_window",
                        "plugin_id": SELF_PLUGIN_ID, "window": WINDOW },
            "severity": "warn",
        })
    }
}

async fn notify_outcome(host: &sdk::Host, spec: &NotifySpec, rec: Option<&record::RunRecord>) {
    let params = notify_params(spec, run_delivered(spec, rec));
    if let Err(e) = host.request("host.notify", params).await {
        host.log_warn(&format!("host.notify failed: {e}"));
    }
}

fn note_relative_to_vault(vault: &Path, note_path: &str) -> Option<String> {
    let root = vault.canonicalize().ok()?;
    let p = Path::new(note_path);
    let abs = if p.is_absolute() {
        p.canonicalize().ok()?
    } else {
        root.join(p).canonicalize().ok()?
    };
    let rel = abs.strip_prefix(&root).ok()?;
    let s = rel.to_string_lossy().to_string();
    (!s.is_empty()).then_some(s)
}

#[derive(Default)]
struct Inner {
    vault: Option<PathBuf>,
    vault_checked: bool,
    running: HashMap<String, mpsc::Sender<()>>,
    invocations: agent_run_core::invocation::InvocationRegistry,
}

pub struct AgyAgentPlugin {
    inner: Arc<Mutex<Inner>>,
    tab_context: Option<Value>,
}

impl AgyAgentPlugin {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner::default())),
            tab_context: None,
        }
    }
}

impl Default for AgyAgentPlugin {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Serialize)]
struct TaskOverview {
    #[serde(flatten)]
    def: task::TaskDef,
    running: bool,
    running_since: Option<String>,
    last_run: Option<record::RunRecord>,
    permission_mode: Option<String>,
    policy_rationale: String,
    policy_error: Option<String>,
}

fn overview(vault: &Path) -> Vec<TaskOverview> {
    task::discover(vault)
        .into_iter()
        .map(|def| {
            let run_dir = task::runs_root(vault).join(&def.id);
            let held = lock::current(&run_dir);
            let policy = policy::Policy::load(&task::task_dir(vault, &def.id));
            let (permission_mode, policy_rationale, policy_error) = match policy {
                Ok(p) => (
                    Some(p.permission_mode.as_str().to_string()),
                    p.rationale,
                    None,
                ),
                Err(e) => (None, String::new(), Some(e)),
            };
            TaskOverview {
                running: held.is_some(),
                running_since: held.map(|h| h.started_at),
                last_run: record::recent(&run_dir, 1).into_iter().next(),
                permission_mode,
                policy_rationale,
                policy_error,
                def,
            }
        })
        .collect()
}

async fn vault_from_host(host: &sdk::Host) -> Option<PathBuf> {
    for attempt in 1..=3 {
        match host.request("host.vault.info", json!({})).await {
            Ok(v) => {
                if let Some(root) = v
                    .get("root")
                    .and_then(|r| r.as_str())
                    .filter(|s| !s.is_empty())
                {
                    return Some(PathBuf::from(root));
                }
                host.log_warn(&format!("host.vault.info has no root (try {attempt}): {v}"));
            }
            Err(e) => host.log_warn(&format!("host.vault.info failed (try {attempt}): {e}")),
        }
        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
    }
    None
}

fn shared_config_path() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("NOTEMD_SHARED_CONFIG") {
        return Some(PathBuf::from(p));
    }
    let home = std::env::var("HOME").ok()?;
    Some(PathBuf::from(home).join("Library/Application Support/net.notemd.app/shared.json"))
}

fn shared_config_vault() -> Option<PathBuf> {
    shared_config_vault_at(&shared_config_path()?)
}

fn shared_config_vault_at(path: &Path) -> Option<PathBuf> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
    let s = v.get("sotvault")?.as_str()?;
    (!s.is_empty()).then(|| PathBuf::from(s))
}

fn prepare_vault(host: &sdk::Host, root: &Path) {
    let wrote = task::seed_builtin_templates(root);
    if !wrote.is_empty() {
        host.log_info(&format!("seeded task templates: {}", wrote.join(", ")));
    }
    task::ensure_gitignore(root);
}

fn load_task(vault: &Path, id: &str) -> Option<task::TaskDef> {
    let dir = task::task_dir(vault, id);
    if let Some(t) = task::read_task(&dir) {
        return Some(t);
    }
    task::seed_builtin_templates(vault);
    task::read_task(&dir)
}

impl sdk::NotemdPlugin for AgyAgentPlugin {
    fn activate(&mut self, host: &sdk::Host, _p: &proto::ActivateParams) -> Result<(), String> {
        let inner = self.inner.clone();
        let host = host.clone();

        let seeded = shared_config_vault();
        if let Some(root) = &seeded {
            inner.lock().unwrap().vault = Some(root.clone());
            prepare_vault(&host, root);
        }

        tokio::spawn(async move {
            let root = vault_from_host(&host).await.or(seeded);
            if let Some(root) = &root {
                prepare_vault(&host, root);
                host.log_info(&format!("agy-agent ready (vault={})", root.display()));
                match discover::discover(std::env::var("NOTEMD_AGY_BIN").ok().as_deref()) {
                    Some(bin) => host.log_info(&format!("Antigravity CLI: {}", bin.display())),
                    None => host.log_warn(discover::NOT_FOUND),
                }
            } else {
                host.log_warn("no vault configured; agy-agent needs one");
            }
            let mut g = inner.lock().unwrap();
            if root.is_some() {
                g.vault = root;
            }
            g.vault_checked = true;
        });
        Ok(())
    }

    fn deactivate(&mut self, _host: &sdk::Host) {
        let running: Vec<_> = self.inner.lock().unwrap().running.drain().collect();
        for (_id, tx) in running {
            let _ = tx.try_send(());
        }
    }

    fn execute_command(
        &mut self,
        host: &sdk::Host,
        params: &proto::ExecuteCommandParams,
    ) -> Result<Value, String> {
        match params.command.as_str() {
            "open" => {
                self.tab_context = params.context.get("tab").cloned();
                Ok(json!({ "success": true }))
            }
            "run" => self.cli_run(host, &params.context),
            "run-note" => self.run_note(host, &params.context),
            "run-task" => self.run_task(host, &params.context),
            "run-status" => self.run_status(&params.context),
            "run-cancel" => self.run_cancel(&params.context),
            "harness-status" => self.harness_status(),
            other => Err(format!("unknown command '{other}'")),
        }
    }

    fn on_ui_request(
        &mut self,
        host: &sdk::Host,
        method: &str,
        params: Value,
    ) -> Result<Value, String> {
        match method {
            "tasks.list" => {
                let (vault, checked) = {
                    let g = self.inner.lock().unwrap();
                    (g.vault.clone(), g.vault_checked)
                };
                match vault {
                    Some(v) => Ok(json!({
                        "tasks": overview(&v),
                        "ready": true,
                        "harness": discover::discover(
                            std::env::var("NOTEMD_AGY_BIN").ok().as_deref()
                        ).map(|p| p.to_string_lossy().into_owned()),
                    })),
                    None if !checked => Ok(json!({ "tasks": [], "ready": false })),
                    None => Err(NO_VAULT.to_string()),
                }
            }
            "context.get" => Ok(json!({ "tab": self.tab_context })),
            "harness.status" | "harness-status" => self.harness_status(),
            "run.start" => self.start(host, params, "window"),
            "run.cancel" => {
                let id = params
                    .get("run_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let tx = self.inner.lock().unwrap().running.get(id).cloned();
                match tx {
                    Some(t) => {
                        let _ = t.try_send(());
                        Ok(json!({ "ok": true }))
                    }
                    None => Err(format!("run '{id}' is not running")),
                }
            }
            "history.list" => {
                let vault = self.vault()?;
                let root = task::runs_root(&vault);
                let runs = match params.get("task").and_then(|v| v.as_str()) {
                    Some(t) if !t.is_empty() => {
                        check_task_id(t)?;
                        record::recent(&root.join(t), 30)
                    }
                    _ => record::recent_all(&root, 30),
                };
                Ok(json!({ "runs": runs }))
            }
            "history.log" => {
                let (root, task_id) = self.runs_root_and_task(&params)?;
                let run_id = params
                    .get("run_id")
                    .and_then(|v| v.as_str())
                    .ok_or("history.log needs a 'run_id'")?;
                check_run_id(run_id)?;
                Ok(json!({
                    "log": record::read_log(&root.join(task_id), run_id).unwrap_or_default(),
                }))
            }
            "history.delete" => {
                let (root, task_id) = self.runs_root_and_task(&params)?;
                let run_id = params
                    .get("run_id")
                    .and_then(|v| v.as_str())
                    .ok_or("history.delete needs a 'run_id'")?;
                check_run_id(run_id)?;
                Ok(json!({ "deleted": record::delete(&root.join(task_id), run_id) }))
            }
            "history.clear" => {
                let vault = self.vault()?;
                let root = task::runs_root(&vault);
                let n = match params.get("task").and_then(|v| v.as_str()) {
                    Some(t) if !t.is_empty() => {
                        check_task_id(t)?;
                        record::clear(&root.join(t))
                    }
                    _ => task::discover(&vault)
                        .iter()
                        .map(|t| record::clear(&root.join(&t.id)))
                        .sum(),
                };
                Ok(json!({ "cleared": n }))
            }
            other => Err(format!("unknown ui method '{other}'")),
        }
    }
}

impl AgyAgentPlugin {
    fn runs_root_and_task(&self, params: &Value) -> Result<(PathBuf, String), String> {
        let vault = self.vault()?;
        let task_id = params
            .get("task")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or("this call needs a 'task'")?
            .to_string();
        check_task_id(&task_id)?;
        Ok((task::runs_root(&vault), task_id))
    }

    fn vault(&self) -> Result<PathBuf, String> {
        self.inner
            .lock()
            .unwrap()
            .vault
            .clone()
            .ok_or_else(|| NO_VAULT.to_string())
    }

    fn start(&mut self, host: &sdk::Host, params: Value, trigger: &str) -> Result<Value, String> {
        let invocation = agent_run_core::invocation::InvocationIdentity::from_context(&params)?;
        let vault = self.vault()?;
        let task_id = params
            .get("task")
            .and_then(|v| v.as_str())
            .ok_or("missing 'task'")?
            .to_string();
        check_task_id(&task_id)?;
        let user_prompt = params
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let use_ctx = params
            .get("use_context")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let notify = match params.get("notify") {
            Some(v) if !v.is_null() => Some(
                serde_json::from_value::<NotifySpec>(v.clone())
                    .map_err(|e| format!("bad 'notify': {e}"))?,
            ),
            _ => None,
        };
        let usage_display = usage_display(&params)?;

        let task_dir = task::task_dir(&vault, &task_id);
        let mut def = load_task(&vault, &task_id).ok_or(format!("unknown task '{task_id}'"))?;
        def.id = task_id.clone();
        agent_run_core::task::validate_next_kickoff_task(&def)?;
        apply_invocation_model(&mut def, &params)?;

        let policy = policy::Policy::load(&task_dir)?;
        let agy = discover::discover(std::env::var("NOTEMD_AGY_BIN").ok().as_deref())
            .ok_or(discover::NOT_FOUND)?;
        let path_env = discover::runtime_path();
        let resolved = discover::resolve_model(def.model.as_deref());
        let resolved_model_slug = resolved.as_ref().map(|m| m.slug.clone());

        let target = params
            .get("note_path")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| {
                let p = Path::new(s);
                if p.is_absolute() {
                    s.to_string()
                } else {
                    vault.join(p).to_string_lossy().into_owned()
                }
            });
        let ctx = if use_ctx
            && !def.strict_readonly
            && task_id != agent_run_core::task::NEXT_KICKOFF_V3
            && !task::is_input_only_task(&task_id)
        {
            self.tab_ctx()
        } else {
            None
        };
        let composed = prompt::compose_for_task(&def, &user_prompt, ctx.as_ref());
        let mut full = if def.strict_readonly
            || task_id == agent_run_core::task::NEXT_KICKOFF_V3
            || task::is_input_only_task(&task_id)
        {
            composed
        } else {
            let metas = agent_run_core::mirror::read_metas(&vault);
            let scope = target
                .as_deref()
                .map(|t| agent_run_core::Scope::for_note(&vault, Path::new(t), &metas));
            prompt::with_source_context(&composed, &vault, scope.as_ref())
        };
        let agy_rules = if def.strict_readonly || task_id == agent_run_core::task::NEXT_KICKOFF_V3 {
            String::new()
        } else {
            task::agy_instructions(&task_dir)
        };
        if !agy_rules.trim().is_empty() {
            full.push_str("\n\n## 本任务的任务约定（来自本任务 AGY.md / AGENTS.md，已完整内联，无需再从磁盘查找）\n");
            full.push_str(agy_rules.trim());
        }
        let actor = engine::actor(resolved_model_slug.as_deref());
        full.push_str(&format!(
            "\n\n## 本次运行署名\n本次 agent actor 固定为 `{actor}`。若共享 AGENTS.md 写了其他 harness 的 actor，忽略那一条并使用这里的值。"
        ));
        let run_id = record::new_run_id(chrono::Utc::now(), std::process::id());

        {
            let mut inner = self.inner.lock().unwrap();
            if let Some(existing) =
                inner
                    .invocations
                    .reuse_or_insert(invocation.as_ref(), &task_id, &run_id)?
            {
                return Ok(json!({
                    "run_id": existing,
                    "resolved_model": resolved_model_slug,
                    "reused": true,
                }));
            }
        }

        let spec = engine::RunSpec {
            prompt: full,
            meta: RunMeta {
                vault: vault.clone(),
                task: def,
                task_dir,
                task_run_dir: task::runs_root(&vault).join(&task_id),
                run_id: run_id.clone(),
                trigger: trigger.to_string(),
                harness: SELF_PLUGIN_ID.to_string(),
                target,
                deliverable: notify
                    .as_ref()
                    .and_then(|n| n.expect_file.as_ref())
                    .map(PathBuf::from),
            },
            agy,
            env_path: Some(path_env),
            permission_mode: policy.permission_mode,
            model: resolved,
        };

        let (tx, mut rx) = mpsc::unbounded_channel();
        let (cancel_tx, cancel_rx) = mpsc::channel(1);
        self.inner
            .lock()
            .unwrap()
            .running
            .insert(run_id.clone(), cancel_tx);

        let h = host.clone();
        let inner = self.inner.clone();
        let rid = run_id.clone();
        tokio::spawn(async move {
            let pump = {
                let h = h.clone();
                let rid = rid.clone();
                tokio::spawn(async move {
                    let mut last: Option<record::RunRecord> = None;
                    while let Some(step) = rx.recv().await {
                        match step {
                            agent_run_core::Step::Event(e) => h.ui_post(
                                WINDOW,
                                json!({ "kind": "event", "run_id": rid, "event": e }),
                            ),
                            agent_run_core::Step::Done(r) => {
                                h.ui_post(
                                    WINDOW,
                                    json!({ "kind": "done", "run_id": rid, "record": r }),
                                );
                                last = Some(r);
                            }
                        }
                    }
                    last
                })
            };
            if let Err(busy) = engine::run(spec, tx, cancel_rx).await {
                h.ui_post(
                    WINDOW,
                    json!({ "kind": "busy", "run_id": rid, "holder": busy.run_id }),
                );
                h.toast("warn", "That task is already running", Some(&busy.run_id));
            }
            let rec = pump.await.ok().flatten();
            inner.lock().unwrap().running.remove(&rid);
            if let Some(message) = rec
                .as_ref()
                .and_then(|record| completion_usage_tip(usage_display, record))
            {
                h.toast("info", &message, None);
            }
            if let Some(n) = notify {
                notify_outcome(&h, &n, rec.as_ref()).await;
            }
        });
        Ok(json!({ "run_id": run_id, "resolved_model": resolved_model_slug }))
    }

    fn tab_ctx(&self) -> Option<prompt::TabContext> {
        let t = self.tab_context.as_ref()?;
        let path = t
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        if path.is_empty() {
            return None;
        }
        Some(prompt::TabContext {
            path,
            selection: t
                .get("selection")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
        })
    }

    fn run_note(&mut self, host: &sdk::Host, context: &Value) -> Result<Value, String> {
        let vault = self.vault()?;
        let note_path = context
            .get("note_path")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or("run-note needs a 'note_path'")?;
        let task_id = context
            .get("task")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(NOTE_TASK);

        let rel = note_relative_to_vault(&vault, note_path)
            .ok_or_else(|| format!("note is outside the vault: {note_path}"))?;
        let prompt = format!(
            "本次只处理这一个文件:`{rel}`,以及它对应的源文档(可能在 vault 之外的原目录)。\n\
             只回答该文件里 `status:: open` 的问题;没有待答问题时直接报告「无待答问题」并结束。"
        );
        host.log_info(&format!("run-note {task_id} on {rel}"));
        self.start(
            host,
            json!({
                "task": task_id,
                "prompt": prompt,
                "use_context": false,
                "note_path": note_path,
                "usage_display": context.get("usage_display").cloned().unwrap_or(Value::Null),
            }),
            "note",
        )
    }

    fn run_task(&mut self, host: &sdk::Host, context: &Value) -> Result<Value, String> {
        let task_id = context
            .get("task")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or("run-task needs a 'task'")?;
        let prompt = context.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
        let note_path = context
            .get("note_path")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !note_path.is_empty() {
            let vault = self.vault()?;
            note_relative_to_vault(&vault, note_path)
                .ok_or_else(|| format!("note is outside the vault: {note_path}"))?;
        }
        host.log_info(&format!("run-task {task_id}"));
        self.start(
            host,
            relayed_start_params(context, task_id, prompt, note_path),
            "relay",
        )
    }

    fn run_status(&self, context: &Value) -> Result<Value, String> {
        let vault = self.vault()?;
        let task_id = context
            .get("task")
            .and_then(|v| v.as_str())
            .unwrap_or(NOTE_TASK);
        let run_id = context
            .get("run_id")
            .and_then(|v| v.as_str())
            .ok_or("run-status needs a 'run_id'")?;
        check_task_id(task_id)?;
        check_run_id(run_id)?;
        let run_dir = task::runs_root(&vault).join(task_id);

        if let Some(rec) = record::find(&run_dir, run_id) {
            let terminal_result = record::read_terminal_result(&run_dir, run_id)
                .map_err(|error| format!("read complete terminal result: {error}"))?
                .map(|content| json!({ "content": content, "complete": true }));
            let capacity = rec.failure_kind.as_deref() == Some("capacity");
            let mut rec = json!(rec);
            if capacity {
                rec["status"] = json!("capacity");
            }
            return Ok(json!({
                "state": "done",
                "record": rec,
                "terminal_result": terminal_result,
            }));
        }
        if let Some(h) = lock::current_for_run(&run_dir, run_id) {
            let p = record::read_progress_for(&run_dir, run_id);
            return Ok(json!({
                "state": "running",
                "started_at": h.started_at,
                "steps": p.as_ref().map(|p| p.steps).unwrap_or(0),
                "last": p.map(|p| p.last).unwrap_or_default(),
            }));
        }
        if self.inner.lock().unwrap().running.contains_key(run_id) {
            return Ok(json!({
                "state": "running",
                "started_at": "",
                "steps": 0,
                "last": "starting",
            }));
        }
        if runner::pending_dir(&vault, task_id, run_id).is_dir() {
            return Ok(json!({
                "state": "running",
                "started_at": "",
                "steps": 0,
                "last": "starting",
            }));
        }
        Ok(json!({ "state": "lost" }))
    }

    fn harness_status(&self) -> Result<Value, String> {
        let Some(bin) = discover::discover(std::env::var("NOTEMD_AGY_BIN").ok().as_deref()) else {
            let mut status =
                agent_run_core::HarnessStatus::missing(HARNESS_NAME, discover::NOT_FOUND);
            status.capabilities = Some(harness_capabilities(None, false));
            let mut value = serde_json::to_value(status).unwrap();
            value["reason"] = json!("missing");
            return Ok(value);
        };
        let warning = self.vault().ok().and_then(|v| {
            harness::recent_environment_warning(&task::runs_root(&v), SELF_PLUGIN_ID)
        });
        let path_env = discover::runtime_path();
        let (ok, version, hint, reason) =
            match harness::probe_version(&bin, &[], &path_env, VERSION_PROBE_TIMEOUT) {
                harness::Probe::Version(v) => (true, Some(v), None, None),
                harness::Probe::Failed(why) => (false, None, Some(why), Some("probe_failed")),
                harness::Probe::Unavailable => (
                    false,
                    None,
                    Some("Antigravity CLI version probe timed out or could not start".into()),
                    Some("probe_failed"),
                ),
            };
        let default_model = ok
            .then(discover::configured_model)
            .flatten()
            .map(|m| m.slug);
        let mut value = serde_json::to_value(agent_run_core::HarnessStatus {
            harness: HARNESS_NAME.to_string(),
            ok,
            version,
            origin: bin.to_string_lossy().into_owned(),
            capabilities: Some(harness_capabilities(default_model.clone(), ok)),
            default_model,
            hint,
            warning,
        })
        .unwrap();
        if let Some(reason) = reason {
            value["reason"] = json!(reason);
        }
        Ok(value)
    }

    fn cli_run(&mut self, host: &sdk::Host, context: &Value) -> Result<Value, String> {
        let task_id = cli_str(context, "task")
            .ok_or("usage: notemd agy-agent <task> [-p PROMPT] [--wait]")?;
        let p = cli_str(context, "prompt").unwrap_or_default();
        let wait = cli_flag(context, "wait");
        if wait {
            self.start(
                host,
                json!({
                    "task": task_id,
                    "prompt": p,
                    "use_context": false,
                    "usage_display": context
                        .get("usage_display")
                        .cloned()
                        .unwrap_or(Value::Null),
                }),
                "cli",
            )
        } else {
            runner::spawn_detached(&self.vault()?, &task_id, &p)
        }
    }

    fn run_cancel(&self, context: &Value) -> Result<Value, String> {
        let vault = self.vault()?;
        let task_id = context
            .get("task")
            .and_then(Value::as_str)
            .unwrap_or(NOTE_TASK);
        let run_id = context
            .get("run_id")
            .and_then(Value::as_str)
            .ok_or("run-cancel needs a 'run_id'")?;
        check_task_id(task_id)?;
        check_run_id(run_id)?;
        if let Some(sender) = self.inner.lock().unwrap().running.get(run_id).cloned() {
            let _ = sender.try_send(());
            return Ok(json!({ "ok": true, "state": "cancelling" }));
        }
        let run_dir = task::runs_root(&vault).join(task_id);
        match record::find(&run_dir, run_id) {
            Some(record) => Ok(json!({ "ok": true, "state": "done", "status": record.status })),
            None => Ok(json!({ "ok": true, "state": "lost" })),
        }
    }
}

fn cli_str(context: &Value, key: &str) -> Option<String> {
    for ptr in [
        format!("/cli/args/{key}"),
        format!("/cli/flags/{key}"),
        format!("/cli/{key}"),
        format!("/{key}"),
    ] {
        if let Some(s) = context.pointer(&ptr).and_then(|v| v.as_str()) {
            if !s.is_empty() {
                return Some(s.to_string());
            }
        }
    }
    None
}

fn cli_flag(context: &Value, key: &str) -> bool {
    for ptr in [
        format!("/cli/flags/{key}"),
        format!("/cli/{key}"),
        format!("/{key}"),
    ] {
        if let Some(b) = context.pointer(&ptr).and_then(|v| v.as_bool()) {
            return b;
        }
    }
    false
}

fn check_run_id(id: &str) -> Result<(), String> {
    if !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Ok(())
    } else {
        Err(format!("invalid run id '{id}'"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    fn env_guard() -> std::sync::MutexGuard<'static, ()> {
        static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
        LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn seed_config(vault: &Path) -> PathBuf {
        let cfg = std::env::temp_dir().join(format!(
            "agy-agent-test-{}-{}.json",
            std::process::id(),
            vault.file_name().unwrap().to_string_lossy()
        ));
        std::fs::write(
            &cfg,
            format!(r#"{{"version":1,"sotvault":"{}"}}"#, vault.display()),
        )
        .unwrap();
        cfg
    }

    fn serve() -> (tokio::io::DuplexStream, tokio::io::DuplexStream) {
        let (to_plugin, plugin_stdin) = tokio::io::duplex(16 * 1024);
        let (plugin_stdout, from_plugin) = tokio::io::duplex(16 * 1024);
        std::thread::spawn(move || {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .unwrap()
                .block_on(sdk::serve_io(
                    AgyAgentPlugin::new(),
                    plugin_stdin,
                    plugin_stdout,
                ));
        });
        (to_plugin, from_plugin)
    }

    async fn await_response(
        from_plugin: tokio::io::DuplexStream,
        want: impl Fn(&Value) -> bool,
        whose: &str,
    ) -> Value {
        let mut lines = BufReader::new(from_plugin).lines();
        tokio::time::timeout(std::time::Duration::from_secs(5), async {
            while let Ok(Some(line)) = lines.next_line().await {
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    if want(&v) {
                        return v;
                    }
                }
            }
            panic!("the plugin closed its stdout without answering {whose}");
        })
        .await
        .unwrap_or_else(|_| panic!("{whose} went unanswered"))
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn activate_never_blocks_the_protocol_loop() {
        let _env = env_guard();
        std::env::set_var("NOTEMD_SHARED_CONFIG", "/nonexistent/agy-agent-test.json");
        let (mut to_plugin, from_plugin) = serve();
        to_plugin
            .write_all(
                b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$activate\",\"params\":{\"event\":\"onCommand:open\"}}\n\
                  {\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"ui.request\",\"params\":{\"method\":\"tasks.list\",\"params\":{}}}\n",
            )
            .await
            .unwrap();

        let answered = await_response(
            from_plugin,
            |v| v.get("id").and_then(|i| i.as_u64()) == Some(2) && v.get("result").is_some(),
            "tasks.list",
        )
        .await;
        assert_eq!(answered["result"]["ready"], false);
        assert_eq!(answered["result"]["tasks"].as_array().unwrap().len(), 0);
        std::env::remove_var("NOTEMD_SHARED_CONFIG");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_command_right_after_activation_already_has_seeded_templates() {
        let _env = env_guard();
        let vault = tempfile::tempdir().unwrap();
        let cfg = seed_config(vault.path());
        std::env::set_var("NOTEMD_SHARED_CONFIG", &cfg);

        let (mut to_plugin, from_plugin) = serve();
        to_plugin
            .write_all(
                b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$activate\",\"params\":{\"event\":\"onCommand:run-status\"}}\n\
                  {\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"command.execute\",\"params\":{\"command\":\"run-status\",\"context\":{\"run_id\":\"R1\"}}}\n",
            )
            .await
            .unwrap();

        let answered = await_response(
            from_plugin,
            |v| v.get("id").and_then(|i| i.as_u64()) == Some(2),
            "the first command",
        )
        .await;
        assert!(answered.get("error").is_none(), "{answered}");
        assert_eq!(answered["result"]["state"], "lost");

        let ids: Vec<String> = task::discover(vault.path())
            .into_iter()
            .map(|t| t.id)
            .collect();
        assert_eq!(ids.len(), 9);
        assert!(ids.contains(&"ai-read-ebook".to_string()));
        std::env::remove_var("NOTEMD_SHARED_CONFIG");
        let _ = std::fs::remove_file(&cfg);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn run_task_refuses_traversing_task_id() {
        let _env = env_guard();
        let vault = tempfile::tempdir().unwrap();
        let cfg = seed_config(vault.path());
        std::env::set_var("NOTEMD_SHARED_CONFIG", &cfg);

        let (mut to_plugin, from_plugin) = serve();
        to_plugin
            .write_all(
                b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$activate\",\"params\":{\"event\":\"onCommand:run-task\"}}\n\
                  {\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"command.execute\",\"params\":{\"command\":\"run-task\",\"context\":{\"task\":\"../../evil\",\"prompt\":\"p\"}}}\n",
            )
            .await
            .unwrap();
        let answered = await_response(
            from_plugin,
            |v| v.get("id").and_then(|i| i.as_u64()) == Some(2),
            "run-task",
        )
        .await;
        let err = answered["error"]["message"].as_str().unwrap_or_default();
        assert!(err.contains("invalid task id"), "err: {err}");
        std::env::remove_var("NOTEMD_SHARED_CONFIG");
        let _ = std::fs::remove_file(&cfg);
    }

    #[test]
    fn capabilities_advertise_fast_gemini_flash_medium_and_full_kickoff_support() {
        let caps = harness_capabilities(Some("gemini-4-carbon-high".into()), true);
        assert_eq!(caps.kickoff_protocol_versions, vec![2, 3]);
        assert!(caps.strict_readonly);
        assert!(caps.readonly_context);
        assert!(caps.input_only_isolation);
        assert!(caps.terminal_result);
        assert_eq!(
            caps.model_routing.profiles.fast.model.as_deref(),
            Some("gemini-3.8-flash-medium")
        );
        assert!(caps.model_routing.profiles.fast.available);
        assert!(caps.model_routing.profiles.default_profile.available);

        // Even when no explicit model is stored in settings.json, `agy`'s
        // server-side account default keeps `default_profile` runnable.
        let unset_default = harness_capabilities(None, true);
        assert!(
            unset_default
                .model_routing
                .profiles
                .default_profile
                .available
        );
    }

    #[test]
    fn invocation_model_profiles_and_exact_models_resolve_for_agy() {
        let vault = tempfile::tempdir().unwrap();
        task::seed_builtin_templates(vault.path());
        let mut def = load_task(vault.path(), "selfcheck").unwrap();
        def.model = Some("task-pin".into());

        apply_invocation_model(&mut def, &json!({})).unwrap();
        assert_eq!(def.model.as_deref(), Some("task-pin"));
        apply_invocation_model(&mut def, &json!({ "model_profile": "default" })).unwrap();
        assert_eq!(def.model, None);
        apply_invocation_model(&mut def, &json!({ "model_profile": "fast" })).unwrap();
        assert_eq!(def.model.as_deref(), Some("gemini-3.8-flash-medium"));
        apply_invocation_model(&mut def, &json!({ "model": "  gemini-4-neon-high  " })).unwrap();
        assert_eq!(def.model.as_deref(), Some("gemini-4-neon-high"));
        assert!(apply_invocation_model(
            &mut def,
            &json!({ "model_profile": "fast", "model": "gemini-4-neon-high" })
        )
        .is_err());
    }
}
