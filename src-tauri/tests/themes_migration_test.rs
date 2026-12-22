use notemd_lib::themes::compiler::compile_theme_css;
use notemd_lib::themes::header::parse_header;
use notemd_lib::themes::migration::{copy_built_ins_if_missing, sync_built_ins};
use std::fs;
use std::path::Path;
use tempfile::tempdir;

const LEGACY_DEFAULT_1_0_0: &str = r#"/*
 * Theme Name: Default
 * Author: note.md
 * Version: 1.0.0
 * Appearance: light
 * Description: GitHub-style sans-serif. Neutral and minimal. Auto-flips to dark via system colors.
 */

#write { line-height: 1.6; }

#write h1 { font-size: 2em;    font-weight: 700; margin: 1.2em 0 0.4em; }
#write h2 { font-size: 1.5em;  font-weight: 600; margin: 1.1em 0 0.4em; }
#write h3 { font-size: 1.25em; font-weight: 600; margin: 1em   0 0.3em; }
#write h4,
#write h5,
#write h6 { font-size: 1em; font-weight: 600; margin: 1em 0 0.3em; }

#write p { margin: 0.6em 0; }
#write a { color: #0969da; text-decoration: underline; }

#write blockquote {
  border-left: 3px solid color-mix(in srgb, CanvasText 30%, transparent);
  margin: 0.6em 0;
  padding: 0 12px;
  color: GrayText;
}

#write ul,
#write ol { padding-left: 1.6em; margin: 0.6em 0; }
#write li { margin: 0.2em 0; }

#write img { max-width: 100%; }

#write table { border-collapse: collapse; margin: 0.8em 0; }
#write th,
#write td {
  border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);
  padding: 6px 10px;
}
#write hr {
  border: 0;
  border-top: 1px solid color-mix(in srgb, CanvasText 20%, transparent);
  margin: 1em 0;
}

/* Inline code (not inside a pre). */
#write :not(pre) > code {
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'JetBrains Mono', 'CaskaydiaMono Nerd Font', 'DejaVu Sans Mono', monospace;
  font-size: 0.92em;
  padding: 1px 4px;
  background: color-mix(in srgb, CanvasText 8%, transparent);
  border-radius: 3px;
}
"#;

#[test]
fn copies_all_built_ins_when_themes_dir_empty() {
    let res = tempdir().unwrap();
    let themes = tempdir().unwrap();
    fs::write(res.path().join("default.css"), "/* d */").unwrap();
    fs::write(res.path().join("effie.css"), "/* e */").unwrap();
    let n = copy_built_ins_if_missing(res.path(), themes.path(), &["default", "effie"]).unwrap();
    assert_eq!(n, 2);
    assert!(themes.path().join("default.css").exists());
    assert!(themes.path().join("effie.css").exists());
}

#[test]
fn does_not_overwrite_existing() {
    let res = tempdir().unwrap();
    let themes = tempdir().unwrap();
    fs::write(res.path().join("default.css"), "/* new */").unwrap();
    fs::write(themes.path().join("default.css"), "/* user-edited */").unwrap();
    let n = copy_built_ins_if_missing(res.path(), themes.path(), &["default"]).unwrap();
    assert_eq!(n, 0);
    let body = fs::read_to_string(themes.path().join("default.css")).unwrap();
    assert_eq!(body, "/* user-edited */");
}

#[test]
fn missing_resource_is_warning_not_error() {
    let res = tempdir().unwrap();
    let themes = tempdir().unwrap();
    let n = copy_built_ins_if_missing(res.path(), themes.path(), &["default"]).unwrap();
    assert_eq!(n, 0);
    assert!(!themes.path().join("default.css").exists());
}

#[test]
fn sync_built_ins_upgrades_unmodified_legacy_default_and_handles_crlf() {
    let res = tempdir().unwrap();
    let themes = tempdir().unwrap();
    let shipped = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/themes/default.css")).unwrap();
    fs::write(res.path().join("default.css"), &shipped).unwrap();
    fs::write(themes.path().join("default.css"), LEGACY_DEFAULT_1_0_0.replace('\n', "\r\n")).unwrap();

    let updated = sync_built_ins(res.path(), themes.path(), &["default"]).unwrap();
    assert_eq!(updated, vec!["default".to_string()]);
    assert_eq!(fs::read_to_string(themes.path().join("default.css")).unwrap(), shipped);

    // Second run is a no-op once upgraded.
    let second = sync_built_ins(res.path(), themes.path(), &["default"]).unwrap();
    assert!(second.is_empty());
}

#[test]
fn sync_built_ins_preserves_user_customized_default() {
    let res = tempdir().unwrap();
    let themes = tempdir().unwrap();
    let shipped = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/themes/default.css")).unwrap();
    fs::write(res.path().join("default.css"), &shipped).unwrap();
    let customized = format!("{LEGACY_DEFAULT_1_0_0}\n/* custom tweak */\n");
    fs::write(themes.path().join("default.css"), &customized).unwrap();

    let updated = sync_built_ins(res.path(), themes.path(), &["default"]).unwrap();
    assert!(updated.is_empty());
    assert_eq!(fs::read_to_string(themes.path().join("default.css")).unwrap(), customized);
}

#[test]
fn shipped_default_theme_compiles_with_expected_typography() {
    let css = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/themes/default.css")).unwrap();
    let header = parse_header(&css);
    assert_eq!(header.version.as_deref(), Some("1.1.0"));

    let compiled = compile_theme_css(&css, "default", "").unwrap();
    assert!(compiled.contains("font-size: 16px"));
    assert!(compiled.contains("line-height: 1.7"));
    assert!(compiled.contains("line-height: 1.3"));
    assert!(compiled.contains("font-size: 14px"));
    assert!(compiled.contains("line-height: 1.55"));
}
