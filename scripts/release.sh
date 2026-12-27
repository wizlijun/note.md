#!/usr/bin/env bash
#
# One-shot release helper for note.md.
#
#   scripts/release.sh [version] [--draft] [--prerelease] [--arm64-only]
#     [--allow-untracked <exact JSON list>] [--expected-share-manifest <frozen JSON>]
#     [--fcitx5-package <approved arm64 pkg>]
# Controlled options require NOTEMD_EMPTY_ENV_DIR; they never skip release gates.
#
# Version numbers are DATE-BASED and auto-derived when omitted:
#   MAJOR = current year - 2020        (2026 → 6, 2030 → 10; strictly increasing)
#   MINOR = month*100 + day            (Jul 15 → 715, Jan 5 → 105, Dec 31 → 1231)
#   PATCH = Nth release today, 1-based (counts existing v<MAJOR>.<MINOR>.* tags)
# e.g. the 3rd release on 2026-07-15 → 6.715.3. This ordering increases
# monotonically forever, which the Tauri updater requires.
#
# Examples:
#   scripts/release.sh                 # auto: today's date, next patch
#   scripts/release.sh --draft         # auto version, draft release
#   scripts/release.sh 6.715.3         # explicit override (must be x.y.z)
#
# Builds produce TWO independent per-arch macOS `.dmg`s: aarch64 (Apple Silicon)
# and x86_64 (Intel) by default; --arm64-only builds only Apple Silicon.
# Each architecture has its own .app bundle, dmg, updater
# tarball and signature. universal mode has been removed.
#
# Steps:
#   pre-flight → tests → bump versions
#   → for each arch in (aarch64, x86_64):
#       signed per-arch build → notarize → updater artifact + signature
#   → latest.json manifest (per-arch signatures + urls)
#   → tag → push → GitHub release (upload 2 dmg + 2 tarball + 2 sig + latest.json)
#
# Environment (auto-loaded from `.env.release` in repo root if present):
#   APPLE_TEAM_ID   default: T5G56DH47L (Wuhan Fulin). Used to locate the
#                   signing identity in the login keychain. Order of preference:
#                   "Developer ID Application" → "Apple Distribution".
#   APPLE_ID            App-Store-Connect Apple ID for notarization.
#   APPLE_PASSWORD      App-specific password (not the actual Apple ID password).
#   GH_REPO         default: wizlijun/note.md
#   FCITX5_PACKAGE_PATH  Approved modified input-method package; defaults to the
#                        exact filename from scripts/release-companions/fcitx5.json
#                        in ~/Downloads. Missing/stale packages stop the release.
#
# Updater signing (required — release will fail without these):
#   TAURI_SIGNING_PRIVATE_KEY           private key string OR
#   TAURI_SIGNING_PRIVATE_KEY_PATH      path to private key file (default: ~/.tauri/mdeditor.key)
#   TAURI_SIGNING_PRIVATE_KEY_PASSWORD  留空即可(我们的 key 无密码),但注意:
#                   Tauri 判的是**变量存不存在**,不是值是否为空。变量缺失时它
#                   会打印 "expect a prompt for password" 并阻塞等 stdin —— 非
#                   交互会话里就永远挂着。所以下面第 ~125 行无条件 export 成空
#                   串,不能删。Windows 侧同理,且 PowerShell 的 `$env:X=""` 是
#                   *删除*变量,必须用 [Environment]::SetEnvironmentVariable。
#
# Tauri notarizes and staples the .app before it creates the .dmg. The finished
# .dmg therefore needs its own notary submission and staple before publication;
# otherwise Gatekeeper accepts the app inside but rejects opening the image.

set -euo pipefail

# Prefer rustup-managed rustc/cargo so cross-compile targets resolve.
# Some macs have Homebrew rust earlier in PATH which lacks the alternate-arch
# std libraries (causes E0463 "can't find crate for `core`" during the
# x86_64 leg of universal builds).
export PATH="$HOME/.cargo/bin:$PATH"

# ---------- load secrets (kept out of git) ----------

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -f "$ROOT/.env.release" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env.release"
  set +a
fi

say() { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# ---------- args ----------

VERSION=""
ALLOW_UNTRACKED=""; EXPECTED_SHARE_MANIFEST=""
ALLOW_UNTRACKED_COPY=""; EXPECTED_SHARE_COPY=""
PRERELEASE=0
ARM64_ONLY=0
FCITX5_PACKAGE="${FCITX5_PACKAGE_PATH:-${FAITC5_PACKAGE_PATH:-}}"
COMPANION_STAGE=""
while (( $# )); do
  arg="$1"; shift
  case "$arg" in
    --allow-untracked|--expected-share-manifest|--fcitx5-package|--faitc5-package)
      (( $# )) || die "missing value for $arg"
      case "$arg" in
        --allow-untracked) ALLOW_UNTRACKED="$1" ;;
        --expected-share-manifest) EXPECTED_SHARE_MANIFEST="$1" ;;
        --fcitx5-package|--faitc5-package) FCITX5_PACKAGE="$1" ;;
      esac
      shift ;;
    --universal)
      echo "warning: --universal is no longer supported; building per-arch dmgs instead" >&2
      ;;
    --draft)      :            ;; # compatibility alias; every release starts as a draft
    --prerelease) PRERELEASE=1 ;;
    --arm64-only) ARM64_ONLY=1 ;;
    -*) echo "unknown flag: $arg" >&2; exit 2 ;;
    *)
      [[ -z "$VERSION" ]] || { echo "unexpected extra argument: $arg" >&2; exit 2; }
      VERSION="$arg"
      ;;
  esac
done

# Date-based auto-derivation when no explicit version was passed. Fetch tags
# first so today's patch count reflects releases cut on other machines too.
if [[ -z "$VERSION" ]]; then
  git fetch origin --tags --quiet 2>/dev/null || true
  major=$(( $(date +%Y) - 2020 ))
  minor=$(( 10#$(date +%m) * 100 + 10#$(date +%d) ))   # 10# forces base-10 (no octal)
  # `|| true`: with no matching tag yet (the day's first release), grep exits 1
  # and set -euo pipefail would abort the whole script. Empty → patch 1.
  last=$(git tag --list "v${major}.${minor}.*" \
    | sed -E "s/^v${major}\.${minor}\.//" \
    | grep -E '^[0-9]+$' | sort -n | tail -1 || true)
  VERSION="${major}.${minor}.$(( ${last:-0} + 1 ))"
  say "auto-derived date-based version $VERSION"
fi

if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "version must be x.y.z (got: $VERSION)" >&2
  exit 2
fi

TAG="v$VERSION"
APPLE_TEAM_ID="${APPLE_TEAM_ID:-T5G56DH47L}"
GH_REPO="${GH_REPO:-wizlijun/note.md}"

# Resolve Tauri updater signing key. Prefer explicit env, then path env, then default file.
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  TAURI_SIGNING_PRIVATE_KEY_PATH="${TAURI_SIGNING_PRIVATE_KEY_PATH:-$HOME/.tauri/mdeditor.key}"
  if [[ ! -f "$TAURI_SIGNING_PRIVATE_KEY_PATH" ]]; then
    die "updater private key not found at $TAURI_SIGNING_PRIVATE_KEY_PATH

Either set TAURI_SIGNING_PRIVATE_KEY in .env.release, or generate a fresh keypair:
  pnpm tauri signer generate -w ~/.tauri/mdeditor.key
and put the matching public key into src-tauri/tauri.conf.json (plugins.updater.pubkey)."
  fi
  export TAURI_SIGNING_PRIVATE_KEY="$(cat "$TAURI_SIGNING_PRIVATE_KEY_PATH")"
fi
# `tauri signer sign` rejects the key and the key path together, and .env.release
# exports the path; the key content is already resolved, so drop the path.
unset TAURI_SIGNING_PRIVATE_KEY_PATH
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

cd "$ROOT"

# ---------- pre-flight ----------

say "pre-flight"

cleanup_release_inputs() {
  [[ -z "$ALLOW_UNTRACKED_COPY" ]] || rm -f "$ALLOW_UNTRACKED_COPY"
  [[ -z "$EXPECTED_SHARE_COPY" ]] || rm -f "$EXPECTED_SHARE_COPY"
  [[ -z "$COMPANION_STAGE" ]] || rm -rf "$COMPANION_STAGE"
  return 0
}
trap cleanup_release_inputs EXIT
node scripts/release-inputs.mjs clean ${ALLOW_UNTRACKED:+"$ALLOW_UNTRACKED"}
COMPANION_STAGE=$(mktemp -d -t notemd-fcitx5-release)
if [[ -n "$FCITX5_PACKAGE" ]]; then
  node scripts/release-companion.mjs --output-dir "$COMPANION_STAGE" --package "$FCITX5_PACKAGE"
else
  node scripts/release-companion.mjs --output-dir "$COMPANION_STAGE"
fi
FCITX5_FILENAME=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).filename)' "$COMPANION_STAGE/fcitx5-companion.json")
if [[ -n "$ALLOW_UNTRACKED" ]]; then
  ALLOW_UNTRACKED_COPY=$(mktemp -t notemd-preserved-files)
  cp "$ALLOW_UNTRACKED" "$ALLOW_UNTRACKED_COPY"
