#!/usr/bin/env bash
# Dev-install a v2 plugin into the local app-data plugins root.
#
# Usage: scripts/dev-install-plugin.sh [--release] [md2pdf|roam-import|apple-notes|health-sync|meetings|agency|strata|habitat|conversation-dictionary|assistant-mail|cef|pos-log|decision-log|weekly-review|memory|claude-agent|codex-agent|deepseek-agent|agy-agent|ebook-import|typst-reader|idea-spark|next|power-mode|quick-launch|sumi|trace-source|timeline|index-viewer|knowledge-browser]
#   default plugin = md2pdf (preserves the original behavior).
#   --release      = build native plugin binaries in release mode
#                    (ignored for the pure-UI plugins).
#
# md2pdf      → builds the CURRENT-arch native binary (fast dev loop; use
#               scripts/build-md2pdf-v2.sh for dual-arch release binaries) and
#               installs bin/ + manifest.
# roam-import → builds the CURRENT-arch native backend crate
#               (plugins-src/roam-import/backend → notemd-roam-import; roam CLI
#               discovery/probe) AND the standalone Vite UI bundle
#               (plugins-src/roam-import → dist/), then installs bin/ + ui/ +
#               manifest.
# meetings     → builds the CURRENT-arch native backend crate
#               (plugins-src/meetings/backend → notemd-meetings) AND the
#               standalone Vite UI bundle, then installs bin/ + ui/ + manifest.
# pos-log     → builds the CURRENT-arch native backend crate
#               (plugins-src/pos-log/backend → notemd-pos-log; resident 30-min
#               location logger, no UI) and installs bin/ + manifest.
# claude-agent→ builds BOTH the CURRENT-arch native backend crate
#               (plugins-src/claude-agent/backend → notemd-claude-agent; the
#               headless runner plus its detached --runner mode) AND the
#               standalone Vite UI bundle, then installs bin/ + ui/ + manifest.
# codex-agent → builds BOTH the CURRENT-arch native backend crate
#               (plugins-src/codex-agent/backend → notemd-codex-agent) AND the
#               standalone Vite UI bundle, then installs bin/ + ui/ + manifest.
# ebook-import→ builds the CURRENT-arch native backend crate
#               (plugins-src/ebook-import/backend → notemd-ebook-import;
#               Calibre/HTMLZ/OCR pipeline + CLI, PDF rasterization via
#               macOS CoreGraphics -- no bundled dylib) AND the standalone
#               Vite UI bundle, then installs bin/ + ui/ + manifest.
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE=debug
PLUGIN=md2pdf
for arg in "$@"; do
  case "$arg" in
    --release) PROFILE=release ;;
    md2pdf|roam-import|apple-notes|health-sync|meetings|agency|strata|habitat|conversation-dictionary|assistant-mail|cef|pos-log|decision-log|weekly-review|memory|claude-agent|codex-agent|deepseek-agent|agy-agent|ebook-import|typst-reader|idea-spark|next|power-mode|quick-launch|sumi|trace-source|timeline|index-viewer|knowledge-browser) PLUGIN="$arg" ;;
    *) echo "unknown arg: $arg (expected --release | md2pdf | roam-import | apple-notes | health-sync | meetings | agency | strata | habitat | conversation-dictionary | assistant-mail | cef | pos-log | decision-log | weekly-review | memory | claude-agent | codex-agent | deepseek-agent | agy-agent | ebook-import | typst-reader | idea-spark | next | power-mode | quick-launch | sumi | trace-source | timeline | index-viewer | knowledge-browser)" >&2; exit 2 ;;
  esac
done

case "$(uname -s)" in
  Darwin) ROOT="$HOME/Library/Application Support/net.notemd.app/plugins" ;;
  Linux) ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/net.notemd.app/plugins" ;;
  *) echo "Unsupported development install platform" >&2; exit 2 ;;
esac

