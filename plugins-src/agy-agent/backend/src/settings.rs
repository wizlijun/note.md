//! Materialize per-run `--settings <path>` files for `agy`.
//!
//! `agy --settings` applies to the current CLI process only and never writes to
//! `~/.gemini/antigravity-cli/settings.json`. P0 probes against `agy 1.5.20`
//! established two critical invariants enforced here:
//! 1. `allowNonWorkspaceAccess` MUST stay `false` in every confined mode:
//!    setting it to `true` opens read access across the entire disk, whereas
//!    keeping it `false` blocks all non-workspace files EXCEPT paths explicitly
//!    listed under `permissions.allow`.
//! 2. `agy` canonicalizes (`realpath`) target paths before matching permission
//!    rules (e.g. `/tmp/...` → `/private/tmp/...`), so every path rule resolves
//!    existing symlinks up to the nearest existing ancestor.
use crate::policy::PermissionMode;
use agent_run_core::mirror::{self, MirrorMeta};
use agent_run_core::scope::Scope;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Resolve symlinks on the longest existing prefix of `path` so rules for not-
/// yet-created deliverables (e.g. `<vault>/answers/new.md`) still match `agy`'s
/// canonicalized path checks on macOS (`/tmp` → `/private/tmp`, `/var` → `/private/var`).
pub fn canonical_target(path: &Path) -> PathBuf {
    if let Ok(canon) = path.canonicalize() {
        return canon;
    }
    let mut tail = Vec::new();
    let mut cur = path;
    while let Some(name) = cur.file_name() {
        tail.push(name.to_os_string());
        let Some(parent) = cur.parent() else {
            break;
        };
        if let Ok(canon_parent) = parent.canonicalize() {
            let mut out = canon_parent;
            for part in tail.into_iter().rev() {
                out.push(part);
            }
            return out;
        }
        cur = parent;
    }
    path.to_path_buf()
}

fn push_unique(vec: &mut Vec<String>, rule: String) {
    if !vec.contains(&rule) {
        vec.push(rule);
    }
}

fn push_path_rule(vec: &mut Vec<String>, action: &str, path: &Path) {
    let canon = canonical_target(path);
    push_unique(vec, format!("{action}({})", canon.display()));
    if canon != path {
        push_unique(vec, format!("{action}({})", path.display()));
    }
}

/// Complete tool lockout for `input_only` and `strict_readonly` packet tasks.
pub fn build_input_only() -> Value {
    json!({
        "agentMode": "",
        "toolPermission": "strict",
        "enableTerminalSandbox": true,
        "allowNonWorkspaceAccess": false,
        "artifactReviewPolicy": "always-proceed",
        "disableSlashCommands": true,
        "notifications": false,
        "permissions": {
            "allow": [],
            "deny": [
                "read_file(*)",
                "write_file(*)",
                "command(*)",
                "unsandboxed(*)",
                "read_url(*)",
                "execute_url(*)",
                "mcp(*)"
            ]
        }
    })
}

/// Bounded read-only retrieval for `next-task-kickoff-v3` (`live_web = true`)
/// and `vault-research` (`live_web = false`, allows `notemd memory context`).
pub fn build_research(vault: &Path, live_web: bool) -> Value {
    let mut allow = Vec::new();
    push_path_rule(&mut allow, "read_file", vault);
    push_unique(&mut allow, "command(notemd search)".into());
    if !live_web {
        push_unique(&mut allow, "command(notemd memory context)".into());
    } else {
        push_unique(&mut allow, "read_url(*)".into());
    }

    let mut deny = vec![
        "write_file(*)".to_string(),
        "execute_url(*)".to_string(),
        "mcp(*)".to_string(),
    ];
    if !live_web {
        deny.push("read_url(*)".into());
    }

    json!({
        "agentMode": "",
        "toolPermission": "request-review",
        "enableTerminalSandbox": true,
        "allowNonWorkspaceAccess": false,
        "artifactReviewPolicy": "always-proceed",
        "disableSlashCommands": true,
        "notifications": false,
        "permissions": {
            "allow": allow,
            "deny": deny
        }
    })
}

