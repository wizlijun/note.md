//! Shared task sandbox policy (`policy.json`), aligned across note.md agents.
//!
//! `permission_mode` drives how `agy` is invoked (`read-only`,
//! `workspace-write`, or `danger-full-access`). `on_permission_request` is kept
//! in the shared schema so one task directory works identically across AGY,
//! Codex, and DeepSeek agents.
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionMode {
    /// Reads only. All `write_file(*)` and unapproved shell commands are denied.
    ReadOnly,
    /// Writes confined to the active workspace (or scoped target paths).
    #[default]
    WorkspaceWrite,
    /// Auto-approves all tools (`--dangerously-skip-permissions`). Opt-in only.
    DangerFullAccess,
}

impl PermissionMode {
    pub fn as_str(self) -> &'static str {
        match self {
            PermissionMode::ReadOnly => "read-only",
            PermissionMode::WorkspaceWrite => "workspace-write",
            PermissionMode::DangerFullAccess => "danger-full-access",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum OnRequest {
    Allow,
    #[default]
    Reject,
    Ask,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Policy {
    pub permission_mode: PermissionMode,
    pub on_permission_request: OnRequest,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub rationale: String,
}

impl Policy {
    /// Read `<task_dir>/policy.json`. Missing file yields conservative defaults;
    /// malformed JSON or unknown fields fail closed.
    pub fn load(task_dir: &Path) -> Result<Policy, String> {
        let p = task_dir.join("policy.json");
        let Ok(body) = std::fs::read_to_string(&p) else {
            return Ok(Policy::default());
        };
        serde_json::from_str(&body)
            .map_err(|e| format!("{} is not a valid policy: {e}", p.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(dir: &Path, body: &str) {
        std::fs::write(dir.join("policy.json"), body).unwrap();
    }

    #[test]
    fn missing_policy_uses_conservative_defaults() {
        let d = tempfile::tempdir().unwrap();
        let p = Policy::load(d.path()).unwrap();
        assert_eq!(p.permission_mode, PermissionMode::WorkspaceWrite);
        assert_eq!(p.on_permission_request, OnRequest::Reject);
    }

    #[test]
    fn parses_all_modes_and_rationale() {
        let d = tempfile::tempdir().unwrap();
        write(
            d.path(),
            r#"{"permission_mode":"read-only","on_permission_request":"ask","rationale":"只读检查"}"#,
        );
        let p = Policy::load(d.path()).unwrap();
        assert_eq!(p.permission_mode, PermissionMode::ReadOnly);
        assert_eq!(p.on_permission_request, OnRequest::Ask);
        assert_eq!(p.rationale, "只读检查");
        assert_eq!(p.permission_mode.as_str(), "read-only");
    }

    #[test]
    fn malformed_or_misspelled_policy_fails_closed() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), "{broken");
        assert!(Policy::load(d.path()).is_err());

        write(d.path(), r#"{"permision_mode":"read-only"}"#);
        assert!(Policy::load(d.path()).is_err());

        write(d.path(), r#"{"permission_mode":"turbo"}"#);
        assert!(Policy::load(d.path()).is_err());
    }
}
