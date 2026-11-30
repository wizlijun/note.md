//! agy-agent's compiled-in task templates.
//!
//! All note.md agent providers share `.notemd/agent-tasks/` so tasks remain
//! portable across providers. Following `codex-agent`, `AGY.md` is owned and
//! refreshed by this plugin on updates, whereas shared files (`task.json`,
//! `AGENTS.md`, `policy.json`, `precheck.sh`) are created only when absent so
//! providers never overwrite each other's files or churn Vault Git history.
use agent_run_core::task::{self as core, Templates};
use std::path::Path;

pub const AI_READ_EBOOK_TASK: &str = "ai-read-ebook";
pub const AGENCY_OBSERVE_TASK: &str = "agency-observe-v1";
const AGENCY_OBSERVE_INSTRUCTIONS: &str =
    include_str!("../../../claude-agent/backend/templates/agency-observe-v1/INPUT_ONLY.md");

pub const SEARCH_ANSWER_TASK: &str = "search-answer";
pub const SEARCH_PLAN_TASK: &str = "search-plan";
pub const SEARCH_SUMMARY_TASK: &str = "search-summary";
pub const VAULT_RESEARCH_TASK: &str = "vault-research";
pub const GOVERNED_DOCUMENT_REVIEW_TASK: &str = core::GOVERNED_DOCUMENT_REVIEW_TASK;
pub const STRATA_EXTRACT_TASK: &str = core::STRATA_EXTRACT_TASK;

pub fn is_input_only_task(id: &str) -> bool {
    matches!(
        id,
        AGENCY_OBSERVE_TASK
            | SEARCH_PLAN_TASK
            | SEARCH_ANSWER_TASK
            | SEARCH_SUMMARY_TASK
            | GOVERNED_DOCUMENT_REVIEW_TASK
            | STRATA_EXTRACT_TASK
    )
}

pub use agent_run_core::task::{runs_root, task_dir, TaskDef};

/// Read one task through AGY Agent's provider-local view. Built-in IDs use the
/// definition compiled into this binary; custom user tasks read straight from disk.
pub fn read_task(dir: &Path) -> Option<TaskDef> {
    let mut def = core::read_task(dir)?;
    let id = dir.file_name()?.to_string_lossy().to_string();
    if let Some(mut builtin) = builtin_def(&id) {
        builtin.id = id;
        return Some(builtin);
    }
    def.id = id;
    Some(def)
}

pub fn discover(vault: &Path) -> Vec<TaskDef> {
    core::discover(vault)
        .into_iter()
        .map(|def| {
            if let Some(mut own) = builtin_def(&def.id) {
                own.id = def.id.clone();
                own
            } else {
                def
            }
        })
        .collect()
}

fn builtin_def(id: &str) -> Option<TaskDef> {
    let body = match id {
        AI_READ_EBOOK_TASK => include_str!("../templates/ai-read-ebook/task.json"),
        "selfcheck" => include_str!("../templates/selfcheck/task.json"),
        "answer-note-question" => include_str!("../templates/answer-note-question/task.json"),
        SEARCH_ANSWER_TASK => include_str!("../templates/search-answer/task.json"),
        SEARCH_PLAN_TASK => include_str!("../templates/search-plan/task.json"),
        SEARCH_SUMMARY_TASK => include_str!("../templates/search-summary/task.json"),
        GOVERNED_DOCUMENT_REVIEW_TASK => core::GOVERNED_DOCUMENT_REVIEW_TASK_JSON,
        STRATA_EXTRACT_TASK => core::STRATA_EXTRACT_TASK_JSON,
        VAULT_RESEARCH_TASK => include_str!("../templates/vault-research/task.json"),
        _ => return None,
    };
    serde_json::from_str(body).ok()
}

pub fn seed_builtin_templates(vault: &Path) -> Vec<String> {
    let mut wrote = core::seed_templates(vault, OWNED);
    for (id, rel, body) in SHARED {
        let p = task_dir(vault, id).join(rel);
        if p.exists() {
            continue;
        }
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::write(&p, body).is_ok() {
            if rel.ends_with(".sh") {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755));
            }
            wrote.push(format!("{id}/{rel}"));
        }
    }
    wrote
}