fi
if [[ -n "$ALLOW_UNTRACKED" || -n "$EXPECTED_SHARE_MANIFEST" ]]; then
  node scripts/release-inputs.mjs env
fi
if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
  # Freeze the expected bytes once; builds may never rewrite this input.
  EXPECTED_SHARE_COPY=$(mktemp -t notemd-share-manifest)
  cp "$EXPECTED_SHARE_MANIFEST" "$EXPECTED_SHARE_COPY"
  node scripts/release-inputs.mjs share "$EXPECTED_SHARE_COPY" dist
fi
export pnpm_config_verify_deps_before_run=false

BRANCH=$(git rev-parse --abbrev-ref HEAD)
[[ "$BRANCH" == "main" ]] || die "not on main (current: $BRANCH)"

git fetch origin main --quiet
LOCAL=$(git rev-parse @)
REMOTE=$(git rev-parse '@{u}')
[[ "$LOCAL" == "$REMOTE" ]] || die "local main differs from origin/main — pull/push first"

git tag --list | grep -qx "$TAG" \
  && die "tag $TAG already exists locally"
git ls-remote --tags origin "refs/tags/$TAG" | grep -q . \
  && die "tag $TAG already exists on origin"

command -v pnpm  >/dev/null || die "pnpm not found"
command -v gh    >/dev/null || die "gh not found"
command -v cargo >/dev/null || die "cargo not found"

# CHANGELOG 门禁。硬拦:两份的「未发布」区都必须有内容,且版本序列不能漂移。
# 忘了写 changelog 时,发布停在这里而不是发出一个只有提交流水账的 Release。
# 逻辑在 scripts/changelog-core.mjs(有单测),见设计 §3.1。
node scripts/changelog.mjs check >/dev/null \
  || die "CHANGELOG 没写好:
$(node scripts/changelog.mjs check 2>&1)

在 CHANGELOG.md 与 CHANGELOG.zh-CN.md 的「未发布」区写上这一版的用户可感知变化,再发。"

# moraya-core 门禁。Rich 编辑器跑在未锁版本的 ../moraya-core 上;checkout 落后或
# dist 与 node_modules 不一致时,发出去的就是旧编辑行为(全选删除被拒等)。
node scripts/check-moraya-core.mjs || die "moraya-core 与宿主不同步,见上方提示"

# Detach any leftover bundle_dmg.sh random-mount points from previous failed
# runs. They show up as /Volumes/dmg.XXXXXX. Tauri's dmg packaging step
# (bundle_dmg.sh) silently fails if a conflicting mount exists.
LEFTOVER_MOUNTS=$(ls -d /Volumes/dmg.* 2>/dev/null || true)
if [[ -n "$LEFTOVER_MOUNTS" ]]; then
  echo "    detaching stuck dmg mounts:"
  for m in $LEFTOVER_MOUNTS; do
    echo "      $m"
    hdiutil detach "$m" -force >/dev/null 2>&1 || true
  done
fi

# Signing identity — prefer Developer ID Application (Gatekeeper-friendly when
# notarized) and fall back to Apple Distribution (App-Store-only; never passes
# Gatekeeper for direct downloads even with notarization).
APPLE_SIGNING_IDENTITY=$(
  security find-identity -v -p codesigning \
    | awk -F\" -v t="$APPLE_TEAM_ID" '/Developer ID Application/ && index($0,"("t")") {print $2; exit}'
)
SIGNING_KIND="Developer ID Application"
if [[ -z "$APPLE_SIGNING_IDENTITY" ]]; then
  APPLE_SIGNING_IDENTITY=$(
    security find-identity -v -p codesigning \
      | awk -F\" -v t="$APPLE_TEAM_ID" '/Apple Distribution/ && index($0,"("t")") {print $2; exit}'
  )
  SIGNING_KIND="Apple Distribution (Gatekeeper will block direct downloads)"
