//! Build `agy` headless invocations and single-line `stream-json` stdin frames.
//!
//! Prompts are ALWAYS delivered on `stdin` as a `{"event":"user",...}` NDJSON
//! line rather than `-p <prompt>`: large packets cannot hit `ARG_MAX`, and
//! private Vault excerpts never appear in `ps` argument listings.
use crate::policy::PermissionMode;
use serde_json::json;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunKind {
    Vault(PermissionMode),
    Scoped(PermissionMode),
    InputOnly,
    StrictReadonly { timeout_seconds: u64 },
    Research { timeout_seconds: Option<u64> },
}

pub fn build(model: Option<&str>, settings_path: &Path, kind: RunKind) -> Vec<String> {
    let mut out = vec![
        "--input-format".to_string(),
        "stream-json".to_string(),
        "--output-format".to_string(),
        "stream-json".to_string(),
    ];

    match kind {
        RunKind::Vault(PermissionMode::DangerFullAccess)
        | RunKind::Scoped(PermissionMode::DangerFullAccess) => {
            out.push("--dangerously-skip-permissions".into());
        }
        RunKind::Vault(PermissionMode::WorkspaceWrite)
        | RunKind::Scoped(PermissionMode::WorkspaceWrite) => {
            out.extend(["--mode".into(), "accept-edits".into(), "--sandbox".into()]);
        }
        RunKind::Vault(PermissionMode::ReadOnly) | RunKind::Scoped(PermissionMode::ReadOnly) => {
            out.push("--sandbox".into());
        }
        RunKind::InputOnly => {
            out.extend(["--disable-slash-commands".into(), "--sandbox".into()]);
        }
        RunKind::StrictReadonly { timeout_seconds } => {
            out.extend([
                "--disable-slash-commands".into(),
                "--sandbox".into(),
                "--print-timeout".into(),
                format!("{}s", timeout_seconds.max(1)),
            ]);
        }
        RunKind::Research { timeout_seconds } => {
            out.extend(["--disable-slash-commands".into(), "--sandbox".into()]);
            if let Some(secs) = timeout_seconds {
                out.extend(["--print-timeout".into(), format!("{}s", secs.max(1))]);
            }
        }
    }

    out.extend([
        "--settings".into(),
        settings_path.to_string_lossy().into_owned(),
    ]);

    if let Some(m) = model.map(str::trim).filter(|m| !m.is_empty()) {
        out.extend(["--model".into(), m.to_string()]);
    }
    out
}

/// Encode a single user prompt as an NDJSON line for `--input-format stream-json`.
pub fn encode_user_message(prompt: &str) -> String {
    let mut line = serde_json::to_string(&json!({
        "event": "user",
        "message": {
            "content": prompt
        }
    }))
    .expect("json serialization of string cannot fail");
    line.push('\n');
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_stream_json_argv_without_leaking_prompt_into_args() {
        let args = build(
            Some("gemini-3.8-flash-medium"),
            Path::new("/runs/r1/settings.json"),
            RunKind::Vault(PermissionMode::WorkspaceWrite),
        );
        assert_eq!(
            args,
            vec![
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--mode",
                "accept-edits",
                "--sandbox",
                "--settings",
                "/runs/r1/settings.json",
                "--model",
                "gemini-3.8-flash-medium",
            ]
        );
    }

    #[test]
    fn omits_model_flag_when_unset_or_blank() {
        let a = build(None, Path::new("/s.json"), RunKind::InputOnly);
        let b = build(Some("   "), Path::new("/s.json"), RunKind::InputOnly);
        assert!(!a.iter().any(|x| x == "--model"));
        assert!(!b.iter().any(|x| x == "--model"));
    }

    #[test]
    fn strict_and_research_include_disable_slash_commands_and_timeout() {
        let strict = build(
            Some("gemini-3.8-flash-medium"),
            Path::new("/s.json"),
            RunKind::StrictReadonly {
                timeout_seconds: 120,
            },
        );
        assert!(strict.iter().any(|x| x == "--disable-slash-commands"));
        assert!(strict.iter().any(|x| x == "--sandbox"));
        assert!(strict.windows(2).any(|w| w == ["--print-timeout", "120s"]));

        let danger = build(
            None,
            Path::new("/s.json"),
            RunKind::Vault(PermissionMode::DangerFullAccess),
        );
        assert!(danger.iter().any(|x| x == "--dangerously-skip-permissions"));
        assert!(!danger.iter().any(|x| x == "--sandbox"));
    }

    #[test]
    fn encodes_single_line_ndjson_user_envelope() {
        let line = encode_user_message("line 1\nline 2");
        assert!(line.ends_with('\n'));
        assert_eq!(line.lines().count(), 1);
        let parsed: serde_json::Value = serde_json::from_str(line.trim()).unwrap();
        assert_eq!(parsed["event"], "user");
        assert_eq!(parsed["message"]["content"], "line 1\nline 2");
    }
}
