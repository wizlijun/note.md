#!/usr/bin/env bash
# Package + sign v2 plugins for the marketplace (子项目③ Task 5).
#
#   scripts/release-plugins.sh [--release] <plugin...>
#     plugin ∈ { md2pdf, roam-import, apple-notes, health-sync, meetings, agency, strata, habitat, conversation-dictionary, assistant-mail, pos-log,
#                decision-log, weekly-review, memory, claude-agent, codex-agent, deepseek-agent, agy-agent, ebook-import,
#                idea-spark, next, power-mode, trace-source, timeline, index-viewer, typst-reader,
#                knowledge-browser }   (add a case below)
#     --release  currently a no-op flag reserved for build-profile parity with
#                dev-install-plugin.sh; the release builds below are always
#                release-profile.
#
# For each plugin this script:
#   1. Builds its artifacts by REUSING the existing build scripts
#      (md2pdf → scripts/build-md2pdf-v2.sh dual-arch bins;
#       roam-import/meetings/claude-agent/codex-agent/deepseek-agent/ebook-import → dual-arch backend
#       crate + pnpm --filter <plugin> build → dist/).
#   2. Assembles the install-layout tree (manifest.json at root + bin/ and/or
#      ui/) in a temp staging dir, then ZIPs it into
#        dist-plugins/<id>/<version>/<arch>.notemdpkg
#      — one zip per arch for binary plugins, one universal.notemdpkg for
#      ui-only plugins. The ZIP format is REQUIRED: the Rust installer
#      (src-tauri/src/plugin_runtime/installer.rs) unpacks with the `zip` crate.
#   3. Detached-signs each package with minisign → <pkg>.minisig (sibling; the
#      client fetches the pkg URL + ".minisig").
#   4. Records the sha256 (shasum -a 256) — printed here; the index generator
#      (scripts/gen-plugin-index.mjs) recomputes it into index.json.
#   5. Drops a manifest.json copy next to the packages in
#      dist-plugins/<id>/<version>/ for gen-plugin-index.mjs to read.
#
# It DOES NOT upload. The tail prints the Cloudflare `cf` r2/kv commands as guidance.
#
# Signing key: env NOTEMD_PLUGIN_SIGNING_KEY (default ~/.tauri/notemd-plugins.key).
# Generate a keypair once with:
#     minisign -G -p notemd-plugins.pub -s ~/.tauri/notemd-plugins.key
# then paste the pub key line into PLUGIN_REGISTRY_PUBKEY in
#     src-tauri/src/plugin_runtime/market.rs
set -euo pipefail
cd "$(dirname "$0")/.."
REPO_ROOT="$PWD"

# ── args ──────────────────────────────────────────────────────────────────────
PLUGINS=()
for arg in "$@"; do
  case "$arg" in
    --release) : ;; # reserved; release builds are always release-profile
    md2pdf|roam-import|apple-notes|health-sync|meetings|agency|strata|habitat|conversation-dictionary|assistant-mail|pos-log|decision-log|weekly-review|memory|claude-agent|codex-agent|deepseek-agent|agy-agent|ebook-import|idea-spark|next|power-mode|quick-launch|sumi|trace-source|timeline|index-viewer|typst-reader|knowledge-browser) PLUGINS+=("$arg") ;;
    -h|--help)
      grep '^#' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown arg: $arg (expected --release | md2pdf | roam-import | apple-notes | health-sync | meetings | agency | strata | habitat | conversation-dictionary | assistant-mail | pos-log | decision-log | weekly-review | memory | claude-agent | codex-agent | deepseek-agent | agy-agent | ebook-import | idea-spark | next | power-mode | quick-launch | sumi | trace-source | timeline | index-viewer | typst-reader | knowledge-browser)" >&2; exit 2 ;;
  esac