fi
[[ -n "$APPLE_SIGNING_IDENTITY" ]] \
  || die "no Developer ID or Apple Distribution cert for team $APPLE_TEAM_ID in keychain"
echo "    signing as: $APPLE_SIGNING_IDENTITY"
echo "    cert kind:  $SIGNING_KIND"

# Notarization triplet — Tauri's bundler and the explicit DMG notarization below
# both require all three. A public release must fail closed when any is missing.
NOTARIZE_OK=1
for var in APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID; do
  if [[ -z "${!var:-}" ]]; then
    NOTARIZE_OK=0
    printf '\033[1;33m!\033[0m notarization var %s not set\n' "$var" >&2
  fi
done
if (( NOTARIZE_OK )); then
  echo "    notarize:   yes"
else
  die "notarization credentials are required for a public macOS release"
fi
[[ "$SIGNING_KIND" == "Developer ID Application" ]] \
  || die "a Developer ID Application certificate is required for direct-download releases"

# ---------- tests ----------

say "running tests"
pnpm -s test --maxWorkers=2
pnpm -s check
pnpm -s check:protocol
pnpm audit --prod --audit-level=high
cargo test --manifest-path src-tauri/Cargo.toml canvas_
cargo test --manifest-path src-tauri/Cargo.toml --test mobile_project_config

# ---------- bump versions ----------

say "bumping versions to $VERSION"

revert_bumps() {
  git checkout -- \
    package.json \
    src-tauri/tauri.conf.json \
    src-tauri/Cargo.toml \
    src-tauri/Cargo.lock \
    CHANGELOG.md \
    CHANGELOG.zh-CN.md 2>/dev/null || true
}
trap 'revert_bumps' ERR

python3 - "$VERSION" <<'PY'
import json, sys
v = sys.argv[1]
for p in ("package.json", "src-tauri/tauri.conf.json"):
    with open(p) as f: d = json.load(f)
    d["version"] = v
    with open(p, "w") as f:
        json.dump(d, f, indent=2)
        f.write("\n")
PY

# Cargo.toml: only the [package] version line at the top
sed -i '' "1,/^version = /s/^version = \"[^\"]*\"/version = \"$VERSION\"/" src-tauri/Cargo.toml

grep -q "\"version\": \"$VERSION\""             package.json              || die "bump failed: package.json"
grep -q "\"version\": \"$VERSION\""             src-tauri/tauri.conf.json || die "bump failed: tauri.conf.json"
grep -q "^version = \"$VERSION\"$"              src-tauri/Cargo.toml      || die "bump failed: Cargo.toml"

# CHANGELOG 轮转:把两份的「未发布」区就地变成版本节,顶部补回空的未发布区。
# 与上面四个版本文件同批,一起进 `chore: release` 提交、一起受 revert_bumps
# 保护 —— 构建失败时不能只回滚版本号却把 changelog 留在轮转后的状态。
RELEASE_DATE="$(date +%Y-%m-%d)"
node scripts/changelog.mjs rotate "$VERSION" "$RELEASE_DATE" \
  || die "changelog rotate failed"
grep -q "^## v$VERSION — $RELEASE_DATE$" CHANGELOG.md      || die "bump failed: CHANGELOG.md"
grep -q "^## v$VERSION — $RELEASE_DATE$" CHANGELOG.zh-CN.md || die "bump failed: CHANGELOG.zh-CN.md"

# ---------- build ----------

say "building (signed)"

RUST_TARGETS=(aarch64-apple-darwin)
if (( ! ARM64_ONLY )); then RUST_TARGETS+=(x86_64-apple-darwin); fi
rustup target add "${RUST_TARGETS[@]}" >/dev/null 2>&1 || true

# Build each architecture independently. macOS bash 3.2 lacks associative
# arrays, so we stash results in arch-suffixed variables (e.g. DMG_STAGED_AARCH64).
STAGED_ASSETS=("$COMPANION_STAGE/$FCITX5_FILENAME" "$COMPANION_STAGE/fcitx5-companion.json")

is_transient_apple_service_failure() {
  grep -Eq 'HTTPClientError\.(connectTimeout|deadlineExceeded)|abortedUpload|timestamp service is not available|A timestamp was expected but was not found|NSURLErrorDomain Code=-1200|A TLS error caused the secure connection to fail' "$1"
}

