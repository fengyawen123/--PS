#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
node src/build.cjs
app="$PWD/光屿.app"
args=()
if [[ "${1:-}" == "--test" ]]; then
  app="$(mktemp -d "${TMPDIR:-/tmp}/guangyu.XXXXXXXX")/光屿.app"
  args=(-D TEST_HOST mac/tests/Smoke.swift)
fi
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -swift-version 5 -target arm64-apple-macos14.0 -O -module-cache-path "${TMPDIR:-/tmp}/guangyu-modules" mac/main.swift mac/VisionCutout.swift mac/RecoveryStore.swift ${args[@]+"${args[@]}"} -o "$app/Contents/MacOS/Guangyu"
cp mac/Info.plist "$app/Contents/Info.plist"
cp mac/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp 光屿图片编辑器.html "$app/Contents/Resources/Editor.html"
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict --deep --verbose=2 "$app"
echo "$app"