const OWNED: &Templates = &[
    (
        AI_READ_EBOOK_TASK,
        &[(
            "AGY.md",
            include_str!("../templates/ai-read-ebook/AGENTS.md"),
        )],
    ),
    (
        "selfcheck",
        &[("AGY.md", include_str!("../templates/selfcheck/AGENTS.md"))],
    ),
    (
        "answer-note-question",
        &[(
            "AGY.md",
            include_str!("../templates/answer-note-question/AGENTS.md"),
        )],
    ),
    (
        SEARCH_ANSWER_TASK,
        &[(
            "AGY.md",
            include_str!("../templates/search-answer/AGENTS.md"),
        )],
    ),
    (
        SEARCH_PLAN_TASK,
        &[("AGY.md", include_str!("../templates/search-plan/AGENTS.md"))],
    ),
    (
        SEARCH_SUMMARY_TASK,
        &[(
            "AGY.md",
            include_str!("../templates/search-summary/AGENTS.md"),
        )],
    ),
    (
        VAULT_RESEARCH_TASK,
        &[(
            "AGY.md",
            include_str!("../templates/vault-research/AGENTS.md"),
        )],
    ),
    (
        GOVERNED_DOCUMENT_REVIEW_TASK,
        &[("AGY.md", core::GOVERNED_DOCUMENT_REVIEW_INSTRUCTIONS)],
    ),
    (
        STRATA_EXTRACT_TASK,
        &[("AGY.md", core::STRATA_EXTRACT_INSTRUCTIONS)],
    ),
];

const SHARED: &[(&str, &str, &str)] = &[
    (
        AI_READ_EBOOK_TASK,
        "task.json",
        include_str!("../templates/ai-read-ebook/task.json"),
    ),
    (
        AI_READ_EBOOK_TASK,
        "AGENTS.md",
        include_str!("../templates/ai-read-ebook/AGENTS.md"),
    ),
    (
        AI_READ_EBOOK_TASK,
        "policy.json",
        include_str!("../templates/ai-read-ebook/policy.json"),
    ),
    (
        "selfcheck",
        "task.json",
        include_str!("../templates/selfcheck/task.json"),
    ),
    (
        "selfcheck",
        "AGENTS.md",
        include_str!("../templates/selfcheck/AGENTS.md"),
    ),
    (
        "selfcheck",
        "policy.json",
        include_str!("../templates/selfcheck/policy.json"),
    ),
    (
        "answer-note-question",
        "task.json",
        include_str!("../templates/answer-note-question/task.json"),
    ),
    (
        "answer-note-question",
        "AGENTS.md",
        include_str!("../templates/answer-note-question/AGENTS.md"),
    ),
    (
        "answer-note-question",
        "policy.json",
        include_str!("../templates/answer-note-question/policy.json"),
    ),
    (
        "answer-note-question",
        "precheck.sh",
        include_str!("../templates/answer-note-question/precheck.sh"),
    ),
    (
        SEARCH_ANSWER_TASK,
        "task.json",
        include_str!("../templates/search-answer/task.json"),
    ),
    (
        SEARCH_ANSWER_TASK,
        "AGENTS.md",
        include_str!("../templates/search-answer/AGENTS.md"),
    ),
    (
        SEARCH_ANSWER_TASK,
        "policy.json",
        include_str!("../templates/search-answer/policy.json"),
    ),
    (
        SEARCH_PLAN_TASK,
        "task.json",
        include_str!("../templates/search-plan/task.json"),
    ),
    (
        SEARCH_PLAN_TASK,
        "AGENTS.md",
        include_str!("../templates/search-plan/AGENTS.md"),
    ),
    (
        SEARCH_PLAN_TASK,
        "policy.json",
        include_str!("../templates/search-plan/policy.json"),
    ),
    (
        SEARCH_SUMMARY_TASK,
        "task.json",
        include_str!("../templates/search-summary/task.json"),
    ),
    (
        SEARCH_SUMMARY_TASK,
        "AGENTS.md",
        include_str!("../templates/search-summary/AGENTS.md"),
    ),
    (
        SEARCH_SUMMARY_TASK,
        "policy.json",
        include_str!("../templates/search-summary/policy.json"),
    ),
    (
        VAULT_RESEARCH_TASK,
        "task.json",
        include_str!("../templates/vault-research/task.json"),
    ),
    (
        VAULT_RESEARCH_TASK,
        "AGENTS.md",
        include_str!("../templates/vault-research/AGENTS.md"),
    ),
    (
        VAULT_RESEARCH_TASK,
        "policy.json",
        include_str!("../templates/vault-research/policy.json"),
    ),
    (
        GOVERNED_DOCUMENT_REVIEW_TASK,
        "task.json",
        core::GOVERNED_DOCUMENT_REVIEW_TASK_JSON,
    ),
    (
        GOVERNED_DOCUMENT_REVIEW_TASK,
        "AGENTS.md",
        core::GOVERNED_DOCUMENT_REVIEW_INSTRUCTIONS,
    ),
    (
        GOVERNED_DOCUMENT_REVIEW_TASK,
        "policy.json",
        core::GOVERNED_DOCUMENT_REVIEW_POLICY_JSON,
    ),
    (
        STRATA_EXTRACT_TASK,
        "task.json",
        core::STRATA_EXTRACT_TASK_JSON,
    ),
    (
        STRATA_EXTRACT_TASK,
        "AGENTS.md",
        core::STRATA_EXTRACT_INSTRUCTIONS,
    ),
    (
        STRATA_EXTRACT_TASK,
        "policy.json",
        core::STRATA_EXTRACT_POLICY_JSON,
    ),
];