tauri_build_with_apple_retries() {
  local arch="$1" attempt=1 max_attempts=3 log rc
  while :; do
    if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
      cmp "$EXPECTED_SHARE_MANIFEST" "$EXPECTED_SHARE_COPY"
      node scripts/release-inputs.mjs share "$EXPECTED_SHARE_COPY" dist
    fi
    log=$(mktemp -t notemd-tauri-build)
    set +e
    APPLE_SIGNING_IDENTITY="$APPLE_SIGNING_IDENTITY" pnpm tauri build --target "$arch" 2>&1 | tee "$log"
    rc=${PIPESTATUS[0]}
    set -e

    if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
      cmp "$EXPECTED_SHARE_MANIFEST" "$EXPECTED_SHARE_COPY"
      node scripts/release-inputs.mjs share "$EXPECTED_SHARE_COPY" dist
    fi
    if (( rc == 0 )); then
      if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
        node scripts/release-share-payload.mjs "$EXPECTED_SHARE_COPY" \
          "src-tauri/target/$arch/release/bundle/macos/note.md.app/Contents/MacOS/notemd" \
          "src-tauri/target/$arch/release/deps/notemd_lib.d"
      fi
      rm -f "$log"
      return 0
    fi
    if (( attempt >= max_attempts )) || ! is_transient_apple_service_failure "$log"; then
      rm -f "$log"
      return "$rc"
    fi

    say "Apple signing/notarization service failed transiently; retrying $arch ($(( attempt + 1 ))/$max_attempts)"
    rm -f "$log"
    attempt=$(( attempt + 1 ))
    sleep 5
  done
}

notarize_dmg_with_apple_retries() {
  local dmg="$1" arch_tag="$2" attempt=1 max_attempts=3 log rc submission_id=""
  while :; do
    log=$(mktemp "${TMPDIR:-/tmp}/notemd-dmg-notarize.XXXXXX")
    set +e
    if [[ -n "$submission_id" ]]; then
      xcrun notarytool wait "$submission_id" \
        --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" \
        --team-id "$APPLE_TEAM_ID" 2>&1 | tee "$log"
    else
      xcrun notarytool submit "$dmg" \
        --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" \
        --team-id "$APPLE_TEAM_ID" --wait 2>&1 | tee "$log"
    fi
    rc=${PIPESTATUS[0]}
    set -e

    if (( rc == 0 )); then
      rm -f "$log"
      return 0
    fi
    # Apple allocates an ID before uploading. Only resume an upload that
    # completed; waiting on an interrupted upload can stay In Progress forever.
    if [[ -z "$submission_id" ]] && grep -q '^Successfully uploaded file' "$log"; then
      submission_id=$(sed -nE 's/^[[:space:]]*id:[[:space:]]*([0-9a-fA-F-]+)[[:space:]]*$/\1/p' "$log" | head -1)
    fi
    if (( attempt >= max_attempts )) || ! is_transient_apple_service_failure "$log"; then
      rm -f "$log"
      return "$rc"
    fi

    if [[ -n "$submission_id" ]]; then
      say "Apple notary wait failed transiently; resuming $arch_tag submission $submission_id ($(( attempt + 1 ))/$max_attempts)"
    else
      say "Apple DMG submission failed transiently; retrying $arch_tag ($(( attempt + 1 ))/$max_attempts)"
    fi
    rm -f "$log"
    attempt=$(( attempt + 1 ))
    sleep 5
  done
}

