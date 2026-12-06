#!/bin/zsh
# SpeakLoop 메뉴 막대 앱 만들기 · 설치
#   ./mac/build.sh  →  ~/Applications/SpeakLoop.app (+ 바탕화면 바로가기) 를 만들고 켠다.
# 필요한 것: Xcode 명령줄 도구(swiftc) — Homebrew 를 설치했다면 이미 있다.
set -e
HERE="${0:A:h}"
ROOT="${HERE:h}"
OUT="$HERE/build/SpeakLoop.app"
DEST="$HOME/Applications/SpeakLoop.app"
VERSION="$(grep -o "APP_VERSION: '[0-9.]*'" "$ROOT/docs/js/core.js" | grep -o "[0-9.]*" || echo 1.0)"

echo "SpeakLoop 메뉴 막대 앱을 만드는 중…"
[[ "$OUT" == */mac/build/SpeakLoop.app ]] && rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
swiftc -O -o "$OUT/Contents/MacOS/SpeakLoop" "$HERE/SpeakLoop.swift" \
  -framework Cocoa -framework CoreImage -framework ServiceManagement 2>&1 | grep -v "^$" || true
[[ -x "$OUT/Contents/MacOS/SpeakLoop" ]] || { echo "앱을 만들지 못했어요 (swiftc)"; exit 1; }

# 앱 아이콘 (사이트 아이콘으로)
TMP="$(mktemp -d)"
ICONSET="$TMP/SpeakLoop.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/docs/icons/icon-512.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2)); [[ $d -gt 512 ]] && d=512
  sips -z $d $d "$ROOT/docs/icons/icon-512.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$OUT/Contents/Resources/SpeakLoop.icns"

cat > "$OUT/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.speakloop.menubar</string>
  <key>CFBundleName</key><string>SpeakLoop</string>
  <key>CFBundleDisplayName</key><string>SpeakLoop</string>
  <key>CFBundleExecutable</key><string>SpeakLoop</string>
  <key>CFBundleIconFile</key><string>SpeakLoop</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>SpeakLoopRoot</key><string>$ROOT</string>
</dict></plist>
PLIST
codesign --force --sign - "$OUT" >/dev/null 2>&1 || true

# 설치: 켜져 있으면 끄고 바꾼 뒤 다시 켠다
if pgrep -xq SpeakLoop; then
  osascript -e 'quit app "SpeakLoop"' >/dev/null 2>&1 || true
  for i in {1..20}; do pgrep -xq SpeakLoop || break; sleep 0.3; done
fi
mkdir -p "$HOME/Applications"
[[ "$DEST" == */Applications/SpeakLoop.app ]] && rm -rf "$DEST"
cp -R "$OUT" "$DEST"
ln -sfn "$DEST" "$HOME/Desktop/SpeakLoop.app" 2>/dev/null || true
echo "✓ 설치했어요: $DEST (바탕화면에도 SpeakLoop 가 생겼어요)"
[[ "$1" == "--no-open" ]] || open "$DEST"
