//! Locate Antigravity CLI (`agy`) and inspect its local configuration without
//! network calls or billed model probes.
use agent_run_core::discover as core;
use std::path::{Path, PathBuf};

pub const BIN: &str = "agy";

pub const NOT_FOUND: &str =
    "agy executable not found — install Antigravity CLI, or point NOTEMD_AGY_BIN at it";

pub fn candidates(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".local/bin").join(BIN),
        PathBuf::from("/opt/homebrew/bin").join(BIN),
        PathBuf::from("/usr/local/bin").join(BIN),
    ]
}

pub fn discover_with(
    explicit: Option<&str>,
    home: &Path,
    shell_lookup: impl Fn(&str) -> Option<PathBuf>,
    is_exec: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    core::discover_with(explicit, &candidates(home), || shell_lookup(BIN), &is_exec)
}

pub fn discover(explicit: Option<&str>) -> Option<PathBuf> {
    let home = std::env::var("HOME").map(PathBuf::from).unwrap_or_default();
    let explicit = explicit
        .map(str::to_string)
        .or_else(|| std::env::var("NOTEMD_AGY_BIN").ok());
    discover_with(
        explicit.as_deref(),
        &home,
        |bin| core::probe(bin).0,
        core::is_executable,
    )
}

pub fn runtime_path() -> String {
    core::runtime_path(BIN)
}

/// Path to `agy`'s user `settings.json`. Overridable in tests via
/// `NOTEMD_AGY_SETTINGS` so unit suites never read the developer's home config.
pub fn settings_path() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("NOTEMD_AGY_SETTINGS") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    let home = std::env::var("HOME").ok()?;
    (!home.is_empty()).then(|| PathBuf::from(home).join(".gemini/antigravity-cli/settings.json"))
}

/// A model resolved from a task pin or `agy`'s local `settings.json`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedModel {
    /// Exact value passed to `agy --model` (`agy` accepts both display labels
    /// saved by `/model` and canonical slugs).
    pub cli_arg: String,
    /// Canonical or sanitized ASCII slug used for display and OKF provenance.
    pub slug: String,
}

/// Known asymmetric display labels from `agy models` whose slugs cannot be
/// derived by simple lowercase-hyphenation alone.
fn known_label_slug(raw: &str) -> Option<&'static str> {
    match raw.trim() {
        "Orchestrator (Carbon)" => Some("gemini-pro-orchestrator"),
        "Orchestrator (Neon)" => Some("gemini-pro-orchestrator-neon"),
        "Orchestrator (Argon)" => Some("gemini-pro-orchestrator-argon"),
        "Claude Opus 5.5 (Low)" => Some("claude-opus-5-5-low"),
        "Claude Opus 5.5 (Medium)" => Some("claude-opus-5-5-medium"),
        "Claude Opus 5.5 (High)" => Some("claude-opus-5-5-high"),
        "Claude Sonnet 5.5 (Low)" => Some("claude-sonnet-5-5-low"),
        "Claude Sonnet 5.5 (Medium)" => Some("claude-sonnet-5-5-medium"),
        "Claude Sonnet 5.5 (High)" => Some("claude-sonnet-5-5-high"),
        _ => None,
    }
}

/// Convert any model label, slug, or custom URI into a YAML-safe OKF actor
/// token (`[a-z0-9._-]+`). For `gemini-api://.../models/<id>`, prefer the
/// trailing model segment when non-empty.
pub fn sanitize_actor_slug(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(known) = known_label_slug(trimmed) {
        return known.to_string();
    }
    let tail = trimmed
        .rsplit_once("/models/")
        .map(|(_, m)| m)
        .unwrap_or(trimmed);
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in tail.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() || lower == '.' || lower == '_' {
            out.push(lower);
            prev_dash = false;
        } else if (lower == '-' || ch.is_whitespace() || ch == '(' || ch == ')' || ch == '/')
            && !out.is_empty()
            && !prev_dash
        {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with(['-', '.', '_']) {
        out.pop();
    }
    out
}

/// Normalize an explicit model string (from `task.json`, invocation override,
/// or `settings.json`). Known display labels map to their canonical CLI slug so
/// both `--model` and `init.model` agree; future/custom labels pass `cli_arg`
/// verbatim while still producing a safe `slug`.
pub fn normalize_model(raw: &str) -> Option<ResolvedModel> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(known) = known_label_slug(trimmed) {
        return Some(ResolvedModel {
            cli_arg: known.to_string(),
            slug: known.to_string(),
        });
    }
    let slug = sanitize_actor_slug(trimmed);
    if slug.is_empty() {
        return None;
    }
    // Standard Gemini / GPT-OSS labels such as "Gemini 4 Carbon (High)" or
    // "Gemini 3.8 Flash (Medium)" slugify identically to `agy models` slugs.
    let cli_arg = if !trimmed.contains("://")
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '(' | ')' | '-' | '.' | '_'))
    {
        // Keep exact `cli_arg` when already a slug, or pass the original label
        // which `agy --model` natively accepts for every account model.
        trimmed.to_string()
    } else {
        trimmed.to_string()
    };
    Some(ResolvedModel { cli_arg, slug })
}