build_arch() {
  local arch="$1" arch_tag="$2"
  say "building target $arch"
  tauri_build_with_apple_retries "$arch"

  local bundle="src-tauri/target/$arch/release/bundle"
  local dmg_src tarball_src sig_src
  # Tauri uses inconsistent arch tags in dmg filenames: 'aarch64' for arm64
  # but 'x64' (not 'x86_64') for Intel. Since each target dir contains exactly
  # one dmg, match by version and ignore the arch suffix.
  dmg_src=$(find "$bundle/dmg" -maxdepth 1 -type f -name "*_${VERSION}_*.dmg" -print -quit)
  tarball_src=$(find "$bundle/macos" -maxdepth 1 -type f -name "*.app.tar.gz" -print -quit)
  sig_src=$(find "$bundle/macos" -maxdepth 1 -type f -name "*.app.tar.gz.sig" -print -quit)
  [[ -n "$dmg_src"     && -f "$dmg_src"     ]] || die "dmg not found for $arch in $bundle/dmg"
  [[ -n "$tarball_src" && -f "$tarball_src" ]] || die "updater tarball not found for $arch — is createUpdaterArtifacts on and TAURI_SIGNING_PRIVATE_KEY set?"
  [[ -n "$sig_src"     && -f "$sig_src"     ]] || die "updater signature not found for $arch — Tauri did not sign the tarball"

  local dmg_staged="/tmp/note.md-${VERSION}-${arch_tag}.dmg"
  local tarball_staged="/tmp/note.md-${arch_tag}.app.tar.gz"
  local sig_staged="/tmp/note.md-${arch_tag}.app.tar.gz.sig"
  cp "$dmg_src" "$dmg_staged"
  cp "$tarball_src" "$tarball_staged"

  # Tauri submits the .app, then staples it before wrapping it in the DMG. That
  # ticket does not cover the outer image: submit and staple the exact DMG bytes
  # that will be uploaded, and fail before publication if Gatekeeper rejects it.
  say "notarizing distributable DMG for $arch_tag"
  notarize_dmg_with_apple_retries "$dmg_staged" "$arch_tag"
  xcrun stapler staple "$dmg_staged"
  xcrun stapler validate "$dmg_staged"
  codesign --verify --strict --verbose=2 "$dmg_staged"
  spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg_staged"

  # Fail-fast architecture self-check. Unpack the staged tarball and confirm its
  # inner Mach-O really matches this arch. Guards against a cross-build gone
  # wrong or a staging mix-up putting x86 bytes in the aarch64 asset — the
  # v6.720.1 "ARM upgrade became x86, won't launch" incident class. dmg and
  # tarball wrap the same .app, so checking the tarball covers the update path.
  local want_arch
  case "$arch_tag" in
    aarch64) want_arch="arm64" ;;
    x86_64)  want_arch="x86_64" ;;
    *) die "unknown arch_tag '$arch_tag' — cannot arch-check" ;;
  esac
  local arch_check_dir="/tmp/note.md-archcheck-${arch_tag}"
  rm -rf "$arch_check_dir"; mkdir -p "$arch_check_dir"
  tar xzf "$tarball_staged" -C "$arch_check_dir"
  local inner_app inner_bin got_arch entitlement_plist location_entitlement automation_entitlement
  inner_app=$(find "$arch_check_dir" -name "*.app" -type d -print -quit)
  [[ -n "$inner_app" ]] || die "arch-check: no .app in staged $arch_tag tarball"
  inner_bin=$(find "$arch_check_dir" -path '*/Contents/MacOS/notemd' -type f -print -quit)
  [[ -n "$inner_bin" ]] || die "arch-check: no Contents/MacOS/notemd in staged $arch_tag tarball"
  if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
    local built_bin="src-tauri/target/$arch/release/bundle/macos/note.md.app/Contents/MacOS/notemd"
    cmp "$built_bin" "$inner_bin" || die "updater Mach-O differs from verified build"
    local dmg_mount
    dmg_mount=$(mktemp -d -t notemd-kit-dmg)
    hdiutil attach "$dmg_staged" -readonly -nobrowse -mountpoint "$dmg_mount" >/dev/null
    local dmg_result=0
    cmp "$built_bin" "$dmg_mount/note.md.app/Contents/MacOS/notemd" || dmg_result=$?
    hdiutil detach "$dmg_mount" >/dev/null
    rmdir "$dmg_mount"
    (( dmg_result == 0 )) || die "DMG Mach-O differs from verified build"
    shasum -a 256 "$dmg_staged" "$tarball_staged" "$built_bin"
  fi
  got_arch=$(lipo -archs "$inner_bin" 2>/dev/null || true)
  [[ "$got_arch" == "$want_arch" ]] \
    || die "arch-check FAILED for $arch_tag: staged tarball binary is '$got_arch', expected '$want_arch' — refusing to publish a mismatched-arch update"
  entitlement_plist="$arch_check_dir/entitlements.plist"
  codesign -d --entitlements :- "$inner_app" >"$entitlement_plist" 2>/dev/null || true
  location_entitlement=$(
    /usr/libexec/PlistBuddy \
      -c 'Print :com.apple.security.personal-information.location' \
      "$entitlement_plist" 2>/dev/null || true
  )
  [[ "$location_entitlement" == "true" ]] \
    || die "entitlement-check FAILED for $arch_tag: signed app lacks com.apple.security.personal-information.location=true"
  automation_entitlement=$(
    /usr/libexec/PlistBuddy \
      -c 'Print :com.apple.security.automation.apple-events' \
      "$entitlement_plist" 2>/dev/null || true
  )
  [[ "$automation_entitlement" == "true" ]] \
    || die "entitlement-check FAILED for $arch_tag: signed app lacks com.apple.security.automation.apple-events=true"
  rm -rf "$arch_check_dir"
  echo "    ${arch_tag} arch verified: binary is $got_arch"
  echo "    ${arch_tag} location entitlement verified"
  echo "    ${arch_tag} Apple Events entitlement verified"

  # DO NOT trust Tauri's own .sig ($sig_src). Tauri signs the updater tarball
  # BEFORE notarization staples the .app, so its .sig is for a stale, pre-staple
  # tarball. The tarball we actually distribute differs, so every client rejects
  # the update with "The signature verification failed" (shipped broken in
  # v5.0.2). Re-sign the EXACT bytes we upload so signature and tarball always
  # match. `tauri signer sign` writes "<file>.sig" == $sig_staged.
  say "re-signing updater tarball for $arch_tag (post-notarize bytes)"
  rm -f "$sig_staged"
  # Key and password must NOT go on the command line: pnpm echoes the full
  # command to stderr (which `>/dev/null` does not catch — v6.813.5's build
  # log carried the private key verbatim), and argv is readable in `ps` for
  # the command's whole runtime. The tauri CLI reads both from the
  # TAURI_SIGNING_PRIVATE_KEY(_PASSWORD) env vars, exported above — in fact
  # passing `-k`/`-f` *conflicts* with the env var being set.
  pnpm tauri signer sign "$tarball_staged" >/dev/null
  [[ -f "$sig_staged" ]] || die "re-sign failed: $sig_staged not produced for $arch_tag"

  # Fail-fast: if minisign is available, verify the fresh pair against the
  # public key baked into the app. Catches any future re-break at build time
  # instead of at every user's update attempt.
  if command -v minisign >/dev/null 2>&1; then
    local pub_line raw_sig
    pub_line=$(python3 -c "import base64,json;print(base64.b64decode(json.load(open('src-tauri/tauri.conf.json'))['plugins']['updater']['pubkey']).decode().splitlines()[1])")
    raw_sig="${sig_staged}.raw"
    base64 -D -i "$sig_staged" -o "$raw_sig"
    minisign -V -P "$pub_line" -m "$tarball_staged" -x "$raw_sig" >/dev/null \
      || die "re-signed updater tarball failed verification for $arch_tag"
    rm -f "$raw_sig"
    echo "    ${arch_tag} updater signature verified against app pubkey"
  else
    echo "    (minisign not installed — skipping build-time signature self-check)"
  fi

  # Export results via indirect names so the caller can pick them up. macOS
  # bash 3.2-friendly (no ${var^^} uppercase substitution).
  local up_tag
  up_tag=$(echo "$arch_tag" | tr '[:lower:]' '[:upper:]')
  eval "DMG_STAGED_${up_tag}=\"$dmg_staged\""
  eval "TARBALL_STAGED_${up_tag}=\"$tarball_staged\""
  eval "SIG_STAGED_${up_tag}=\"$sig_staged\""
  eval "SIG_CONTENT_${up_tag}=\"$(cat "$sig_staged")\""

  STAGED_ASSETS+=("$dmg_staged" "$tarball_staged" "$sig_staged")
  echo "    ${arch_tag} done: dmg=$(du -h "$dmg_staged" | cut -f1), tarball=$(du -h "$tarball_staged" | cut -f1)"
}