/// Narrow single-note or single-book policy run inside an empty `TempDir` so
/// the Vault itself sits outside the default workspace auto-allow.
pub fn build_scoped(
    mode: PermissionMode,
    vault: &Path,
    task_dir: &Path,
    scope: &Scope,
    deliverable: Option<&Path>,
    note_is_readonly_source: bool,
) -> Value {
    if mode == PermissionMode::DangerFullAccess {
        return json!({
            "artifactReviewPolicy": "always-proceed",
            "notifications": false
        });
    }

    let mut allow = Vec::new();
    let mut deny = Vec::new();

    // Global Vault conventions and task-own instruction files remain readable.
    push_path_rule(&mut allow, "read_file", &vault.join("AGENTS.md"));
    push_path_rule(&mut allow, "read_file", task_dir);
    push_path_rule(&mut allow, "read_file", &scope.note);
    push_path_rule(&mut allow, "read_file", &scope.source);
    push_path_rule(&mut allow, "read_file", &scope.source_dir);

    if mode == PermissionMode::ReadOnly {
        deny.extend([
            "write_file(*)".into(),
            "command(*)".into(),
            "unsandboxed(*)".into(),
        ]);
        return json!({
            "agentMode": "",
            "toolPermission": "request-review",
            "enableTerminalSandbox": true,
            "allowNonWorkspaceAccess": false,
            "artifactReviewPolicy": "always-proceed",
            "notifications": false,
            "permissions": {
                "allow": allow,
                "deny": deny
            }
        });
    }

    if note_is_readonly_source {
        // e.g. `ai-read-ebook`: `scope.note` IS the imported `book.md` and must
        // never be modified; only `deliverable` may be written.
        push_path_rule(&mut deny, "write_file", &scope.note);
    } else {
        push_path_rule(&mut allow, "write_file", &scope.note);
        push_path_rule(&mut allow, "write_file", &vault.join("answers"));
        push_path_rule(&mut allow, "write_file", &task_dir.join("output"));
    }

    if let Some(out) = deliverable {
        push_path_rule(&mut allow, "write_file", out);
    }

    if scope.source != scope.note {
        push_path_rule(&mut deny, "write_file", &scope.source);
    }
    let canon_vault = canonical_target(vault);
    let canon_src_dir = canonical_target(&scope.source_dir);
    if !canon_src_dir.starts_with(&canon_vault) {
        push_path_rule(&mut deny, "write_file", &scope.source_dir);
    }

    deny.extend([
        "command(*)".into(),
        "unsandboxed(*)".into(),
        "write_file(.env)".into(),
    ]);

    json!({
        "agentMode": "accept-edits",
        "toolPermission": "request-review",
        "enableTerminalSandbox": true,
        "allowNonWorkspaceAccess": false,
        "artifactReviewPolicy": "always-proceed",
        "notifications": false,
        "permissions": {
            "allow": allow,
            "deny": deny
        }
    })
}

/// Whole-vault run launched with `cwd = <vault>`.
pub fn build_vault(mode: PermissionMode, vault: &Path, metas: &[MirrorMeta]) -> Value {
    match mode {
        PermissionMode::DangerFullAccess => json!({
            "artifactReviewPolicy": "always-proceed",
            "notifications": false
        }),
        PermissionMode::ReadOnly => {
            let mut allow = Vec::new();
            for dir in mirror::local_source_dirs(metas) {
                push_path_rule(&mut allow, "read_file", &dir);
            }
            json!({
                "agentMode": "",
                "toolPermission": "request-review",
                "enableTerminalSandbox": true,
                "allowNonWorkspaceAccess": false,
                "artifactReviewPolicy": "always-proceed",
                "notifications": false,
                "permissions": {
                    "allow": allow,
                    "deny": [
                        "write_file(*)"
                    ]
                }
            })
        }
        PermissionMode::WorkspaceWrite => {
            let mut allow = Vec::new();
            let mut deny = Vec::new();
            for dir in mirror::local_source_dirs(metas) {
                push_path_rule(&mut allow, "read_file", &dir);
                push_path_rule(&mut deny, "write_file", &dir);
            }
            push_path_rule(&mut deny, "write_file", &vault.join(".git"));
            push_path_rule(&mut deny, "write_file", &vault.join(".env"));
            deny.push("write_file(.git/)".into());
            deny.push("write_file(.env)".into());
            json!({
                "agentMode": "accept-edits",
                "toolPermission": "proceed-in-sandbox",
                "enableTerminalSandbox": true,
                "allowNonWorkspaceAccess": false,
                "artifactReviewPolicy": "always-proceed",
                "notifications": false,
                "permissions": {
                    "allow": allow,
                    "deny": deny
                }
            })
        }
    }
}