# Update state.json: mark <id>@<version> installed + enabled.
mark_installed() {
  local id="$1" version="$2"
  node -e "
const fs=require('fs');const p='$ROOT/state.json';
const s=fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):{installed:{}};
s.installed['$id']={version:'$version',enabled:true};
fs.writeFileSync(p,JSON.stringify(s,null,2)+'\n');
"
}

if [[ "$PLUGIN" == "md2pdf" ]]; then
  ( cd plugins-src/md2pdf && cargo build $([ "$PROFILE" = release ] && echo --release) --bins )
  VERSION=$(node -e "console.log(require('./plugins-src/md2pdf/manifest.v2.json').version)")
  DEST="$ROOT/notemd.md2pdf/$VERSION"
  mkdir -p "$DEST/bin"
  cp plugins-src/md2pdf/target/$PROFILE/md2pdf "$DEST/bin/"
  cp plugins-src/md2pdf/target/$PROFILE/md2pdf-v2 "$DEST/bin/"
  cp plugins-src/md2pdf/manifest.v2.json "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.md2pdf/current"
  mark_installed "notemd.md2pdf" "$VERSION"
  echo "✓ installed notemd.md2pdf@$VERSION ($PROFILE, $(uname -m)) → $DEST"

elif [[ "$PLUGIN" == "roam-import" ]]; then
  SRC="plugins-src/roam-import"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-roam-import
  pnpm --filter roam-import-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.roam-import/$VERSION"
  rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-roam-import" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.roam-import/current"
  mark_installed "notemd.roam-import" "$VERSION"
  echo "✓ installed notemd.roam-import@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "apple-notes" ]]; then
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "Apple Notes sync is only available on macOS" >&2; exit 2
  fi
  SRC="plugins-src/apple-notes"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-apple-notes
  pnpm --filter apple-notes-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.apple-notes/$VERSION"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-apple-notes" "$DEST/bin/"
  codesign --force --sign - --entitlements "$SRC/Entitlements.plist" "$DEST/bin/notemd-apple-notes"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.apple-notes/current"
  mark_installed "notemd.apple-notes" "$VERSION"
  echo "✓ installed notemd.apple-notes@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "health-sync" ]]; then
  SRC="plugins-src/health-sync"
  cargo build $([ "$PROFILE" = release ] && echo --release) --locked \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-health-sync
  pnpm --filter health-sync-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.health-sync/$VERSION"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-health-sync" "$DEST/bin/"
  codesign --force --sign - "$DEST/bin/notemd-health-sync"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.health-sync/current"
  mark_installed "notemd.health-sync" "$VERSION"
  echo "installed notemd.health-sync@$VERSION ($PROFILE) -> $DEST"

elif [[ "$PLUGIN" == "meetings" ]]; then
  SRC="plugins-src/meetings"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-meetings
  pnpm --filter meetings-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.meetings/$VERSION"
  rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-meetings" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.meetings/current"
  mark_installed "notemd.meetings" "$VERSION"
  echo "✓ installed notemd.meetings@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "agency" ]]; then
  SRC="plugins-src/agency"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-agency
  pnpm --filter agency-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.agency/$VERSION"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-agency" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.agency/current"
  mark_installed "notemd.agency" "$VERSION"
  echo "✓ installed notemd.agency@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "strata" ]]; then
  SRC="plugins-src/strata"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-strata
  pnpm --filter strata-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.strata/$VERSION"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-strata" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.strata/current"
  mark_installed "notemd.strata" "$VERSION"
  echo "✓ installed notemd.strata@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "habitat" ]]; then
  SRC="plugins-src/habitat"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-habitat
  pnpm --filter habitat-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.habitat/$VERSION"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-habitat" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  # This development install targets the current source-built host only.
  # Keep the source manifest's release minimum unchanged.
  node --input-type=module - "$DEST/manifest.json" <<'HABITAT_DEV_MANIFEST'