/// Read the user's saved default model from `settings.json`, if any.
/// `agy` omits `"model"` when the user has never changed `/model`, in which
/// case `None` lets `agy` select the account's server-side default.
pub fn configured_model_at(path: &Path) -> Option<ResolvedModel> {
    let body = std::fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&body).ok()?;
    let raw = val.get("model")?.as_str()?;
    normalize_model(raw)
}

pub fn configured_model() -> Option<ResolvedModel> {
    configured_model_at(&settings_path()?)
}

/// Resolve the model for a run: an explicit task/invocation model wins over
/// `settings.json`; `None` means let `agy` choose its server default.
pub fn resolve_model_with(
    task_model: Option<&str>,
    settings_file: Option<&Path>,
) -> Option<ResolvedModel> {
    task_model
        .and_then(normalize_model)
        .or_else(|| settings_file.and_then(configured_model_at))
}

pub fn resolve_model(task_model: Option<&str>) -> Option<ResolvedModel> {
    resolve_model_with(task_model, settings_path().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: fn(&str) -> Option<PathBuf> = |_| None;

    #[test]
    fn explicit_then_shell_then_candidates() {
        let got = discover_with(
            Some("/custom/agy"),
            Path::new("/home/u"),
            |_| Some(PathBuf::from("/shell/agy")),
            |_| true,
        )
        .unwrap();
        assert_eq!(got, PathBuf::from("/custom/agy"));

        let got = discover_with(
            Some("/missing/agy"),
            Path::new("/home/u"),
            |_| Some(PathBuf::from("/shell/agy")),
            |p| p != Path::new("/missing/agy"),
        )
        .unwrap();
        assert_eq!(got, PathBuf::from("/shell/agy"));

        let home = Path::new("/home/u");
        let want = home.join(".local/bin/agy");
        let w = want.clone();
        let got = discover_with(None, home, NONE, move |p| p == w).unwrap();
        assert_eq!(got, want);
    }

    #[test]
    fn maps_display_labels_and_custom_uris_to_safe_actor_slugs() {
        assert_eq!(
            sanitize_actor_slug("Gemini 4 Carbon (High)"),
            "gemini-4-carbon-high"
        );
        assert_eq!(
            sanitize_actor_slug("Gemini 3.8 Flash (Medium)"),
            "gemini-3.8-flash-medium"
        );
        assert_eq!(
            sanitize_actor_slug("Orchestrator (Carbon)"),
            "gemini-pro-orchestrator"
        );
        assert_eq!(
            sanitize_actor_slug("Claude Sonnet 5.5 (High)"),
            "claude-sonnet-5-5-high"
        );
        assert_eq!(
            sanitize_actor_slug("GPT-OSS 120B (Medium)"),
            "gpt-oss-120b-medium"
        );
        assert_eq!(
            sanitize_actor_slug(
                "gemini-api://https://generativelanguage.googleapis.com/models/gemini-2.5-pro"
            ),
            "gemini-2.5-pro"
        );
    }

    #[test]
    fn reads_configured_model_from_settings_json_when_present() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("settings.json");
        std::fs::write(
            &p,
            r#"{"model":"Gemini 4 Carbon (High)","colorScheme":"dark"}"#,
        )
        .unwrap();
        let got = configured_model_at(&p).unwrap();
        assert_eq!(got.cli_arg, "Gemini 4 Carbon (High)");
        assert_eq!(got.slug, "gemini-4-carbon-high");

        std::fs::write(&p, r#"{"model":"Orchestrator (Neon)"}"#).unwrap();
        let orch = configured_model_at(&p).unwrap();
        assert_eq!(orch.cli_arg, "gemini-pro-orchestrator-neon");
        assert_eq!(orch.slug, "gemini-pro-orchestrator-neon");

        std::fs::write(&p, r#"{"model":""}"#).unwrap();
        assert_eq!(configured_model_at(&p), None);
    }

    #[test]
    fn task_model_overrides_settings_file() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("settings.json");
        std::fs::write(&p, r#"{"model":"Gemini 4 Carbon (High)"}"#).unwrap();
        let pinned = resolve_model_with(Some("gemini-3.8-flash-medium"), Some(&p)).unwrap();
        assert_eq!(pinned.cli_arg, "gemini-3.8-flash-medium");
        assert_eq!(pinned.slug, "gemini-3.8-flash-medium");

        let fallback = resolve_model_with(Some("   "), Some(&p)).unwrap();
        assert_eq!(fallback.slug, "gemini-4-carbon-high");
    }

    #[test]
    fn not_found_hint_names_agy_and_env_override() {
        assert!(NOT_FOUND.contains("Antigravity CLI"));
        assert!(NOT_FOUND.contains("NOTEMD_AGY_BIN"));
    }
}
