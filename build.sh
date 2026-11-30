#!/bin/bash
# Build Virk.app.   ./build.sh          -> dist.noindex/mac-arm64/Virk.app
#                   ./build.sh install  -> also copy to /Applications and open it
#                   ./build.sh dev      -> run from source
#                   ./build.sh dmg      -> also make a .dmg for a GitHub release
set -euo pipefail
cd "$(dirname "$0")"

[ -d node_modules ] || npm install

if [ "${1:-}" = "dev" ]; then exec npx electron . "${@:2}"; fi

mkdir -p build
swift tools/make-icon.swift build/icon.iconset
iconutil -c icns build/icon.iconset -o build/icon.icns

rm -rf dist.noindex   # .noindex keeps Spotlight from listing a second Virk
npx electron-builder --mac dir --arm64
APP="dist.noindex/mac-arm64/Virk.app"
codesign --force --deep --sign - "$APP"
echo "Built $APP"

if [ "${1:-}" = "install" ]; then
  osascript -e 'quit app "Virk"' 2>/dev/null || true
  sleep 1
  rm -rf /Applications/Virk.app
  cp -R "$APP" /Applications/
  open /Applications/Virk.app
  echo "Installed /Applications/Virk.app"
fi

if [ "${1:-}" = "dmg" ]; then
  VER=$(node -p "require('./package.json').version")
  DMG="dist.noindex/Virk-$VER-arm64.dmg"
  rm -f "$DMG"
  hdiutil create -volname Virk -srcfolder "$APP" -ov -format UDZO "$DMG" >/dev/null
  echo "Built $DMG"
fi