import { readFileSync, writeFileSync } from 'node:fs'
const path = process.argv[2]
const manifest = JSON.parse(readFileSync(path, 'utf8'))
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
manifest.engines.notemd = `=${version}`
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
console.log(`HABITAT dev: installed manifest targets note.md =${version}; source manifest unchanged.`)
console.log('仅用于包含新 host.knowledge.* 接口的本仓库源码宿主，不适用于同版本正式安装包。')
HABITAT_DEV_MANIFEST
  ln -sfn "$VERSION" "$ROOT/notemd.habitat/current"
  mark_installed "notemd.habitat" "$VERSION"
  echo "✓ installed notemd.habitat@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "conversation-dictionary" ]]; then
  SRC="plugins-src/conversation-dictionary"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-conversation-dictionary
  pnpm --filter conversation-dictionary-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.conversation-dictionary/$VERSION"
  rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/ui" "$DEST/skills"
  cp "$SRC/backend/target/$PROFILE/notemd-conversation-dictionary" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp -R "skills/build-conversation-dictionary" "$DEST/skills/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.conversation-dictionary/current"
  mark_installed "notemd.conversation-dictionary" "$VERSION"
  echo "✓ installed notemd.conversation-dictionary@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "cef" ]]; then
  SRC="plugins-src/custom-editor-fixture"
  # Build the fixture (pure vanilla HTML → dist/editor.html; no framework needed).
  pnpm --filter cef-fixture-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.cef-fixture/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.cef-fixture/current"
  mark_installed "notemd.cef-fixture" "$VERSION"
  echo "✓ installed notemd.cef-fixture@$VERSION (ui-only) → $DEST"
  echo "  probe:                  File ▸ 'New .cef fixture' → see plugins-src/custom-editor-fixture/PROBE.md"

elif [[ "$PLUGIN" == "assistant-mail" ]]; then
  SRC="plugins-src/assistant-mail"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-assistant-mail
  pnpm --filter assistant-mail-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.assistant-mail/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-assistant-mail" "$DEST/bin/notemd-assistant-mail"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.assistant-mail/current"
  mark_installed "notemd.assistant-mail" "$VERSION"
  echo "✓ installed notemd.assistant-mail@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "pos-log" ]]; then
  SRC="plugins-src/pos-log"
  # CURRENT-arch native backend (resident background logger; no UI).
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-pos-log
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.pos-log/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin"
  cp "$SRC/backend/target/$PROFILE/notemd-pos-log" "$DEST/bin/notemd-pos-log"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.pos-log/current"
  mark_installed "notemd.pos-log" "$VERSION"
  echo "✓ installed notemd.pos-log@$VERSION ($PROFILE, $(uname -m)) → $DEST"
  echo "  it activates on next app startup and logs to <vault>/pos/YYYY-MM-DD-pos.md"

elif [[ "$PLUGIN" == "decision-log" ]]; then
  SRC="plugins-src/decision-log"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter decision-log build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.decision-log/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.decision-log/current"
  mark_installed "notemd.decision-log" "$VERSION"
  echo "✓ installed notemd.decision-log@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "timeline" ]]; then
  SRC="plugins-src/timeline"
  pnpm --filter timeline build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.timeline/$VERSION"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.timeline/current"
  mark_installed "notemd.timeline" "$VERSION"
  echo "✓ installed notemd.timeline@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "index-viewer" ]]; then
  SRC="plugins-src/index-viewer"
  pnpm --filter index-viewer build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.index-viewer/$VERSION"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.index-viewer/current"
  mark_installed "notemd.index-viewer" "$VERSION"
  echo "✓ installed notemd.index-viewer@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "knowledge-browser" ]]; then
  SRC="plugins-src/knowledge-browser"
  pnpm --filter knowledge-browser build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.knowledge-browser/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.knowledge-browser/current"
  mark_installed "notemd.knowledge-browser" "$VERSION"
  echo "✓ installed notemd.knowledge-browser@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "weekly-review" ]]; then
  SRC="plugins-src/weekly-review"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter weekly-review build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.weekly-review/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.weekly-review/current"
  mark_installed "notemd.weekly-review" "$VERSION"
  echo "✓ installed notemd.weekly-review@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "memory" ]]; then
  SRC="plugins-src/memory"
  pnpm --filter memory-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.memory/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.memory/current"
  mark_installed "notemd.memory" "$VERSION"
  echo "✓ installed notemd.memory@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "claude-agent" ]]; then
  SRC="plugins-src/claude-agent"
  # 1) CURRENT-arch native backend (headless runner: task discovery, task lock,
  #    claude child process + stream-json parsing, run records, --runner mode).
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-claude-agent
  # 2) Standalone UI bundle (dist/).
  pnpm --filter claude-agent build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.claude-agent/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-claude-agent" "$DEST/bin/notemd-claude-agent"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.claude-agent/current"
  mark_installed "notemd.claude-agent" "$VERSION"
  echo "✓ installed notemd.claude-agent@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"
  echo "  open it:                Plugins menu ▸ \"Claude Agent…\" (restart the app first)"
  echo "  needs:                  Claude Code installed and logged in (claude --version)"