build_arch aarch64-apple-darwin aarch64
if (( ! ARM64_ONLY )); then build_arch x86_64-apple-darwin x86_64; fi

# ---------- commit, tag, push ----------

if [[ -n "$EXPECTED_SHARE_MANIFEST" ]]; then
  cmp "$EXPECTED_SHARE_MANIFEST" "$EXPECTED_SHARE_COPY"
  node scripts/release-inputs.mjs share "$EXPECTED_SHARE_COPY" dist
fi
if [[ -n "$ALLOW_UNTRACKED" ]]; then
  cmp "$ALLOW_UNTRACKED" "$ALLOW_UNTRACKED_COPY"
fi
node scripts/release-inputs.mjs version-changes ${ALLOW_UNTRACKED_COPY:+"$ALLOW_UNTRACKED_COPY"}
say "committing v$VERSION"
trap - ERR  # build succeeded — keep version bumps even if a later step fails
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock \
  CHANGELOG.md CHANGELOG.zh-CN.md
git commit -m "chore: release v$VERSION"
git tag -a "$TAG" -m "note.md $VERSION"

say "pushing to origin"
git push origin main
git push origin "$TAG"

# ---------- release ----------

say "creating GitHub release"

INSTALLERS="- **Apple Silicon (M1/M2/M3/…):** \`note.md-${VERSION}-aarch64.dmg\`"
if (( ! ARM64_ONLY )); then
  INSTALLERS+=$'\n'"- **Intel:** \`note.md-${VERSION}-x86_64.dmg\`"
