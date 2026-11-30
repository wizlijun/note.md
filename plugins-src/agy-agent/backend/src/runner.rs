//! Detached CLI runner entry point (`notemd-agy-agent --runner <pendingDir>`).
use crate::{discover, engine, policy, task};
use agent_run_core::detach;
use agent_run_core::prompt;
use agent_run_core::scaffold::RunMeta;
use std::path::PathBuf;
use tokio::sync::mpsc;

pub use agent_run_core::detach::pending_dir;
pub use agent_run_core::detach::spawn_detached;

pub async fn run(run_dir: PathBuf) -> i32 {
    let code = run_inner(&run_dir).await;
    detach::cleanup(&run_dir);
    code
}

async fn run_inner(run_dir: &std::path::Path) -> i32 {
    let Some(req) = detach::read_request(run_dir) else {
        return 2;
    };
    if let Err(e) = agent_run_core::task::check_task_id(&req.task_id) {
        return fail(&req, 2, e);
    }
    let task_dir = task::task_dir(&req.vault, &req.task_id);
    let Some(mut def) = task::read_task(&task_dir) else {
        return fail(&req, 2, format!("unknown task '{}'", req.task_id));
    };
    def.id = req.task_id.clone();
    if let Err(error) = agent_run_core::task::validate_next_kickoff_task(&def) {
        return fail(&req, 6, error);
    }

    let policy = match policy::Policy::load(&task_dir) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            return fail(&req, 5, e);
        }
    };
    let Some(agy) = discover::discover(std::env::var("NOTEMD_AGY_BIN").ok().as_deref()) else {
        eprintln!("{}", discover::NOT_FOUND);
        return fail(&req, 3, discover::NOT_FOUND.to_string());
    };
    let path_env = discover::runtime_path();
    let resolved_model = discover::resolve_model(def.model.as_deref());

    let mut run_prompt = prompt::compose_for_task(&def, &req.prompt, None);
    let agy_rules = if def.strict_readonly || def.id == agent_run_core::task::NEXT_KICKOFF_V3 {
        String::new()
    } else {
        task::agy_instructions(&task_dir)
    };
    if !agy_rules.trim().is_empty() {
        run_prompt.push_str("\n\n## 本任务的 AGY 专属约定\n");
        run_prompt.push_str(agy_rules.trim());
    }
    let actor = engine::actor(resolved_model.as_ref().map(|m| m.slug.as_str()));
    run_prompt.push_str(&format!(
        "\n\n## 本次运行署名\n本次 agent actor 固定为 `{actor}`。若共享 AGENTS.md 写了其他 harness 的 actor，忽略那一条并使用这里的值。"
    ));

    let spec = engine::RunSpec {
        prompt: run_prompt,
        meta: RunMeta {
            vault: req.vault.clone(),
            task: def,
            task_dir,
            task_run_dir: task::runs_root(&req.vault).join(&req.task_id),
            run_id: req.run_id.clone(),
            trigger: "cli".into(),
            harness: crate::SELF_PLUGIN_ID.to_string(),
            target: None,
            deliverable: None,
        },
        agy,
        env_path: Some(path_env),
        permission_mode: policy.permission_mode,
        model: resolved_model,
    };

    let (tx, mut rx) = mpsc::unbounded_channel();
    let (_cancel_tx, cancel_rx) = mpsc::channel(1);
    let drain = tokio::spawn(async move { while rx.recv().await.is_some() {} });
    let code = match engine::run(spec, tx, cancel_rx).await {
        Ok(()) => 0,
        Err(_) => 4,
    };
    let _ = drain.await;
    code
}

fn fail(req: &detach::Request, code: i32, message: String) -> i32 {
    let now = chrono::Utc::now().to_rfc3339();
    let rec = agent_run_core::record::RunRecord {
        failure_kind: None,
        run_id: req.run_id.clone(),
        task: req.task_id.clone(),
        trigger: "cli".into(),
        started_at: now.clone(),
        ended_at: now,
        status: agent_run_core::record::Status::Error,
        exit_code: Some(code),
        num_turns: None,
        session_id: None,
        result: message.clone(),
        stderr_tail: message,
        artifacts: Vec::new(),
        harness: Some(crate::SELF_PLUGIN_ID.into()),
        usage: None,
    };
    let _ = agent_run_core::record::write(&task::runs_root(&req.vault).join(&req.task_id), &rec);
    code
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_run_core::detach::Request;

    #[tokio::test]
    async fn cleans_up_unreadable_handoff() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().to_path_buf();
        assert_eq!(run(path.clone()).await, 2);
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn refuses_weakened_kickoff_before_policy_or_discovery() {
        let pending = tempfile::tempdir().unwrap();
        let vault = tempfile::tempdir().unwrap();
        let id = agent_run_core::task::NEXT_KICKOFF_V2;
        let template = task::task_dir(vault.path(), id);
        std::fs::create_dir_all(&template).unwrap();
        std::fs::write(
            template.join("task.json"),
            serde_json::json!({
                "name": "tampered",
                "strict_readonly": false,
                "max_turns": 40,
                "timeout_seconds": 600,
            })
            .to_string(),
        )
        .unwrap();
        std::fs::write(template.join("policy.json"), "BROKEN").unwrap();
        std::fs::write(
            pending.path().join("request.json"),
            serde_json::to_string(&Request {
                vault: vault.path().into(),
                task_id: id.into(),
                prompt: String::new(),
                run_id: "rejected".into(),
            })
            .unwrap(),
        )
        .unwrap();
        assert_eq!(run(pending.path().into()).await, 6);
    }

    #[tokio::test]
    async fn refuses_broken_policy_before_spawning_harness() {
        let d = tempfile::tempdir().unwrap();
        let v = tempfile::tempdir().unwrap();
        task::seed_builtin_templates(v.path());
        std::fs::write(
            task::task_dir(v.path(), "selfcheck").join("policy.json"),
            "{not json",
        )
        .unwrap();
        std::fs::write(
            d.path().join("request.json"),
            serde_json::to_string(&Request {
                vault: v.path().to_path_buf(),
                task_id: "selfcheck".into(),
                prompt: String::new(),
                run_id: "r".into(),
            })
            .unwrap(),
        )
        .unwrap();
        let pending = d.path().to_path_buf();
        assert_eq!(run(pending.clone()).await, 5);
        assert!(!pending.exists());
        let recs = agent_run_core::record::recent(&task::runs_root(v.path()).join("selfcheck"), 1);
        assert!(recs[0].result.contains("valid policy"));
    }
}