elif [[ "$PLUGIN" == "codex-agent" ]]; then
  SRC="plugins-src/codex-agent"
  # CURRENT-arch native backend plus the standalone agent window.
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-codex-agent
  pnpm --filter codex-agent build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.codex-agent/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-codex-agent" "$DEST/bin/notemd-codex-agent"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.codex-agent/current"
  mark_installed "notemd.codex-agent" "$VERSION"
  echo "✓ installed notemd.codex-agent@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"
  echo "  open it:                Plugins menu ▸ \"Codex Agent…\" (restart the app first)"
  echo "  needs:                  Codex CLI installed and logged in (codex --version)"

elif [[ "$PLUGIN" == "deepseek-agent" ]]; then
  SRC="plugins-src/deepseek-agent"
  # 1) CURRENT-arch native backend (an ACP client: spawns dsh-acp-demo and drives
  #    it over NDJSON JSON-RPC; task lock, run records, --runner mode).
  #    Only the plugin binary ships — `stub-acp` is a test fixture.
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-deepseek-agent
  # 2) Standalone UI bundle (dist/).
  pnpm --filter deepseek-agent build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.deepseek-agent/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-deepseek-agent" "$DEST/bin/notemd-deepseek-agent"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.deepseek-agent/current"
  mark_installed "notemd.deepseek-agent" "$VERSION"
  echo "✓ installed notemd.deepseek-agent@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"
  echo "  open it:                Plugins menu ▸ \"DeepSeek Agent…\" (restart the app first)"
  echo "  needs:                  npm i -g @deepseek-ai/dsh-acp-demo, or a deepseek-harness"
  echo "                          checkout (set DSH_REPO); plus DEEPSEEK_API_KEY"

elif [[ "$PLUGIN" == "agy-agent" ]]; then
  SRC="plugins-src/agy-agent"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-agy-agent
  pnpm --filter agy-agent build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.agy-agent/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-agy-agent" "$DEST/bin/notemd-agy-agent"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.agy-agent/current"
  mark_installed "notemd.agy-agent" "$VERSION"
  echo "✓ installed notemd.agy-agent@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"
  echo "  open it:                Plugins menu ▸ \"AGY Agent…\" (restart the app first)"
  echo "  needs:                  Antigravity CLI installed and logged in (agy --version)"

elif [[ "$PLUGIN" == "ebook-import" ]]; then
  SRC="plugins-src/ebook-import"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-ebook-import
  pnpm --filter ebook-import-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.ebook-import/$VERSION"
  rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-ebook-import" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.ebook-import/current"
  mark_installed "notemd.ebook-import" "$VERSION"
  echo "✓ installed notemd.ebook-import@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"
  echo "  open it:                Plugins menu ▸ \"导入电子书(epub、pdf、docx)…\""
  echo "  CLI:                    notemd ebook <file.epub|.pdf|.docx> [--ocr] [--ocr-provider wechat|baidu] [--root <vault-relative>]"

