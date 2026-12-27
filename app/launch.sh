#!/bin/bash
# Starts the office if it is not running, then opens its window. Runs inside the icon app.
OFFICE="__OFFICE__"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
URL="http://127.0.0.1:4318"
fail() { echo "$1" >&2; exit 1; }
up() { /usr/bin/curl -s -m 2 "$URL/health" | /usr/bin/grep -q avenor; }
/bin/ls "$OFFICE" >/dev/null 2>&1; cd "$OFFICE" 2>/dev/null || fail "The avenor folder was not found. If you moved it, run npm run app inside its app folder."
mkdir -p data 2>/dev/null
( : >>data/server.log ) 2>/dev/null || fail "macOS is blocking the Desktop. In System Settings, Privacy & Security, Files & Folders, turn on Desktop for AVENOR."
if ! up; then
  command -v node >/dev/null || fail "Node is not installed on this Mac."
  chmod 700 data
  [ "$(/usr/bin/stat -f %z data/server.log)" -gt 5000000 ] && mv data/server.log data/server.old.log
  nohup node --env-file-if-exists=app/.env app/server.mjs >>data/server.log 2>&1 </dev/null &
  for _ in $(seq 1 60); do up && break; sleep 0.25; done
  up || fail "The server did not start. Details are in data/server.log inside avenor."
fi
LINK="$URL/open?k=$(cat data/token)"
for B in "Google Chrome" "Brave Browser"; do
  if [ -d "/Applications/$B.app" ]; then /usr/bin/open -na "$B" --args --app="$LINK"; exit; fi
done
/usr/bin/open "$LINK"