fi
PREAMBLE=$(cat <<EOF
## Install

Choose the DMG matching your Mac architecture:

$INSTALLERS

> Code-signed with Developer ID Application (\`$APPLE_TEAM_ID\`), hardened runtime, notarized.
> Auto-update is available for architectures included in this release.

$(cat "$COMPANION_STAGE/fcitx5-release-note.md")

EOF
)

# Release 正文 = 安装说明 preamble + CHANGELOG 里本次版本那一节。
#
# 取代了过去的 `gh api releases/generate-notes`:那是提交流水账,告诉你合并了
# 哪 41 个 commit,不告诉你「这个版本对我有什么不同」。一处写作,两处到达。
# 取不到就 die 而不是回退到空正文 —— 只剩安装说明的 Release 页「看起来像是
# 正常的」,没人会发现正文丢了。
CHANGELOG_SECTION=$(node scripts/changelog.mjs notes "$VERSION") \
  || die "cannot extract CHANGELOG section for $VERSION"
[[ -n "$CHANGELOG_SECTION" ]] || die "CHANGELOG section for $VERSION is empty"

# Command substitution strips trailing newlines from PREAMBLE, so add the
# separator explicitly or the changelog heading joins the final quote line.
NOTES="${PREAMBLE}"$'\n\n'"## What's Changed

${CHANGELOG_SECTION}"

EXTRA=()
EXTRA+=(--draft)
(( PRERELEASE )) && EXTRA+=(--prerelease)

# Generate latest.json — the updater manifest that the app polls. Each arch
# key points to its own tarball + signature.
TARBALL_URL_AARCH64="https://github.com/$GH_REPO/releases/download/$TAG/note.md-aarch64.app.tar.gz"
TARBALL_URL_X86_64="https://github.com/$GH_REPO/releases/download/$TAG/note.md-x86_64.app.tar.gz"
PUB_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
LATEST_JSON_STAGED="/tmp/latest.json"
python3 - "$VERSION" "$PUB_DATE" "$TAG" "$GH_REPO" \
    "$TARBALL_URL_AARCH64" "$SIG_CONTENT_AARCH64" \
    "$TARBALL_URL_X86_64"  "${SIG_CONTENT_X86_64:-}" "$ARM64_ONLY" \
    > "$LATEST_JSON_STAGED" <<'PY'
import json, sys
(version, pub_date, tag, repo,
 url_aarch64, sig_aarch64,
 url_x86_64,  sig_x86_64, arm64_only) = sys.argv[1:10]
manifest = {
    "version": version,
    "notes": f"See https://github.com/{repo}/releases/tag/{tag}",
    "pub_date": pub_date,
    "platforms": {
        "darwin-aarch64": {"signature": sig_aarch64, "url": url_aarch64},
    },
}
# Tauri compares the top-level version; copying an older Intel payload here
# would repeatedly offer that old binary as this newer release.
if arm64_only == "0":
    manifest["platforms"]["darwin-x86_64"] = {"signature": sig_x86_64, "url": url_x86_64}
print(json.dumps(manifest, indent=2))
PY
echo "    manifest: $LATEST_JSON_STAGED"

gh -R "$GH_REPO" release create "$TAG" \
  --title "note.md $VERSION" \
  --notes "$NOTES" \
  "${EXTRA[@]}" \
  "${STAGED_ASSETS[@]}" \
  "$LATEST_JSON_STAGED"

URL=$(gh -R "$GH_REPO" release view "$TAG" --json url -q .url)
printf '\033[1;32m✓\033[0m draft ready: %s\n' "$URL"
if (( ARM64_ONLY )); then
  echo "Run scripts/release-publish.sh $TAG --mac-arm64-only"
else
  echo "Upload Windows/Linux packages, then run scripts/release-publish.sh $TAG (or --mac-only for macOS dual-architecture only)"
fi