elif [[ "$PLUGIN" == "typst-reader" ]]; then
  SRC="plugins-src/typst-reader"
  cargo build $([ "$PROFILE" = release ] && echo --release) \
    --locked --manifest-path "$SRC/backend/Cargo.toml" --bin notemd-typst-reader
  pnpm --filter typst-reader build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.typst-reader/$VERSION"
  rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/ui"
  cp "$SRC/backend/target/$PROFILE/notemd-typst-reader" "$DEST/bin/"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.typst-reader/current"
  mark_installed "notemd.typst-reader" "$VERSION"
  echo "✓ installed notemd.typst-reader@$VERSION ($PROFILE, $(uname -m), backend + ui) → $DEST"

elif [[ "$PLUGIN" == "idea-spark" ]]; then
  SRC="plugins-src/idea-spark"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter idea-spark build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.idea-spark/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.idea-spark/current"
  mark_installed "notemd.idea-spark" "$VERSION"
  echo "✓ installed notemd.idea-spark@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "next" ]]; then
  SRC="plugins-src/next"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter next-plugin build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.next/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.next/current"
  mark_installed "notemd.next" "$VERSION"
  echo "✓ installed notemd.next@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "trace-source" ]]; then
  SRC="plugins-src/trace-source"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter trace-source build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.trace-source/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.trace-source/current"
  mark_installed "notemd.trace-source" "$VERSION"
  echo "✓ installed notemd.trace-source@$VERSION (ui-only) → $DEST"

elif [[ "$PLUGIN" == "quick-launch" ]]; then
  SRC="plugins-src/quick-launch"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter quick-launch build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.quick-launch/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.quick-launch/current"
  mark_installed "notemd.quick-launch" "$VERSION"
  echo "✓ installed notemd.quick-launch@$VERSION (ui-only) → $DEST"
  echo "  open it:                Plugins menu ▸ Experience ▸ Quick Launch"

elif [[ "$PLUGIN" == "sumi" ]]; then
  # Sumi Write is built in sumiwrite (SUMIWRITE_DIR, default ../sumiwrite) by
  # its build-artifact.sh; the install layout is exactly its unsigned stage/.
  SUMIWRITE="${SUMIWRITE_DIR:-$PWD/../sumiwrite}"
  if [[ ! -d "$SUMIWRITE" || ! -f "$SUMIWRITE/apps/notemd-plugin/scripts/build-artifact.sh" ]]; then
    echo "需要 sumiwrite 检出,设置 SUMIWRITE_DIR (not usable: $SUMIWRITE)" >&2
    exit 1
  fi
  SUMI_APP="$(cd "$SUMIWRITE/apps/notemd-plugin" && pwd)"
  # The manifest requires a native backend; never install a UI-only Sumi.
  SUMI_TRIPLE=$(rustc -vV | sed -n 's/^host: //p')
  SUMI_WORK="$(mktemp -d)"
  trap 'rm -rf "$SUMI_WORK"' EXIT
  bash "$SUMI_APP/scripts/build-artifact.sh" --target "$SUMI_TRIPLE" --out "$SUMI_WORK/artifact" \
    $([ "$PROFILE" = debug ] && echo --debug)
  SUMI_STAGE="$SUMI_WORK/artifact/stage"
  VERSION=$(node -e "console.log(require(process.argv[1]).version)" "$SUMI_STAGE/manifest.json")
  DEST="$ROOT/notemd.sumi/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST"
  cp -R "$SUMI_STAGE/." "$DEST/"
  python3 -I "$SUMI_APP/scripts/verify-stage.py" --verify-checklist "$SUMI_WORK/artifact/checklist.json" --stage "$DEST"
  ln -sfn "$VERSION" "$ROOT/notemd.sumi/current"
  mark_installed "notemd.sumi" "$VERSION"
  echo "✓ installed notemd.sumi@$VERSION (backend + ui, from $SUMIWRITE) → $DEST"
  echo "  open it:                Plugins menu ▸ Experience ▸ Sumi"

