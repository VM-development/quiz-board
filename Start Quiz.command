#!/bin/bash
# Quiz Board launcher: double-click in Finder. Runs with macOS /bin/bash 3.2.
# Env: QUIZ_NO_OPEN=1 (no browsers), QUIZ_NO_SETUP=1 (skip install/build), QUIZ_DATA_DIR, PORT,
# PUBLIC_URL=https://... (play online through a tunnel, see README "Playing online").

cd "$(dirname "$0")" || exit 1
printf '\033]0;Quiz Board\007'

pause() { [ -t 0 ] && read -r -p "Press Enter to close." _; }
fail() { echo; echo "$1"; pause; exit 1; }

# 1. Node 22
export PATH="/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:/opt/homebrew/bin:$PATH"
major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)
if [ -z "$major" ] || [ "$major" -lt 22 ]; then
  msg="Quiz Board needs Node 22. Install it with: brew install node@22"
  command -v brew >/dev/null || msg="$msg
Homebrew is not installed. Install it first (see https://brew.sh):
  /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
  fail "$msg"
fi

if [ -z "$QUIZ_NO_SETUP" ]; then
  # 2. Install
  if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
    echo "Installing (needs internet once)…"
    npm ci --prefer-offline --no-audit --no-fund || fail "Installing failed. The first run needs an internet connection to download what Quiz Board needs; connect and try again."
  fi
  # 3. Build
  if [ ! -f web/dist/index.html ] || [ -n "$(find web/src shared/src web/index.html web/vite.config.ts package-lock.json -newer web/dist/index.html 2>/dev/null | head -1)" ]; then
    npm run build || fail "Building the web app failed (see the error above)."
  fi
fi

data_dir="${QUIZ_DATA_DIR:-$PWD/data}"
log=$(mktemp -t quiz-board) || fail "Could not create a temporary log file."

open_windows() {
  host=
  i=0
  while [ -z "$host" ] && [ $i -lt 40 ]; do
    sleep 0.5
    host=$(sed -n 's/^  Host:   \(http:\/\/localhost:[0-9]*\/host\)$/\1/p' "$log" | head -1)
    i=$((i + 1))
  done
  [ -n "$host" ] || return
  board="${host%/host}/board"
  phones=$(sed -n 's/^  Phones: //p' "$log" | head -1)
  if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --new-window "$host"
    sleep 1
    open -na "Google Chrome" --args --new-window --app="$board"
  else
    open "$host"
    open "$board"
    echo "For the full glass effect use Google Chrome."
  fi
  echo "Drag the Board window to the TV (extended display, not mirrored) and press Control+Command+F for full screen. Phones join at: $phones"
}

# 4. Restart loop. node runs directly (not via npm/npx) so $! is the server itself.
stopping=
pid=
opener=
trap 'stopping=1; [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null' INT TERM HUP
trap 'rm -f "$log"; [ -n "$awake" ] && kill "$awake" 2>/dev/null' EXIT
# Keep the Mac awake while this script runs (-w: caffeinate also ends by itself when we do).
awake=
if command -v caffeinate >/dev/null; then
  caffeinate -dimsu -w $$ &
  awake=$!
fi
while [ -z "$stopping" ]; do
  started=$(date +%s)
  node --import tsx server/src/main.ts > >(tee -ia "$log") 2>&1 &
  pid=$!
  echo "server pid $pid"
  if [ -z "$QUIZ_NO_OPEN" ] && [ -z "$opener" ]; then
    open_windows &
    opener=$!
  fi
  # wait returns early when a trap fires; keep waiting until the server is gone
  while :; do
    wait "$pid"
    code=$?
    kill -0 "$pid" 2>/dev/null || break
  done
  pid=
  [ -n "$stopping" ] || [ "$code" -eq 0 ] && break
  if [ $(($(date +%s) - started)) -lt 10 ]; then
    [ -n "$opener" ] && kill "$opener" 2>/dev/null
    fail "The server could not start (see the message above)."
  fi
  echo "The server stopped unexpectedly; restarting in 2 s…"
  sleep 2
done

[ -n "$opener" ] && kill "$opener" 2>/dev/null
echo
echo "Quiz Board stopped. Your games and scores are saved in $data_dir."
pause
exit 0
