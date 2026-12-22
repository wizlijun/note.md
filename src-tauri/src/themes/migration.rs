//! First-launch migration and safe built-in theme upgrades: copy built-in
//! source CSS from app resources to the user themes directory when missing,
//! and upgrade existing copies only when they byte-match a known unmodified
//! shipped version (preserving any user customization).

use sha2::{Digest, Sha256};
use std::path::Path;

/// LF-normalized SHA-256 digests of previously shipped, unmodified built-in
/// theme files that are eligible for automatic upgrade when the app ships a
/// newer built-in version. Any user-edited file will fail this check and be
/// left untouched.
const LEGACY_UNMODIFIED_BUILT_IN_HASHES: &[(&str, &[&str])] = &[
    (
        "default",
        &[
            // v1.0.0 initial Typora-form built-in (Author: M↓, commit 4d33e9a4)
            "2f7eb1b181a09a32866bd54a57162e2fe3523de2a9aa385d61aa9571ef009b46",
            // v1.0.0 note.md rename (commit 4baa5863)
            "cd376910655ee52e1ec248a5fe5ae5b1e055a71d102a839a2d478d5327ab8754",
            // v1.0.0 extended monospace fallback stack (commit 640778d3)
            "625e454e75050b488f721571514b062df1b8e6a69dbd8f8d4f935c82cd28bdc3",
        ],
    ),
];

fn lf_sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\r' && i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
            i += 1;
            continue;
        }
        hasher.update(&bytes[i..i + 1]);
        i += 1;
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

fn is_known_legacy_builtin(id: &str, existing_bytes: &[u8]) -> bool {
    let Some((_, hashes)) = LEGACY_UNMODIFIED_BUILT_IN_HASHES.iter().find(|(k, _)| *k == id) else {
        return false;
    };
    let digest = lf_sha256_hex(existing_bytes);
    hashes.iter().any(|h| *h == digest)
}

/// Copies any built-in theme listed in `ids` from `res_dir` to `themes_dir`
/// when the destination file does not already exist. Returns the number of
/// files actually copied. Missing source files are logged and skipped (not
/// an error — the resource may have been excluded from a partial build).
///
/// Compilation of the copied files is the caller's responsibility (use
/// `theme_recompile_all` after migration to bring the .compiled cache in
/// sync).
pub fn copy_built_ins_if_missing(
    res_dir: &Path,
    themes_dir: &Path,
    ids: &[&str],
) -> Result<usize, String> {
    std::fs::create_dir_all(themes_dir).map_err(|e| e.to_string())?;
    let mut copied = 0usize;
    for id in ids {
        let src = res_dir.join(format!("{id}.css"));
        let dst = themes_dir.join(format!("{id}.css"));
        if dst.exists() { continue }
        if !src.exists() {
            eprintln!("[theme] built-in source missing: {:?}", src);
            continue;
        }
        std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        copied += 1;
    }
    Ok(copied)
}

/// Copies missing built-in themes and upgrades any existing built-in whose
/// content still matches a known unmodified legacy shipped version. Returns
/// the list of theme ids that were copied or upgraded. User-customized files
/// are never overwritten.
pub fn sync_built_ins(
    res_dir: &Path,
    themes_dir: &Path,
    ids: &[&str],
) -> Result<Vec<String>, String> {
    std::fs::create_dir_all(themes_dir).map_err(|e| e.to_string())?;
    let mut updated: Vec<String> = Vec::new();
    for id in ids {
        let src = res_dir.join(format!("{id}.css"));
        let dst = themes_dir.join(format!("{id}.css"));
        if !src.exists() {
            eprintln!("[theme] built-in source missing: {:?}", src);
            continue;
        }
        if !dst.exists() {
            std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
            updated.push((*id).to_string());
            continue;
        }
        let existing = std::fs::read(&dst).map_err(|e| e.to_string())?;
        if !is_known_legacy_builtin(id, &existing) {
            continue;
        }
        let bundled = std::fs::read(&src).map_err(|e| e.to_string())?;
        if existing == bundled {
            continue;
        }
        std::fs::write(&dst, &bundled).map_err(|e| e.to_string())?;
        updated.push((*id).to_string());
    }
    Ok(updated)
}

/// Like `copy_built_ins_if_missing` but overwrites existing files. Used by
/// the "Restore built-in themes" command.
pub fn force_copy_built_ins(
    res_dir: &Path,
    themes_dir: &Path,
    ids: &[&str],
) -> Result<usize, String> {
    std::fs::create_dir_all(themes_dir).map_err(|e| e.to_string())?;
    let mut copied = 0usize;
    for id in ids {
        let src = res_dir.join(format!("{id}.css"));
        let dst = themes_dir.join(format!("{id}.css"));
        if !src.exists() {
            eprintln!("[theme] built-in source missing: {:?}", src);
            continue;
        }
        std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        copied += 1;
    }
    Ok(copied)
}