elif [[ "$PLUGIN" == "power-mode" ]]; then
  SRC="plugins-src/power-mode"
  # Build the standalone UI bundle (dist/). Pure UI plugin; no native backend.
  pnpm --filter power-mode build
  VERSION=$(node -e "console.log(require('./$SRC/manifest.v2.json').version)")
  DEST="$ROOT/notemd.power-mode/$VERSION"
  rm -rf "$DEST"
  mkdir -p "$DEST/ui"
  cp -R "$SRC/dist/." "$DEST/ui/"
  cp "$SRC/manifest.v2.json" "$DEST/manifest.json"
  ln -sfn "$VERSION" "$ROOT/notemd.power-mode/current"
  mark_installed "notemd.power-mode" "$VERSION"
  echo "✓ installed notemd.power-mode@$VERSION (ui-only) → $DEST"
  echo "  open it:                Plugins menu ▸ \"狂暴模式\""
  echo "  NOTE: 用了 Editor Kit 的插件联调前必须先 pnpm build —— 插件窗口读的是"
  echo "        磁盘上的 dist/,不是 Vite dev server。"
fi

# ---------------------------------------------------------------------------
# Manual E2E walkthrough — md2pdf (plugin-runtime-v2 plan, Task 12 Step 3):
#   1. scripts/dev-install-plugin.sh
#   2. pnpm tauri dev
#   3. File menu shows "Export to PDF (v2)…" → export an .md tab → PDF
#      written + success toast (emitted by the plugin via plugin-toast).
#   4. CLI: `notemd pdf2 x.md` (dev CLI, same flag) → PDF appears next to x.md.
#   5. Export again immediately → the long-running v2 process is reused.
#   6. Wait 120 s idle (idle_shutdown_seconds) → process exits; export once
#      more → lazy re-activation works.
# Automated fallback coverage lives in the Task 5/6/11 integration tests.
# ---------------------------------------------------------------------------
# Manual E2E walkthrough — roam-import (plugin-ui-mechanism plan ②, Task 6):
#   1. scripts/dev-install-plugin.sh roam-import
#   2. pnpm tauri dev  (with a Vault configured)
#   3. File ▸ Import ▸ "Roam Research (v2)" appears → click it.
#   4. A "Import from Roam Research" plugin window opens (plugin:// bridge).
#   5. Click the picker → choose a Roam .json export → import runs; progress
#      bar advances, then a success toast + summary banner (wiki/daily/skipped).
#   6. Files land in the vault: <vault>/<wikiDir>/*.note.md,
#      <vault>/<dailyDir>/<yyyy>/<yyyy-MM-dd>.note.md, and the incremental
#      manifest at <vault>/.notemd/roam-import.json.
#   7. Spot-diff a page against the v1 output (File ▸ Import ▸ "Roam Research")
#      run over the SAME export into a scratch vault: the .note.md text should
#      be byte-identical (same parse/plan/convert core; only the IO layer moved
#      to host RPC). Re-run the v2 import → unchanged pages report as skipped.
# ---------------------------------------------------------------------------
# Manual E2E probe — cef (custom-editor-fixture, 子项目④ Task 2):
#   1. scripts/dev-install-plugin.sh cef
#   2. pnpm tauri dev
#   3. File ▸ "New .cef fixture" → save dialog → save to ~/Desktop/test.cef
#      (or open any existing .cef file via File ▸ Open).
#   4. Follow the full probe checklist in plugins-src/custom-editor-fixture/PROBE.md.
#   Pass: (a)-(e) all green → base can migrate as a custom-editor tab (Task 4).
#   Fail: any blocker step fails → investigate iframe mechanism before migration.
# ---------------------------------------------------------------------------
# Manual E2E walkthrough — claude-agent:
#   1. scripts/dev-install-plugin.sh claude-agent
#   2. pnpm tauri dev   (with a Vault configured)
#   3. Plugins ▸ "Claude Agent…" → the window opens with two tasks in the left
#      column (selfcheck / answer-note-question), seeded on first activation into
#      <vault>/.notemd/agent-tasks/. The vault's .gitignore gains
#      .notemd/agent-runs/ and the settings.local.json line.
#      NOTE the menu is built at startup and the manifest is read then, so an
#      already-running app shows nothing — restart after installing.
#   4. Pick selfcheck → Run → tool calls and text stream in live; the footer
#      turns terminal. A record appears at
#      <vault>/.notemd/agent-runs/selfcheck/runs/*.json and in "Recent runs".
#   5. Pick answer-note-question → Run → hit Stop mid-run → status reads "Stopped";
#      `pgrep -f 'claude -p'` confirms the child process group was reaped.
#   6. CLI: `notemd agent selfcheck` → returns a run_id immediately (detached).
#      With the window OPEN, the selfcheck row turns "Running" with a pulsing
#      dot within ~5s (polled off the lock file, since that run is in another
#      process), then flips to its result; a trigger:"cli" row tagged CLI shows
#      up under "Recent runs" in the All-tasks scope.
#   7. CLI: `notemd agent selfcheck --wait` → blocks, then returns the result.
#   8. Run two DIFFERENT tasks at once → both proceed. Run the SAME task twice →
#      the second is refused with an "already running" toast.
#   If claude isn't on PATH: the window shows "claude executable not found";
#   point NOTEMD_CLAUDE_BIN at it and retry.
# ---------------------------------------------------------------------------
# Manual E2E walkthrough — ebook-import:
#   1. scripts/dev-install-plugin.sh ebook-import
#   2. pnpm tauri dev   (with a Vault configured)
#   3. Plugins menu ▸ "导入电子书(epub、pdf、docx)…" → the import window opens
#      (backend activates on open; the Calibre-detection settings row shows
#      found/not-found + version, since HTMLZ conversion needs Calibre's
#      `ebook-convert` on PATH or in the well-known app locations).
#   4. Drag an .epub (or .pdf/.docx) onto the window — the host forwards the
#      OS drag-drop event through to the plugin webview (Task 1's core
#      windows.rs plumbing) — or click "Add files" and pick one/several.
#   5. The queue runs jobs serially (one book converts at a time; the rest
#      wait "queued"); each row's status flips
#      queued → running → done/error live.
#   6. Per book, check
#      <vault>/ssot/ebooks/YYYY-MM/<书名>/ contains the import outputs:
#      config.txt (bookread-format config), meta.yml (`added_at` in RFC 3339
#      UTC), book.md (HTML→MD from the Calibre HTMLZ), and images/
#      (localized image assets referenced from book.md).
#   7. Click the row's editor button → book.md opens in a normal note.md tab.
#   8. Tick the OCR checkbox on a SCANNED PDF (no extractable text layer) and
#      pick a provider:
#        - 微信/wechat  → needs the intranet WeChat OCR URL reachable (set in
#          the plugin's device settings); progress advances page-by-page.
#        - 百度/baidu   → needs an API key/secret configured in Settings
#          first; submit/poll/download flow surfaces Baidu's error code +
#          message inline on failure.
#      Either way, book.md should contain the OCR'd text merged in page order.
#   9. CLI: `notemd ebook <file.epub|.pdf|.docx>` (dev CLI) does the same
#      import headless; add `--ocr` (+ `--ocr-provider wechat|baidu`) to
#      exercise the OCR path from the command line, and `--root
#      <vault-relative>` to override the default ssot/ebooks/ destination.
#  10. First run on a fresh machine needs Calibre installed
#      (https://calibre-ebook.com/) — until then the settings row reports
#      "not found" and HTMLZ conversion jobs fail fast with that reason
#      surfaced in the row's error text.
# ---------------------------------------------------------------------------