pub fn write_private(dst: &Path, settings: &Value) -> std::io::Result<()> {
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let body = serde_json::to_string_pretty(settings)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    std::fs::write(dst, body)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(mirror: &str, source: &str) -> MirrorMeta {
        serde_json::from_value(json!({
            "mirror": mirror, "deviceId": "d", "deviceName": "n",
            "source": source, "syncedAt": 1, "checksum": "sha256:x",
        }))
        .unwrap()
    }

    #[test]
    fn input_only_locks_out_every_tool_namespace_and_non_workspace_access() {
        let s = build_input_only();
        assert_eq!(s["toolPermission"], "strict");
        assert_eq!(s["allowNonWorkspaceAccess"], false);
        assert_eq!(s["disableSlashCommands"], true);
        let deny = s["permissions"]["deny"].as_array().unwrap();
        for expected in [
            "read_file(*)",
            "write_file(*)",
            "command(*)",
            "unsandboxed(*)",
            "read_url(*)",
            "execute_url(*)",
            "mcp(*)",
        ] {
            assert!(deny.contains(&json!(expected)), "missing {expected}");
        }
    }

    #[test]
    fn scoped_note_grants_note_and_answers_while_denying_source_writes() {
        let v = tempfile::tempdir().unwrap();
        let docs = v.path().join("docs");
        std::fs::create_dir_all(&docs).unwrap();
        let src = docs.join("a.md");
        let note = docs.join("a.note.md");
        std::fs::write(&src, "# doc").unwrap();
        std::fs::write(&note, "- question").unwrap();

        let scope = Scope::for_note(v.path(), &note, &[]);
        let s = build_scoped(
            PermissionMode::WorkspaceWrite,
            v.path(),
            &v.path().join(".notemd/agent-tasks/answer-note-question"),
            &scope,
            None,
            false,
        );
        assert_eq!(s["allowNonWorkspaceAccess"], false);
        let allow: Vec<String> = serde_json::from_value(s["permissions"]["allow"].clone()).unwrap();
        let deny: Vec<String> = serde_json::from_value(s["permissions"]["deny"].clone()).unwrap();
        let canon_note = note.canonicalize().unwrap();
        let canon_src = src.canonicalize().unwrap();
        assert!(allow.contains(&format!("write_file({})", canon_note.display())));
        assert!(deny.contains(&format!("write_file({})", canon_src.display())));
        // Same-directory source_dir inside the vault must NOT be write-denied as
        // a whole directory, or `Deny > Allow` would block writing `a.note.md`.
        let canon_docs = docs.canonicalize().unwrap();
        assert!(!deny.contains(&format!("write_file({})", canon_docs.display())));
    }

    #[test]
    fn scoped_ebook_read_keeps_book_readonly_and_allows_only_summary_deliverable() {
        let v = tempfile::tempdir().unwrap();
        let book_dir = v.path().join("books/deep-work");
        std::fs::create_dir_all(&book_dir).unwrap();
        let book = book_dir.join("book.md");
        std::fs::write(&book, "# book").unwrap();
        let summary = book_dir.join("2026-11-30-summary.md");

        let scope = Scope::for_note(v.path(), &book, &[]);
        let s = build_scoped(
            PermissionMode::WorkspaceWrite,
            v.path(),
            &v.path().join(".notemd/agent-tasks/ai-read-ebook"),
            &scope,
            Some(&summary),
            true,
        );
        let allow: Vec<String> = serde_json::from_value(s["permissions"]["allow"].clone()).unwrap();
        let deny: Vec<String> = serde_json::from_value(s["permissions"]["deny"].clone()).unwrap();
        let canon_book = book.canonicalize().unwrap();
        let canon_summary = canonical_target(&summary);
        assert!(deny.contains(&format!("write_file({})", canon_book.display())));
        assert!(!allow.contains(&format!("write_file({})", canon_book.display())));
        assert!(allow.contains(&format!("write_file({})", canon_summary.display())));
    }

    #[test]
    fn scoped_readonly_task_denies_all_writes_and_confines_reads_to_target_inventory() {
        let v = tempfile::tempdir().unwrap();
        let inv_dir = v.path().join(".notemd/ebook-import/topic-design");
        std::fs::create_dir_all(&inv_dir).unwrap();
        let inv = inv_dir.join("inventory.yml");
        std::fs::write(&inv, "schema_version: 1\n").unwrap();

        let scope = Scope::for_note(v.path(), &inv, &[]);
        let s = build_scoped(
            PermissionMode::ReadOnly,
            v.path(),
            &v.path()
                .join(".notemd/agent-tasks/organize-ebook-topics-v4"),
            &scope,
            None,
            false,
        );
        assert_eq!(s["agentMode"], "");
        assert_eq!(s["allowNonWorkspaceAccess"], false);
        let allow: Vec<String> = serde_json::from_value(s["permissions"]["allow"].clone()).unwrap();
        let deny: Vec<String> = serde_json::from_value(s["permissions"]["deny"].clone()).unwrap();
        assert!(!allow.iter().any(|r| r.starts_with("write_file(")));
        assert!(deny.contains(&"write_file(*)".to_string()));
        assert!(deny.contains(&"command(*)".to_string()));
    }

    #[test]
    fn vault_workspace_write_allows_reading_local_mirrors_but_never_writing_them() {
        let v = tempfile::tempdir().unwrap();
        let ext = tempfile::tempdir().unwrap();
        let orig = ext.path().join("SPEC.md");
        std::fs::write(&orig, "# spec").unwrap();
        let metas = vec![
            meta("Sync/SPEC.md", &orig.to_string_lossy()),
            meta(
                "Sync/FOREIGN.md",
                "/Users/nonexistent-other-device/FOREIGN.md",
            ),
        ];
        let s = build_vault(PermissionMode::WorkspaceWrite, v.path(), &metas);
        let allow: Vec<String> = serde_json::from_value(s["permissions"]["allow"].clone()).unwrap();
        let deny: Vec<String> = serde_json::from_value(s["permissions"]["deny"].clone()).unwrap();
        let canon_ext = ext.path().canonicalize().unwrap();
        assert!(allow.contains(&format!("read_file({})", canon_ext.display())));
        assert!(deny.contains(&format!("write_file({})", canon_ext.display())));
        assert!(!allow.iter().any(|r| r.contains("nonexistent-other-device")));
    }

    #[test]
    fn research_settings_distinguish_kickoff_web_from_offline_vault_research() {
        let v = tempfile::tempdir().unwrap();
        let kickoff = build_research(v.path(), true);
        let k_allow: Vec<String> =
            serde_json::from_value(kickoff["permissions"]["allow"].clone()).unwrap();
        let k_deny: Vec<String> =
            serde_json::from_value(kickoff["permissions"]["deny"].clone()).unwrap();
        assert!(k_allow.contains(&"command(notemd search)".to_string()));
        assert!(k_allow.contains(&"read_url(*)".to_string()));
        assert!(!k_allow.contains(&"command(notemd memory context)".to_string()));
        assert!(k_deny.contains(&"write_file(*)".to_string()));

        let vault_res = build_research(v.path(), false);
        let v_allow: Vec<String> =
            serde_json::from_value(vault_res["permissions"]["allow"].clone()).unwrap();
        let v_deny: Vec<String> =
            serde_json::from_value(vault_res["permissions"]["deny"].clone()).unwrap();
        assert!(v_allow.contains(&"command(notemd search)".to_string()));
        assert!(v_allow.contains(&"command(notemd memory context)".to_string()));
        assert!(v_deny.contains(&"read_url(*)".to_string()));
    }
}