done
if [[ ${#PLUGINS[@]} -eq 0 ]]; then
  echo "usage: scripts/release-plugins.sh [--release] <md2pdf|roam-import|apple-notes|health-sync|meetings|agency|strata|habitat|conversation-dictionary|assistant-mail|pos-log|decision-log|weekly-review|memory|claude-agent|codex-agent|deepseek-agent|agy-agent|ebook-import|idea-spark|next|power-mode|quick-launch|sumi|trace-source|timeline|index-viewer|typst-reader|knowledge-browser>..." >&2
  exit 2
fi

# ── minisign preflight ────────────────────────────────────────────────────────
if ! command -v minisign >/dev/null 2>&1; then
  echo "ERROR: minisign not found on PATH." >&2
  echo "  Install it (brew install minisign) — signing is mandatory, not skippable." >&2
  exit 3
fi

SIGNING_KEY="${NOTEMD_PLUGIN_SIGNING_KEY:-$HOME/.tauri/notemd-plugins.key}"
if [[ ! -f "$SIGNING_KEY" ]]; then
  cat >&2 <<EOF
ERROR: plugin signing key not found: $SIGNING_KEY
  Generate a keypair once:
      minisign -G -p notemd-plugins.pub -s ~/.tauri/notemd-plugins.key
  Then paste the public key line into PLUGIN_REGISTRY_PUBKEY in
      src-tauri/src/plugin_runtime/market.rs
  Override the key path with NOTEMD_PLUGIN_SIGNING_KEY=/path/to/key.
EOF
  exit 3
fi

OUT_ROOT="$REPO_ROOT/dist-plugins"

# minisign -S wants the key passphrase on stdin. An unencrypted throwaway/CI key
# has an empty passphrase — feed a blank line so the tool never blocks on a TTY.
# A real passphrase-protected key can be handled by the operator running this
# interactively (they'll be prompted) — detect that by whether stdin is a tty.
sign_pkg() {
  local pkg="$1"
  if [[ -t 0 ]]; then
    minisign -S -s "$SIGNING_KEY" -m "$pkg"
  else
    printf '\n' | minisign -S -s "$SIGNING_KEY" -m "$pkg"
  fi
}

# Read a field from a plugin manifest.v2.json via node (no jq dependency).
manifest_field() {
  local manifest="$1" field="$2"
  node -e "const m=require('$manifest');const v=m['$field'];process.stdout.write(v==null?'':String(v))"
}

# Number of entries in a manifest's `binary` map (0 for a ui-only plugin).
manifest_binary_count() {
  local manifest="$1"
  node -e "const m=require('$manifest');process.stdout.write(String(Object.keys(m.binary||{}).length))"
}

# ZIP a staging dir into a .notemdpkg. Runs from inside the stage so paths are
# stored relative (manifest.json / bin/… / ui/…), which is what the installer's
# traversal guard expects. -X drops extra attrs; -r recurses.
#
# GUARD: a manifest declaring `binary` must never ship as `universal`.
# `is_process_plugin()` (src-tauri/src/plugin_runtime/commands.rs) returns true
# for ANY non-empty binary map, so such a plugin gets a process and a lifecycle
# — and a universal package, which by construction carries no bin/, gives it a
# process that does not exist. The window then fails to open too. roam-import
# shipped exactly this shape until 2026-08-03; the mistake is silent at package
# time and only surfaces on a user's machine, so it is caught here instead.
zip_pkg() {
  local stage="$1" pkg="$2"
  if [[ "$(basename "$pkg")" == "universal.notemdpkg" ]]; then
    local bins; bins="$(manifest_binary_count "$stage/manifest.json")"
    if [[ "$bins" != "0" ]]; then
      echo "ERROR: $(basename "$(dirname "$(dirname "$pkg")")") declares $bins binary target(s)" >&2
      echo "  but is being packaged as universal.notemdpkg, which carries no bin/." >&2
      echo "  A manifest with a \`binary\` map is a PROCESS plugin — package it per" >&2
      echo "  triple (see release_native_ui / release_native_bin), not universal." >&2
      exit 4
    fi
  fi
  rm -f "$pkg"
  ( cd "$stage" && zip -q -X -r "$pkg" . )
}

# ── md2pdf: native, per-arch binaries ─────────────────────────────────────────
release_md2pdf() {
  local id="notemd.md2pdf"
  local manifest="$REPO_ROOT/plugins-src/md2pdf/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building dual-arch binaries (scripts/build-md2pdf-v2.sh)…"
  bash "$REPO_ROOT/scripts/build-md2pdf-v2.sh"

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  for triple in aarch64-apple-darwin x86_64-apple-darwin; do
    local stage; stage="$(mktemp -d)"
    trap 'rm -rf "$stage"' RETURN
    mkdir -p "$stage/bin"
    cp "$manifest" "$stage/manifest.json"
    cp "$REPO_ROOT/plugins-src/md2pdf/target/$triple/release/md2pdf"    "$stage/bin/md2pdf"
    cp "$REPO_ROOT/plugins-src/md2pdf/target/$triple/release/md2pdf-v2" "$stage/bin/md2pdf-v2"
    chmod +x "$stage/bin/md2pdf" "$stage/bin/md2pdf-v2"

    local pkg="$out_dir/$triple.notemdpkg"
    zip_pkg "$stage" "$pkg"
    sign_pkg "$pkg"
    local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
    echo "[$id] $triple.notemdpkg  sha256=$sha  → $pkg"
    rm -rf "$stage"; trap - RETURN
  done
}

# ── roam-import: native backend + ui, per-arch packages. It was ui-only until
# the Roam CLI daily sync (2026-08-03) gave it a backend; the manifest declares
# a `binary` for both Darwin triples now, and `is_process_plugin()` keys off
# exactly that — so a `universal` package here would install a process plugin
# with no process. The guard in zip_pkg makes that unshippable. ─────────────
release_roam_import() {
  release_native_ui "notemd.roam-import" "$REPO_ROOT/plugins-src/roam-import" \
    "notemd-roam-import" "roam-import-plugin"
}

release_meetings() {
  release_native_ui "notemd.meetings" "$REPO_ROOT/plugins-src/meetings" \
    "notemd-meetings" "meetings-plugin"
}

release_strata() {
  release_native_ui "notemd.strata" "$REPO_ROOT/plugins-src/strata" \
    "notemd-strata" "strata-plugin"
}

release_habitat() {
  release_native_ui "notemd.habitat" "$REPO_ROOT/plugins-src/habitat" \
    "notemd-habitat" "habitat-plugin"
}

release_agency() {
  release_native_ui "notemd.agency" "$REPO_ROOT/plugins-src/agency" \
    "notemd-agency" "agency-plugin"
}

release_apple_notes() {
  release_native_ui "notemd.apple-notes" "$REPO_ROOT/plugins-src/apple-notes" \
    "notemd-apple-notes" "apple-notes-plugin"
}

release_health_sync() {
  release_native_ui "notemd.health-sync" "$REPO_ROOT/plugins-src/health-sync" \
    "notemd-health-sync" "health-sync-plugin"
}

# ── decision-log: ui-only, single universal package ───────────────────────────
release_decision_log() {
  local id="notemd.decision-log"
  local src="$REPO_ROOT/plugins-src/decision-log"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter decision-log build)…"
  pnpm --filter decision-log build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── idea-spark: ui-only, single universal package (same shape as decision-log)
release_idea_spark() {
  local id="notemd.idea-spark"
  local src="$REPO_ROOT/plugins-src/idea-spark"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter idea-spark build)…"
  pnpm --filter idea-spark build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── Next: ui-only, single universal package ──────────────────────────────────
release_next() {
  local id="notemd.next"
  local src="$REPO_ROOT/plugins-src/next"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter next-plugin build)…"
  pnpm --filter next-plugin build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── power-mode: ui-only, single universal package (same shape as idea-spark)
release_power_mode() {
  local id="notemd.power-mode"
  local src="$REPO_ROOT/plugins-src/power-mode"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter power-mode build)…"
  pnpm --filter power-mode build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── quick-launch: ui-only, host-backed local launcher ───────────────────────
release_quick_launch() {
  local id="notemd.quick-launch"
  local src="$REPO_ROOT/plugins-src/quick-launch"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter quick-launch build)…"
  pnpm --filter quick-launch build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# Sumi is built in sumiwrite (SUMIWRITE_DIR, default ../sumiwrite) by its
# build-artifact.sh, which emits an unsigned stage/ plus checklist.json. A release
# requires that checkout to sit, clean, exactly on tag notemd-plugin-v<version>.
# macOS builds retain the Developer ID + Apple notarization gate; Linux ELF checks
# run inside build-artifact.sh. Both use the same mandatory minisign gate.
# SUMI_RELEASE_STOP_BEFORE_SIGN=1 stops right after the stage verifies (rehearsal).
release_sumi() {
  local id="notemd.sumi" sumiwrite="${SUMIWRITE_DIR:-$REPO_ROOT/../sumiwrite}"
  if [[ ! -d "$sumiwrite" ]]; then
    echo "需要 sumiwrite 检出,设置 SUMIWRITE_DIR (not found: $sumiwrite)" >&2; return 1
  fi
  sumiwrite="$(cd "$sumiwrite" && pwd)"
  local app="$sumiwrite/apps/notemd-plugin"
  local manifest="$app/manifest.v2.json" version source_commit plugin_commit tag triple
  if [[ ! -f "$manifest" ]]; then
    echo "需要 sumiwrite 检出,设置 SUMIWRITE_DIR (no apps/notemd-plugin in: $sumiwrite)" >&2; return 1
  fi
  version="$(manifest_field "$manifest" version)"
  tag="$(git -C "$sumiwrite" describe --exact-match --tags --match "notemd-plugin-v*" 2>/dev/null || true)"
  if [[ "$tag" != "notemd-plugin-v$version" ]]; then
    echo "Sumi release requires $sumiwrite checked out exactly at tag notemd-plugin-v$version (found: ${tag:-no tag})" >&2; return 1
  fi
  if [[ -n "$(git -C "$sumiwrite" status --porcelain)" ]]; then
    echo "Sumi release requires a clean sumiwrite checkout (git status --porcelain is not empty): $sumiwrite" >&2; return 1
  fi
  plugin_commit="$(git -C "$sumiwrite" rev-parse HEAD)"
  source_commit="$(git rev-parse HEAD)"
  export PATH="$HOME/.cargo/bin:$PATH"
  triple="${SUMI_RELEASE_TARGET:-aarch64-apple-darwin}"
  if [[ -z "${SUMI_RELEASE_TARGET:-}" && "$(uname -s)" == Linux ]]; then
    triple="$(rustc -vV | sed -n 's/^host: //p')"
  fi
  case "$triple" in aarch64-apple-darwin|x86_64-apple-darwin|x86_64-unknown-linux-gnu) ;; *) echo "Unsupported Sumi target" >&2; return 1 ;; esac
  if [[ "$triple" == *-apple-darwin ]]; then
    [[ "${APPLE_SIGNING_IDENTITY:-}" == "Developer ID Application:"* ]] || { echo "Sumi requires an explicit Developer ID Application identity" >&2; return 1; }
    [[ -n "${APPLE_TEAM_ID:-}" ]] || { echo "Sumi requires APPLE_TEAM_ID" >&2; return 1; }
    if [[ -z "${SUMI_NOTARY_PROFILE:-}" && ( -z "${APPLE_ID:-}" || -z "${APPLE_PASSWORD:-}" ) ]]; then
      echo "Sumi requires notary credentials or SUMI_NOTARY_PROFILE" >&2; return 1
    fi
  fi
  local work; work="$(mktemp -d)"
  trap 'rm -rf "$work"' RETURN
  # A failing build exits the script under set -e without firing the RETURN trap.
  bash "$app/scripts/build-artifact.sh" --target "$triple" --out "$work/artifact" || { rm -rf "$work"; return 1; }
  local stage="$work/artifact/stage" checklist="$work/artifact/checklist.json" listed field expect
  listed="$(manifest_field "$checklist" source_commit)"
  if [[ "$listed" != "$plugin_commit" ]]; then
    echo "Sumi checklist source_commit $listed differs from sumiwrite HEAD $plugin_commit" >&2; return 1
  fi
  # note.md is the receiving side: the checklist must describe this exact plugin, version and target.
  for field in plugin version target; do
    case "$field" in plugin) expect="$id" ;; version) expect="$version" ;; target) expect="$triple" ;; esac
    listed="$(manifest_field "$checklist" "$field")"
    if [[ "$listed" != "$expect" ]]; then
      echo "Sumi checklist $field '$listed' differs from expected '$expect'" >&2; return 1
    fi
  done
  python3 -I "$app/scripts/verify-stage.py" --verify-checklist "$checklist" --stage "$stage"
  if [[ "${SUMI_RELEASE_STOP_BEFORE_SIGN:-}" == 1 ]]; then
    echo "[$id] $triple stage verified from $tag ($plugin_commit); SUMI_RELEASE_STOP_BEFORE_SIGN=1, stopping before signing"
    rm -rf "$work"; trap - RETURN
    return 0
  fi
  local out_dir="$OUT_ROOT/$id/$version" native_dir="$OUT_ROOT/$id/$version/native-$triple"
  mkdir -p "$out_dir"
  # This helper persists the submission ID and resumes that same job; no
  # ambiguous retry ever submits a second archive automatically.
  if [[ "$triple" == *-apple-darwin ]]; then
    python3 scripts/sumi/native-release.py --sign-and-notarize --source "$source_commit" \
      --target "$triple" --binary "$stage/bin/notemd-sumi" --checklist "$checklist" --output-dir "$native_dir"
    cp "$native_dir/notemd-sumi" "$stage/bin/notemd-sumi"
    chmod +x "$stage/bin/notemd-sumi"
  fi
  local pkg="$out_dir/$triple.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  cp "$stage/manifest.json" "$out_dir/manifest.json"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] $triple.notemdpkg sha256=$sha (from $tag $plugin_commit)"
  if [[ "$triple" == *-apple-darwin ]]; then
    echo "Apple Accepted proof: $native_dir/receipt.json"
  fi
  rm -rf "$work"; trap - RETURN
}