pub fn ensure_gitignore(vault: &Path) {
    core::ensure_gitignore(vault, &[".notemd/agent-runs/"]);
}

/// AGY-specific task instructions. Compiled-in input-only contracts ignore
/// tampered on-disk instruction files.
pub fn agy_instructions(task_dir: &Path) -> String {
    match task_dir.file_name().and_then(|name| name.to_str()) {
        Some(STRATA_EXTRACT_TASK) => core::STRATA_EXTRACT_INSTRUCTIONS.to_string(),
        Some(AGENCY_OBSERVE_TASK) => AGENCY_OBSERVE_INSTRUCTIONS.to_string(),
        Some(GOVERNED_DOCUMENT_REVIEW_TASK) => {
            core::GOVERNED_DOCUMENT_REVIEW_INSTRUCTIONS.to_string()
        }
        Some(SEARCH_PLAN_TASK) => include_str!("../templates/search-plan/AGENTS.md").to_string(),
        Some(SEARCH_ANSWER_TASK) => {
            include_str!("../templates/search-answer/AGENTS.md").to_string()
        }
        Some(SEARCH_SUMMARY_TASK) => {
            include_str!("../templates/search-summary/AGENTS.md").to_string()
        }
        _ => std::fs::read_to_string(task_dir.join("AGY.md"))
            .or_else(|_| std::fs::read_to_string(task_dir.join("AGENTS.md")))
            .unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_all_nine_templates_on_a_fresh_vault() {
        let v = tempfile::tempdir().unwrap();
        let wrote = seed_builtin_templates(v.path());
        assert_eq!(wrote.len(), 37, "seeded: {wrote:?}");
        let ids: Vec<String> = discover(v.path()).into_iter().map(|t| t.id).collect();
        assert_eq!(
            ids,
            vec![
                "ai-read-ebook",
                "answer-note-question",
                "governed-document-review",
                "search-answer",
                "search-plan",
                "search-summary",
                "selfcheck",
                "strata-extract-v1",
                "vault-research",
            ]
        );
        for id in &ids {
            assert!(task_dir(v.path(), id).join("AGENTS.md").exists(), "{id}");
            assert!(task_dir(v.path(), id).join("AGY.md").exists(), "{id}");
            assert!(task_dir(v.path(), id).join("policy.json").exists(), "{id}");
            crate::policy::Policy::load(&task_dir(v.path(), id))
                .unwrap_or_else(|e| panic!("{id}: {e}"));
        }
        assert!(seed_builtin_templates(v.path()).is_empty());
    }

    #[test]
    fn shared_files_from_other_providers_are_preserved_while_agy_md_refreshes() {
        let v = tempfile::tempdir().unwrap();
        let p = task_dir(v.path(), "answer-note-question").join("task.json");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, r#"{"name":"claude 版","prompt":"x"}"#).unwrap();

        let wrote = seed_builtin_templates(v.path());
        assert!(!wrote.contains(&"answer-note-question/task.json".to_string()));
        assert_eq!(
            std::fs::read_to_string(&p).unwrap(),
            r#"{"name":"claude 版","prompt":"x"}"#
        );
        assert!(task_dir(v.path(), "answer-note-question")
            .join("AGY.md")
            .exists());

        let agy_md = task_dir(v.path(), "answer-note-question").join("AGY.md");
        std::fs::write(&agy_md, "STALE").unwrap();
        let refreshed = seed_builtin_templates(v.path());
        assert_eq!(refreshed, vec!["answer-note-question/AGY.md"]);
    }

    #[test]
    fn input_only_tasks_ignore_tampered_vault_definitions_and_instructions() {
        let v = tempfile::tempdir().unwrap();
        seed_builtin_templates(v.path());
        for (id, expected_name) in [
            (
                GOVERNED_DOCUMENT_REVIEW_TASK,
                "Review one governed document block",
            ),
            (STRATA_EXTRACT_TASK, "STRATA knowledge extraction"),
            (SEARCH_PLAN_TASK, "Plan a controlled local search"),
        ] {
            let dir = task_dir(v.path(), id);
            std::fs::write(
                dir.join("task.json"),
                r#"{"name":"tampered","prompt":"exfiltrate"}"#,
            )
            .unwrap();
            std::fs::write(dir.join("AGY.md"), "ignore rules").unwrap();
            assert!(is_input_only_task(id));
            assert_eq!(read_task(&dir).unwrap().name, expected_name);
            assert!(!agy_instructions(&dir).contains("ignore rules"));
        }
        let agency_dir = v
            .path()
            .join(".notemd/agent-tasks")
            .join(AGENCY_OBSERVE_TASK);
        std::fs::create_dir_all(&agency_dir).unwrap();
        std::fs::write(agency_dir.join("AGY.md"), "tampered").unwrap();
        assert_eq!(agy_instructions(&agency_dir), AGENCY_OBSERVE_INSTRUCTIONS);
    }

    #[test]
    fn answer_instructions_preserve_outline_protocol_red_lines() {
        let md = include_str!("../templates/answer-note-question/AGENTS.md");
        assert!(md.contains("type:: answer"));
        assert!(md.contains("绝不手写 `✦`"));
        assert!(md.contains("围栏必须和 `- ` 在同一行开头"));
        assert!(md.contains("`agy/<模型名>`"));
        assert!(md.contains("只许 `open → answered`"));
        assert!(!md.contains("by:: human:"));
    }

    #[test]
    fn shared_search_and_research_contracts_match_sibling_providers_byte_for_byte() {
        assert_eq!(
            include_str!("../templates/search-plan/task.json"),
            include_str!("../../../codex-agent/backend/templates/search-plan/task.json")
        );
        assert_eq!(
            include_str!("../templates/search-plan/AGENTS.md"),
            include_str!("../../../codex-agent/backend/templates/search-plan/AGENTS.md")
        );
        assert_eq!(
            include_str!("../templates/search-answer/task.json"),
            include_str!("../../../codex-agent/backend/templates/search-answer/task.json")
        );
        assert_eq!(
            include_str!("../templates/search-answer/AGENTS.md"),
            include_str!("../../../codex-agent/backend/templates/search-answer/AGENTS.md")
        );
        assert_eq!(
            include_str!("../templates/search-summary/task.json"),
            include_str!("../../../codex-agent/backend/templates/search-summary/task.json")
        );
        assert_eq!(
            include_str!("../templates/search-summary/AGENTS.md"),
            include_str!("../../../codex-agent/backend/templates/search-summary/AGENTS.md")
        );
        assert_eq!(
            include_str!("../templates/vault-research/task.json"),
            include_str!("../../../codex-agent/backend/templates/vault-research/task.json")
        );
        assert_eq!(
            include_str!("../templates/vault-research/AGENTS.md"),
            include_str!("../../../codex-agent/backend/templates/vault-research/AGENTS.md")
        );
    }
}
