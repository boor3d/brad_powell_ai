#!/usr/bin/env bash
# Builds Resume Studio.app and installs it in ~/Applications.
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="$PWD"
NAME="Resume Studio"; ID="local.brad-powell.resume-studio"
DEST="${APP_DIR:-$HOME/Applications}/$NAME.app"
NODE="$(command -v node)" || { echo "Install Node.js first."; exit 1; }
xcrun --find swiftc >/dev/null 2>&1 || { echo "Install Apple's command line tools first: xcode-select --install"; exit 1; }
[ -x .tools/tectonic ] || bash scripts/setup.sh

if [ -e "$DEST" ] && [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$DEST/Contents/Info.plist" 2>/dev/null)" != "$ID" ]; then
  echo "A different app is already at $DEST. Move it, then try again."; exit 1
fi
if pgrep -f "$DEST/Contents/MacOS/" >/dev/null; then echo "Quit $NAME, then try again."; exit 1; fi

OUT="$PROJECT/.build/app/$NAME.app"
rm -rf "$PROJECT/.build/app"; mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
xcrun swiftc -O -swift-version 5 -o "$OUT/Contents/MacOS/ResumeStudio" studio/app/main.swift

SET="$PROJECT/.build/app/icon.iconset"; mkdir -p "$SET"
for s in 16 32 128 256 512; do
  sips -z $s $s studio/app/icon.png --out "$SET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) studio/app/icon.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$OUT/Contents/Resources/icon.icns"

P="$OUT/Contents/Info.plist"
plutil -create xml1 "$P"
add() { plutil -insert "$1" "-$2" "$3" "$P"; }
add CFBundleName string "$NAME"; add CFBundleDisplayName string "$NAME"; add CFBundleIdentifier string "$ID"
add CFBundleExecutable string ResumeStudio; add CFBundleIconFile string icon; add CFBundlePackageType string APPL
add CFBundleShortVersionString string 1.0; add CFBundleVersion string 1; add LSMinimumSystemVersion string 13.0
add NSHighResolutionCapable bool YES
add NSAppTransportSecurity json '{"NSAllowsLocalNetworking":true}'
add StudioProject string "$PROJECT"; add StudioNode string "$NODE"
codesign --force --sign - "$OUT" 2>/dev/null

mkdir -p "$(dirname "$DEST")"; rm -rf "$DEST"; cp -R "$OUT" "$DEST"
echo "Installed: $DEST"