# ── trace-source: ui-only, single universal package (same shape as idea-spark)
release_trace_source() {
  local id="notemd.trace-source"
  local src="$REPO_ROOT/plugins-src/trace-source"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter trace-source build)…"
  pnpm --filter trace-source build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── weekly-review: ui-only, single universal package (same shape as decision-log)
release_weekly_review() {
  local id="notemd.weekly-review"
  local src="$REPO_ROOT/plugins-src/weekly-review"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter weekly-review build)…"
  pnpm --filter weekly-review build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── timeline: ui-only, single universal package (same shape as decision-log)
release_timeline() {
  local id="notemd.timeline"
  local src="$REPO_ROOT/plugins-src/timeline"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter timeline build)…"
  pnpm --filter timeline build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── index-viewer: ui-only, single universal package (same shape as decision-log)
release_index_viewer() {
  local id="notemd.index-viewer"
  local src="$REPO_ROOT/plugins-src/index-viewer"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter index-viewer build)…"
  pnpm --filter index-viewer build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── knowledge-browser: ui-only, single universal package ─────────────────────
release_knowledge_browser() {
  local id="notemd.knowledge-browser"
  local src="$REPO_ROOT/plugins-src/knowledge-browser"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  echo "[$id] building UI bundle (pnpm --filter knowledge-browser build)…"
  pnpm --filter knowledge-browser build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp "$src/THIRD_PARTY_LICENSES.txt" "$stage/THIRD_PARTY_LICENSES.txt"
  cp -R "$src/dist/." "$stage/ui/"

  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# Memory: controlled USER/MEMORY review window; state transitions live in the
# host core so the CLI and window share one implementation.
release_memory() {
  local id="notemd.memory"
  local src="$REPO_ROOT/plugins-src/memory"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  pnpm --filter memory-plugin build
  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"

  local stage; stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/ui"
  cp "$manifest" "$stage/manifest.json"
  cp -R "$src/dist/." "$stage/ui/"
  local pkg="$out_dir/universal.notemdpkg"
  zip_pkg "$stage" "$pkg"
  sign_pkg "$pkg"
  local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
  echo "[$id] universal.notemdpkg  sha256=$sha  → $pkg"
  rm -rf "$stage"; trap - RETURN
}

# ── Native backend + UI, per-arch packages ─────────────────────
# Shared shape (mirrors scripts/dev-install-plugin.sh, but dual-arch release):
# backend crate built per triple (--manifest-path keeps cargo out of the
# workspace root), bins codesigned like build-md2pdf-v2.sh, one Vite UI bundle,
# then one zip per triple containing manifest.json + bin/<name> + ui/.
release_native_ui() {
  local id="$1" src="$2" bin_name="$3" pnpm_filter="$4" skill_src="${5:-}"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  export PATH="$HOME/.cargo/bin:$PATH"
  echo "[$id] building dual-arch backend ($bin_name)…"
  for triple in aarch64-apple-darwin x86_64-apple-darwin; do
    rustup target add "$triple" >/dev/null
    cargo build --release --locked --manifest-path "$src/backend/Cargo.toml" \
      --bin "$bin_name" --target "$triple"
  done

  local identity
  local signing_args=(--force --options runtime --timestamp)
  if [[ -f "$src/Entitlements.plist" ]]; then
    signing_args+=(--entitlements "$src/Entitlements.plist")
  fi
  identity=$(security find-identity -v -p codesigning \
    | awk -F\" '/Developer ID Application/ {print $2; exit}') || true
  if [[ -n "$identity" ]]; then
    echo "[$id] codesign with: $identity"
    for triple in aarch64-apple-darwin x86_64-apple-darwin; do
      codesign "${signing_args[@]}" --sign "$identity" \
        "$src/backend/target/$triple/release/$bin_name"
    done
  else
    echo "[$id] WARNING: no Developer ID Application identity — binaries left unsigned"
  fi

  echo "[$id] building UI bundle (pnpm --filter $pnpm_filter build)…"
  pnpm --filter "$pnpm_filter" build

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  for triple in aarch64-apple-darwin x86_64-apple-darwin; do
    local stage; stage="$(mktemp -d)"
    trap 'rm -rf "$stage"' RETURN
    mkdir -p "$stage/bin" "$stage/ui"
    cp "$manifest" "$stage/manifest.json"
    cp "$src/backend/target/$triple/release/$bin_name" "$stage/bin/$bin_name"
    chmod +x "$stage/bin/$bin_name"
    cp -R "$src/dist/." "$stage/ui/"
    if [[ -f "$src/THIRD_PARTY_LICENSES.txt" ]]; then
      cp "$src/THIRD_PARTY_LICENSES.txt" "$stage/"
    fi
    if [[ -n "$skill_src" ]]; then
      mkdir -p "$stage/skills"
      cp -R "$skill_src" "$stage/skills/"
      find "$stage/skills" -type d -name __pycache__ -prune -exec rm -rf {} +
      find "$stage/skills" -type f \( -name '*.pyc' -o -name '*.pyo' \) -delete
    fi

    local pkg="$out_dir/$triple.notemdpkg"
    zip_pkg "$stage" "$pkg"
    sign_pkg "$pkg"
    local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
    echo "[$id] $triple.notemdpkg  sha256=$sha  → $pkg"
    rm -rf "$stage"; trap - RETURN
  done
}

release_assistant_mail() {
  release_native_ui "notemd.assistant-mail" "$REPO_ROOT/plugins-src/assistant-mail" \
    "notemd-assistant-mail" "assistant-mail-plugin"
}

release_conversation_dictionary() {
  release_native_ui "notemd.conversation-dictionary" "$REPO_ROOT/plugins-src/conversation-dictionary" \
    "notemd-conversation-dictionary" "conversation-dictionary-plugin" \
    "$REPO_ROOT/skills/build-conversation-dictionary"
}

release_claude_agent() {
  release_native_ui "notemd.claude-agent" "$REPO_ROOT/plugins-src/claude-agent" \
    "notemd-claude-agent" "claude-agent"
}

release_codex_agent() {
  release_native_ui "notemd.codex-agent" "$REPO_ROOT/plugins-src/codex-agent" \
    "notemd-codex-agent" "codex-agent"
}

# deepseek-agent: an ACP client. Only the plugin binary ships -- the crate's
# second bin (`stub-acp`) is a test fixture and release_native_ui builds by
# --bin name, so it is never packaged.
release_deepseek_agent() {
  release_native_ui "notemd.deepseek-agent" "$REPO_ROOT/plugins-src/deepseek-agent" \
    "notemd-deepseek-agent" "deepseek-agent"
}

release_agy_agent() {
  release_native_ui "notemd.agy-agent" "$REPO_ROOT/plugins-src/agy-agent" \
    "notemd-agy-agent" "agy-agent"
}

# ── ebook-import: native backend + ui, per-arch packages. PDF rasterization
# uses macOS CoreGraphics (a system framework) -- no vendored dylib to fetch
# or bundle. ──────────────────────────────────────────────────────────────
release_ebook_import() {
  release_native_ui "notemd.ebook-import" "$REPO_ROOT/plugins-src/ebook-import" \
    "notemd-ebook-import" "ebook-import-plugin"
}

# ── typst-reader: native Typst renderer + read-only paged UI ─────────────────
release_typst_reader() {
  release_native_ui "notemd.typst-reader" "$REPO_ROOT/plugins-src/typst-reader" \
    "notemd-typst-reader" "typst-reader"
}

# ── pos-log: native backend only, per-arch packages (no ui/) ─────────────────
release_native_bin() {
  local id="$1" src="$2" bin_name="$3"
  local manifest="$src/manifest.v2.json"
  local version; version="$(manifest_field "$manifest" version)"
  echo "== $id @ $version =="

  export PATH="$HOME/.cargo/bin:$PATH"
  echo "[$id] building dual-arch backend ($bin_name)…"
  for triple in aarch64-apple-darwin x86_64-apple-darwin; do
    rustup target add "$triple" >/dev/null
    cargo build --release --manifest-path "$src/backend/Cargo.toml" \
      --bin "$bin_name" --target "$triple"
  done

  local identity
  identity=$(security find-identity -v -p codesigning \
    | awk -F\" '/Developer ID Application/ {print $2; exit}') || true
  if [[ -n "$identity" ]]; then
    echo "[$id] codesign with: $identity"
    for triple in aarch64-apple-darwin x86_64-apple-darwin; do
      codesign --force --options runtime --timestamp --sign "$identity" \
        "$src/backend/target/$triple/release/$bin_name"
    done
  else
    echo "[$id] WARNING: no Developer ID Application identity — binaries left unsigned"
  fi

  local out_dir="$OUT_ROOT/$id/$version"
  mkdir -p "$out_dir"
  cp "$manifest" "$out_dir/manifest.json"   # for gen-plugin-index.mjs

  for triple in aarch64-apple-darwin x86_64-apple-darwin; do
    local stage; stage="$(mktemp -d)"
    trap 'rm -rf "$stage"' RETURN
    mkdir -p "$stage/bin"
    cp "$manifest" "$stage/manifest.json"
    cp "$src/backend/target/$triple/release/$bin_name" "$stage/bin/$bin_name"
    chmod +x "$stage/bin/$bin_name"

    local pkg="$out_dir/$triple.notemdpkg"
    zip_pkg "$stage" "$pkg"
    sign_pkg "$pkg"
    local sha; sha="$(shasum -a 256 "$pkg" | awk '{print $1}')"
    echo "[$id] $triple.notemdpkg  sha256=$sha  → $pkg"
    rm -rf "$stage"; trap - RETURN
  done
}

release_pos_log() {
  release_native_bin "notemd.pos-log" "$REPO_ROOT/plugins-src/pos-log" "notemd-pos-log"
}

for plugin in "${PLUGINS[@]}"; do
  case "$plugin" in
    md2pdf)      release_md2pdf ;;
    roam-import) release_roam_import ;;
    apple-notes) release_apple_notes ;;
    health-sync) release_health_sync ;;
    meetings)    release_meetings ;;
    agency)      release_agency ;;
    strata)      release_strata ;;
    habitat)     release_habitat ;;
    conversation-dictionary) release_conversation_dictionary ;;
    assistant-mail) release_assistant_mail ;;
    pos-log)     release_pos_log ;;
    decision-log) release_decision_log ;;
    weekly-review) release_weekly_review ;;
    timeline) release_timeline ;;
    index-viewer) release_index_viewer ;;
    knowledge-browser) release_knowledge_browser ;;
    memory)      release_memory ;;
    claude-agent) release_claude_agent ;;
    codex-agent) release_codex_agent ;;
    deepseek-agent) release_deepseek_agent ;;
    agy-agent) release_agy_agent ;;
    ebook-import) release_ebook_import ;;
    typst-reader) release_typst_reader ;;
    idea-spark)  release_idea_spark ;;
    next)        release_next ;;
    power-mode)  release_power_mode ;;
    quick-launch) release_quick_launch ;;
    sumi) release_sumi ;;
    trace-source) release_trace_source ;;
  esac
done

echo
echo "── packages signed under dist-plugins/. NEXT (upload is a user step) ──────"
echo "  1) Regenerate the registry index:"
echo "       node scripts/gen-plugin-index.mjs"
echo "  2) Upload each package + its .minisig to R2 (per arch), e.g.:"
echo "       pnpm --dir plugins-registry exec cf r2 objects put <id>/<version>/<arch>.notemdpkg \\"
echo "         --bucket-name notemd-plugins --file dist-plugins/<id>/<version>/<arch>.notemdpkg \\"
echo "         --content-type application/octet-stream"
echo "       pnpm --dir plugins-registry exec cf r2 objects put <id>/<version>/<arch>.notemdpkg.minisig \\"
echo "         --bucket-name notemd-plugins --file dist-plugins/<id>/<version>/<arch>.notemdpkg.minisig \\"
echo "         --content-type application/octet-stream"
echo "  3) Publish the index to KV:"
echo "       pnpm --dir plugins-registry exec cf kv keys put index \\"
echo "         --namespace-id a9899694de9345ae961c11027815c897 --file dist-plugins/index.json"
