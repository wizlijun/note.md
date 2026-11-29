#!/usr/bin/env bash
#
# Compile macOS app icon artifacts from the tracked Vault icon sources:
#   - src-tauri/icons/macos/Assets.car  Xcode 26+ layered icon (Default / Dark / Tinted / Clear)
#   - src-tauri/icons/icon.icns         Apple HIG 824/1024 multi-resolution fallback (.icns)
#
set -euo pipefail

cd "$(dirname "$0")/.."

ICON_COMPOSER="src-tauri/icons/source/Vault.icon"
APPICONSET="src-tauri/icons/macos/AppIcon.appiconset"
MACOS_OUT_DIR="src-tauri/icons/macos"
ICNS_OUT="src-tauri/icons/icon.icns"

mkdir -p "$MACOS_OUT_DIR"

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/actool" "$STAGE/Vault.iconset"
xcrun actool "$ICON_COMPOSER" \
  --compile "$STAGE/actool" \
  --platform macosx \
  --minimum-deployment-target 11.0 \
  --app-icon Vault \
  --output-partial-info-plist "$STAGE/partial.plist" >/dev/null

cp "$STAGE/actool/Assets.car" "$MACOS_OUT_DIR/Assets.car"

cp "$APPICONSET"/icon_*.png "$STAGE/Vault.iconset/"
iconutil -c icns "$STAGE/Vault.iconset" -o "$ICNS_OUT"

echo "wrote $MACOS_OUT_DIR/Assets.car and $ICNS_OUT"
