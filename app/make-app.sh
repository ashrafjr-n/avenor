#!/bin/bash
# Builds the icon app. Run it again if the avenor folder moves.
set -e
OFFICE="$(cd "$(dirname "$0")/.." && pwd)"
APP="${1:-$HOME/Desktop/AVENOR.app}"; ID=local.avenor
TMP="$(mktemp -d)"; NEW="$TMP/AVENOR.app"; ICON="$TMP/office.iconset"; mkdir -p "$ICON"
osacompile -s -o "$NEW" "$OFFICE/app/main.applescript"
for s in 16 32 128 256 512; do
  sips -z $s $s "$OFFICE/app/public/icon.png" --out "$ICON/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2)); sips -z $d $d "$OFFICE/app/public/icon.png" --out "$ICON/icon_${s}x${s}@2x.png" >/dev/null
done
R="$NEW/Contents/Resources"; rm -f "$R/applet.icns" "$R/Assets.car"; iconutil -c icns "$ICON" -o "$R/office.icns"
sed "s|__OFFICE__|$OFFICE|" "$OFFICE/app/launch.sh" > "$R/launch.sh"
P="$NEW/Contents/Info.plist"; set_key() { plutil -replace "$1" "$2" "$3" "$P"; }
set_key CFBundleIdentifier -string $ID; set_key CFBundleName -string "AVENOR"; set_key CFBundleDisplayName -string "AVENOR"
set_key CFBundleIconFile -string office; set_key CFBundleShortVersionString -string 2.0; set_key LSUIElement -bool true
set_key NSDesktopFolderUsageDescription -string "AVENOR works on the projects on your Desktop."
plutil -remove CFBundleIconName "$P" 2>/dev/null || true
codesign --force -s - "$NEW"
if [ -e "$APP" ]; then mv "$APP" "$HOME/.Trash/AVENOR $(date +%Y%m%d-%H%M%S).app"; fi
mv "$NEW" "$APP"
# macOS ties the Desktop permission to the old signature and would refuse silently: make it ask again.
tccutil reset SystemPolicyDesktopFolder $ID >/dev/null 2>&1 || true
echo "done: $APP"
