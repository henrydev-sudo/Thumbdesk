#!/bin/bash
# ThumbDesk as an installed Mac app: a background service that starts at login, an updater
# that follows the installed branch on GitHub, and an icon in Applications.
#
#   thumbdesk.sh install     set everything up (called by scripts/setup-mac.sh)
#   thumbdesk.sh open        what the ThumbDesk icon does: wait for the app, open the browser
#   thumbdesk.sh status      version, service state and address
#   thumbdesk.sh restart     restart the service
#   thumbdesk.sh stop        stop the service until the next login or `open`
#   thumbdesk.sh uninstall   remove the service and the icon; the folder and the data stay
#   thumbdesk.sh run         (launchd) the service itself
#   thumbdesk.sh update      (launchd, every few minutes) install a new version if there is one
#
# Written for the bash 3.2 that macOS ships. Nothing here needs an admin password.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE="${THUMBDESK_STATE_DIR:-$HOME/.thumbdesk}"
LOGS="${THUMBDESK_LOG_DIR:-$HOME/Library/Logs/ThumbDesk}"
LAUNCH_AGENTS="${THUMBDESK_LAUNCH_AGENTS_DIR:-$HOME/Library/LaunchAgents}"
LABEL="com.diginovate.thumbdesk"
UPDATE_LABEL="$LABEL.update"
BOOTSTRAP="$STATE/service.sh"
UPDATE_EVERY_SECONDS=300
MAX_LOG_BYTES=20000000
# How long an update waits for the agents to finish before it restarts the app anyway.
MAX_BUSY_WAIT_SECONDS=1200
# Installs made before 12/2026 follow this branch; the updater moves them to main.
RETIRED_BRANCH="claude/compassionate-edison-3jiib4"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

mkdir -p "$STATE" "$LOGS"
cd "$ROOT" || exit 1

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

# A macOS notification. Quotes are dropped so the text cannot break the AppleScript.
notify() {
  local text
  text="$(printf '%s' "$1" | tr -d '"\\')"
  osascript -e "display notification \"$text\" with title \"ThumbDesk\"" >/dev/null 2>&1 || true
}

# The same problem is reported once, not every few minutes.
notify_once() {
  local key="$1"
  [ "$(cat "$STATE/notified" 2>/dev/null)" = "$key" ] && return 0
  printf '%s' "$key" > "$STATE/notified"
  notify "$2"
}

env_value() { grep -E "^$1=" "$ROOT/.env" 2>/dev/null | tail -1 | cut -d= -f2- || true; }
WEB_PORT="$(env_value WEB_PORT)"; WEB_PORT="${WEB_PORT:-5280}"
API_PORT="$(env_value API_PORT)"; API_PORT="${API_PORT:-3001}"
URL="http://localhost:$WEB_PORT"
HEALTH_URL="http://localhost:$API_PORT/api/health"

port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
domain() { printf 'gui/%s' "$(id -u)"; }
is_loaded() { launchctl print "$(domain)/$1" >/dev/null 2>&1; }
head_commit() { git rev-parse HEAD 2>/dev/null; }
built_commit() { cat "$STATE/built-commit" 2>/dev/null || true; }
needs_build() { [ "$(built_commit)" != "$(head_commit)" ] || [ ! -f "$ROOT/apps/web/dist/index.html" ]; }

# One build at a time: the service and the updater can both want one.
lock() {
  local dir="$STATE/build.lock" waited=0
  while ! mkdir "$dir" 2>/dev/null; do
    # A lock older than 30 minutes was left by a build that was killed.
    if [ -n "$(find "$dir" -maxdepth 0 -mmin +30 2>/dev/null)" ]; then rmdir "$dir" 2>/dev/null || true; continue; fi
    [ "$waited" -ge "${1:-900}" ] && return 1
    sleep 5; waited=$((waited + 5))
  done
  return 0
}
unlock() { rmdir "$STATE/build.lock" 2>/dev/null || true; }

# Libraries and the web build for the checked-out commit.
build_all() {
  log "building $(git rev-parse --short HEAD)"
  pnpm install --frozen-lockfile || return 1
  pnpm --filter @thumbdesk/web build || return 1
  head_commit > "$STATE/built-commit"
  date -u '+%Y-%m-%dT%H:%M:%SZ' > "$STATE/built-at"
}

ensure_docker() {
  docker info >/dev/null 2>&1 && return 0
  log "starting Docker Desktop"
  open -ga Docker >/dev/null 2>&1 || true
  local i=0
  while [ "$i" -lt 150 ]; do
    docker info >/dev/null 2>&1 && return 0
    sleep 2; i=$((i + 1))
  done
  return 1
}

rotate_log() {
  local file="$LOGS/$1" size
  [ -f "$file" ] || return 0
  size="$(wc -c < "$file" | tr -d ' ')"
  [ "$size" -gt "$MAX_LOG_BYTES" ] && mv -f "$file" "$file.1" && : > "$file"
  return 0
}

# ----- AI gateway (docs/07-mcp-gateway.md) -----

gateway_wanted() {
  [ "$(env_value TEXT_PROVIDER)" = "mcp-bridge" ] && [ -n "$(env_value REAL_AGENTS)" ]
}

# The AI gateway answers only to programs that hold this token. Each install makes its own;
# it stays in .env on this Mac.
ensure_gateway_token() {
  [ -f "$ROOT/.env" ] || return 0
  [ -n "$(env_value AI_GATEWAY_TOKEN)" ] && return 0
  local token
  token="$(openssl rand -hex 24 2>/dev/null || true)"
  [ -n "$token" ] || token="$(uuidgen | tr -d '-')$(uuidgen | tr -d '-')"
  printf '\n# Secret of the AI gateway on this Mac (made by scripts/mac/thumbdesk.sh). Do not share it.\nAI_GATEWAY_TOKEN=%s\n' "$token" >> "$ROOT/.env"
  log "made the AI gateway token"
}

# Defaults that earlier versions of this script wrote. A .env still on one of them is the
# installer's choice, not the user's, so it moves to the current default; any other value
# was set by hand and is left alone.
CURRENT_REAL_AGENTS="brief,research,idea,layout,text,retouch,color,critic,coach,chat"
OLD_REAL_AGENTS="brief,idea,layout,text,retouch,color,critic,chat brief,research,idea,layout,text,retouch,color,critic,chat"
ensure_default_agents() {
  [ -f "$ROOT/.env" ] || return 0
  local now old found=""
  now="$(env_value REAL_AGENTS)"
  for old in $OLD_REAL_AGENTS; do
    [ "$now" = "$old" ] && found="$old"
  done
  [ -n "$found" ] || return 0
  sed "s/^REAL_AGENTS=$found\$/REAL_AGENTS=$CURRENT_REAL_AGENTS/" "$ROOT/.env" > "$ROOT/.env.new" || { rm -f "$ROOT/.env.new"; return 0; }
  # Written back in place so the file keeps its owner and mode.
  cat "$ROOT/.env.new" > "$ROOT/.env"
  rm -f "$ROOT/.env.new"
  log "turned on the agents added since this install (Research scores references, Coach proposes lessons)"
}

# Claude Code answers the agents (signed in with the user's Claude account, no API key).
find_claude() {
  local dir
  for dir in "$(dirname "$(command -v claude 2>/dev/null || echo /nonexistent/x)")" "$HOME/.local/bin" "$HOME/.claude/local" /opt/homebrew/bin /usr/local/bin; do
    [ -x "$dir/claude" ] && { printf '%s' "$dir/claude"; return 0; }
  done
  return 1
}

# Installs Claude Code when it is missing and asks the user to sign in when needed. Never
# stops the install: without it the app still opens and says "AI not connected".
ensure_claude() {
  gateway_wanted || return 0
  local claude
  if ! claude="$(find_claude)"; then
    if [ "${THUMBDESK_SKIP_CLAUDE_INSTALL:-}" = "1" ]; then return 0; fi
    echo "Cài Claude Code (AI trả lời các agent, dùng tài khoản Claude của bạn, không cần khóa API)"
    curl -fsSL https://claude.ai/install.sh | bash >/dev/null 2>&1 || true
    if ! claude="$(find_claude)"; then
      echo "Chưa cài được Claude Code. ThumbDesk vẫn mở được; mục AI trên thanh trên cùng sẽ báo cách kết nối."
      return 0
    fi
    echo "Đã cài Claude Code: $claude"
  fi
  if "$claude" auth status >/dev/null 2>&1; then
    echo "  AI:        Claude Code đã đăng nhập; ThumbDesk tự gọi khi agent cần"
  else
    echo "  AI:        Claude Code chưa đăng nhập. Một cửa sổ Terminal mở ra: bạn đăng nhập tài khoản Claude một lần rồi đóng cửa sổ."
    [ "${THUMBDESK_SKIP_CLAUDE_INSTALL:-}" = "1" ] || osascript -e "tell application \"Terminal\" to do script \"'$claude' auth login\"" >/dev/null 2>&1 || true
  fi
}

# ----- cut-outs on this Mac -----

# Builds scripts/mac/cutout.swift into a small program that lifts the subject of a photo
# with the Vision framework of macOS 14 and later: real cut-outs with no online service.
# When it cannot be built or does not work on this macOS, cut-outs stay simulated.
# Runs a command and stops it after a number of seconds (macOS has no `timeout` program).
# Returns 124 when it had to stop the command.
run_limited() {
  local limit="$1" waited=0 pid
  shift
  "$@" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$limit" ]; then
      kill -9 "$pid" 2>/dev/null
      wait "$pid" 2>/dev/null
      return 124
    fi
    sleep 1
    waited=$((waited + 1))
  done
  wait "$pid"
}

ensure_cutout_tool() {
  local source="$ROOT/scripts/mac/cutout.swift" out="$STATE/bin/thumbdesk-cutout" code
  [ -f "$source" ] || return 0
  local skip="$STATE/bin/cutout-skipped"
  if [ -x "$out" ] && [ ! "$source" -nt "$out" ]; then return 0; fi
  # Tried this source already and it cannot work on this Mac: do not rebuild at every start.
  if [ -f "$skip" ] && [ ! "$source" -nt "$skip" ]; then return 0; fi
  # /usr/bin/swiftc exists on every Mac and asks to install the developer tools when they
  # are missing; only call it when they are there.
  if ! xcode-select -p >/dev/null 2>&1 || ! command -v swiftc >/dev/null 2>&1; then
    log "no Swift compiler; cut-outs stay simulated"
    return 0
  fi
  mkdir -p "$STATE/bin"
  # Both steps have a time limit: a build or a trial that hangs must never keep ThumbDesk from starting.
  if ! run_limited 300 swiftc -O "$source" -o "$out.new" >"$LOGS/cutout-build.log" 2>&1; then
    rm -f "$out.new"
    touch "$skip"
    log "the cut-out tool did not build (see $LOGS/cutout-build.log); cut-outs stay as they were"
    return 0
  fi
  # A trial run: 0 (cut) and 5 (no subject in this picture) both mean the tool works here.
  run_limited 90 "$out.new" "$ROOT/scripts/mac/icon.png" "$STATE/cutout-trial.png" >/dev/null 2>&1; code=$?
  rm -f "$STATE/cutout-trial.png"
  if [ "$code" = "0" ] || [ "$code" = "5" ]; then
    mv -f "$out.new" "$out"
    rm -f "$skip"
    log "built the cut-out tool"
  else
    rm -f "$out.new" "$out"
    touch "$skip"
    log "the cut-out tool does not work on this macOS (code $code); cut-outs stay simulated"
  fi
}

# ----- run: the service launchd keeps alive -----

# Stops a process and everything it started, children first.
kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

cmd_run() {
  rotate_log app.log
  log "service starting in $ROOT"
  if ! ensure_docker; then
    notify_once "docker" "Docker Desktop chưa chạy nên ThumbDesk chưa mở được. Bạn mở Docker Desktop; ThumbDesk sẽ tự thử lại."
    log "Docker is not running; launchd will try again"
    sleep 30
    exit 1
  fi
  docker compose up -d --wait postgres || { log "PostgreSQL did not start"; sleep 30; exit 1; }

  if needs_build; then
    lock || { log "another build is still running"; sleep 30; exit 1; }
    if needs_build && ! build_all; then
      unlock
      notify_once "build:$(head_commit)" "ThumbDesk chưa dựng được bản mới. Xem $LOGS/app.log."
      log "build failed; waiting 5 minutes before the next try"
      sleep 300
      exit 1
    fi
    unlock
  fi
  pnpm db:migrate || { log "database migration failed"; sleep 60; exit 1; }
  if [ "$(cat "$STATE/seeded-commit" 2>/dev/null)" != "$(head_commit)" ]; then
    pnpm db:seed && head_commit > "$STATE/seeded-commit"
  fi

  # Ports held by the instance launchd just stopped are free within a few seconds.
  local i=0
  while { port_busy "$WEB_PORT" || port_busy "$API_PORT"; } && [ "$i" -lt 15 ]; do sleep 2; i=$((i + 1)); done
  if port_busy "$WEB_PORT" || port_busy "$API_PORT"; then
    notify_once "ports" "Cổng $WEB_PORT hoặc $API_PORT đang có chương trình khác dùng nên ThumbDesk chưa mở được. Nếu ThumbDesk đang chạy trong một cửa sổ Terminal, bạn bấm Ctrl+C ở đó."
    log "port $WEB_PORT or $API_PORT is in use by another program"
    sleep 30
    exit 1
  fi

  ensure_gateway_token
  ensure_default_agents
  ensure_cutout_tool
  APP_VERSION="$(git rev-parse --short HEAD)"
  APP_BUILT_AT="$(cat "$STATE/built-at" 2>/dev/null || true)"
  export APP_VERSION APP_BUILT_AT WEB_PORT API_PORT
  : > "$STATE/notified"
  log "starting version $APP_VERSION at $URL"
  pnpm --filter @thumbdesk/api start &
  local api=$!
  pnpm --filter @thumbdesk/web start &
  local web=$!
  # pnpm does not pass a stop on to the program it started, so stop the whole tree.
  trap 'kill_tree "$api"; kill_tree "$web"; exit 0' TERM INT
  # Both parts or nothing: when one stops, stop the other and let launchd start both again.
  while kill -0 "$api" 2>/dev/null && kill -0 "$web" 2>/dev/null; do sleep 2; done
  log "a part of ThumbDesk stopped; restarting"
  kill_tree "$api"; kill_tree "$web"
  exit 1
}

# ----- update: follow the installed branch -----

cmd_update() {
  rotate_log update.log
  local branch remote local_head
  branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
  [ -n "$branch" ] && [ "$branch" != "HEAD" ] || { log "not on a branch; nothing to follow"; exit 0; }
  # The first install branch was merged into main (12/2026) and is retired: move to main once.
  if [ "$branch" = "$RETIRED_BRANCH" ]; then
    git fetch --quiet origin main 2>/dev/null || exit 0
    if [ -z "$(git status --porcelain --untracked-files=no)" ] && git merge-base --is-ancestor "$(head_commit)" FETCH_HEAD; then
      git checkout --quiet -B main FETCH_HEAD || { log "could not move to main"; exit 1; }
      log "moved from $RETIRED_BRANCH to main"
      branch=main
    else
      notify_once "retired-branch" "ThumbDesk đã chuyển sang nhánh main nhưng máy này chưa tự chuyển được. Bạn chạy lại lệnh cài đặt."
      log "could not move from $RETIRED_BRANCH to main (edited files or local commits)"
      exit 0
    fi
  fi
  # No network is normal (laptop on the road): try again next time, quietly.
  git fetch --quiet origin "$branch" 2>/dev/null || exit 0
  remote="$(git rev-parse FETCH_HEAD)"
  local_head="$(head_commit)"

  if [ "$remote" != "$local_head" ]; then
    if ! git merge-base --is-ancestor "$local_head" "$remote"; then
      # Never throw local commits away: this needs a person.
      notify_once "diverged:$remote" "ThumbDesk không tự cập nhật được vì bản trên máy khác với bản trên GitHub. Bạn chạy lại lệnh cài đặt."
      log "local $local_head is not behind $remote; not updating"
      exit 0
    fi
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
      notify_once "dirty:$remote" "ThumbDesk có bản mới nhưng chưa cài, vì có file trong thư mục cài đặt đã bị sửa. Bạn chạy lại lệnh cài đặt để cài bản mới."
      log "tracked files were changed by hand; not updating"
      exit 0
    fi
    log "updating $(git rev-parse --short "$local_head") -> $(git rev-parse --short "$remote")"
    git merge --ff-only --quiet FETCH_HEAD || { log "merge failed"; exit 1; }
  fi

  needs_build || exit 0
  lock 60 || { log "another build is running; next time"; exit 0; }
  if ! build_all; then
    unlock
    notify_once "build:$(head_commit)" "ThumbDesk có bản mới nhưng dựng chưa được, nên vẫn chạy bản cũ. Xem $LOGS/update.log."
    log "build failed; the running version stays"
    exit 1
  fi
  unlock

  # The new files are ready. Restart when no agent is working, so no run is cut off.
  local waited=0
  while curl -fs "$HEALTH_URL" 2>/dev/null | grep -q '"isBusy":true'; do
    [ "$waited" -ge "$MAX_BUSY_WAIT_SECONDS" ] && break
    [ "$waited" -eq 0 ] && log "agents are working; waiting before the restart"
    sleep 10; waited=$((waited + 10))
  done
  if is_loaded "$LABEL"; then
    launchctl kickstart -k "$(domain)/$LABEL" >/dev/null 2>&1 || log "could not restart the service"
  fi
  local subject
  subject="$(git log -1 --pretty=%s | cut -c1-80)"
  log "installed $(git rev-parse --short HEAD): $subject"
  notify "Đã cập nhật: $subject. Bạn tải lại trang ThumbDesk để dùng bản mới."
}

# ----- open: the ThumbDesk icon -----

cmd_open() {
  if ! is_loaded "$LABEL" && [ -f "$LAUNCH_AGENTS/$LABEL.plist" ]; then
    launchctl bootstrap "$(domain)" "$LAUNCH_AGENTS/$LABEL.plist" >/dev/null 2>&1 || true
  fi
  if ! curl -fs "$HEALTH_URL" >/dev/null 2>&1; then
    notify "ThumbDesk đang khởi động. Trình duyệt sẽ tự mở khi sẵn sàng."
    local i=0
    while ! curl -fs "$HEALTH_URL" >/dev/null 2>&1; do
      if [ "$i" -ge 120 ]; then
        osascript -e "display dialog \"ThumbDesk chưa chạy được sau 4 phút. Kiểm tra Docker Desktop đã mở chưa, rồi bấm biểu tượng ThumbDesk lần nữa. Nhật ký: $LOGS/app.log\" with title \"ThumbDesk\" buttons {\"OK\"} default button 1" >/dev/null 2>&1 || true
        exit 1
      fi
      sleep 2; i=$((i + 1))
    done
  fi
  open "$URL"
  # The app calls Claude Code by itself; say so only when it cannot.
  if gateway_wanted && curl -fs "http://localhost:$API_PORT/api/ai-gateway/status" 2>/dev/null | grep -q '"state":"not_connected"'; then
    notify_once "ai" "ThumbDesk chưa kết nối được AI. Bấm vào mục AI trên thanh trên cùng của ThumbDesk để xem cách sửa."
  fi
}

# ----- install / uninstall -----

write_plist() {
  local label="$1" command="$2" extra="$3" log_file="$4"
  cat > "$LAUNCH_AGENTS/$label.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$BOOTSTRAP</string><string>$command</string></array>
  <key>RunAtLoad</key><true/>
$extra
  <key>StandardOutPath</key><string>$LOGS/$log_file</string>
  <key>StandardErrorPath</key><string>$LOGS/$log_file</string>
</dict>
</plist>
EOF
}

# The folders of the tools the service needs, as found by the shell running the installer.
service_path() {
  local out="$STATE/bin" tool dir
  for tool in node git docker claude; do
    dir="$(dirname "$(command -v "$tool" 2>/dev/null || echo /usr/bin/x)")"
    case ":$out:" in *":$dir:"*) ;; *) out="$out:$dir" ;; esac
  done
  printf '%s:/Applications/Docker.app/Contents/Resources/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' "$out"
}

# launchd starts with an almost empty PATH and may start before an external disk is
# connected, so it runs this small file from the home folder, which waits for the install
# folder and then hands over to the script inside it.
write_bootstrap() {
  cat > "$BOOTSTRAP" <<EOF
#!/bin/bash
# Written by the ThumbDesk installer (scripts/mac/thumbdesk.sh install). Do not edit.
export PATH="$(service_path)"
ROOT="$ROOT"
SCRIPT="\$ROOT/scripts/mac/thumbdesk.sh"
waited=0
until [ -f "\$SCRIPT" ]; do
  case "\${1:-}" in
    update) exit 0 ;;
    open)
      if [ "\$waited" -ge 20 ]; then
        osascript -e "display dialog \"Không thấy thư mục ThumbDesk ở \$ROOT. Nếu thư mục nằm trên ổ đĩa ngoài, bạn cắm ổ đĩa rồi mở lại.\" with title \"ThumbDesk\" buttons {\"OK\"} default button 1" >/dev/null 2>&1
        exit 1
      fi ;;
  esac
  [ \$((waited % 60)) -eq 0 ] && echo "\$(date '+%Y-%m-%d %H:%M:%S') waiting for \$ROOT (is the disk connected, and may this Mac's background items read it?)"
  sleep 5; waited=\$((waited + 5))
done
exec /bin/bash "\$SCRIPT" "\$@"
EOF
  chmod +x "$BOOTSTRAP"
}

# ThumbDesk.app: a folder macOS shows as an app. Its program is one line that calls `open`.
write_app() {
  local apps="/Applications" app resources iconset size
  [ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; }
  app="$apps/ThumbDesk.app"
  resources="$app/Contents/Resources"
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS" "$resources"
  cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ThumbDesk</string>
  <key>CFBundleDisplayName</key><string>ThumbDesk</string>
  <key>CFBundleIdentifier</key><string>$LABEL.launcher</string>
  <key>CFBundleExecutable</key><string>ThumbDesk</string>
  <key>CFBundleIconFile</key><string>ThumbDesk</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
EOF
  cat > "$app/Contents/MacOS/ThumbDesk" <<EOF
#!/bin/bash
exec /bin/bash "$BOOTSTRAP" open
EOF
  chmod +x "$app/Contents/MacOS/ThumbDesk"
  # The icon, in the sizes macOS asks for. Without it the app still works, with a plain icon.
  iconset="$STATE/ThumbDesk.iconset"
  rm -rf "$iconset"; mkdir -p "$iconset"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$ROOT/scripts/mac/icon.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null 2>&1 || true
    sips -z "$((size * 2))" "$((size * 2))" "$ROOT/scripts/mac/icon.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
  done
  iconutil -c icns "$iconset" -o "$resources/ThumbDesk.icns" >/dev/null 2>&1 || true
  rm -rf "$iconset"
  touch "$app"
  printf '%s' "$app" > "$STATE/app-path"
}

unload() {
  launchctl bootout "$(domain)/$UPDATE_LABEL" >/dev/null 2>&1 || true
  launchctl bootout "$(domain)/$LABEL" >/dev/null 2>&1 || true
}

# True when a folder is a ThumbDesk checkout or one of its packages.
is_thumbdesk_dir() {
  [ -n "$1" ] && [ -f "$1/package.json" ] && grep -Eq '"name": *"(thumbdesk|@thumbdesk/[a-z]+)"' "$1/package.json"
}
process_dir() { lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1; }
listeners() { lsof -nP -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null; }
ports_free() {
  local i=0
  while port_busy "$WEB_PORT" || port_busy "$API_PORT"; do
    [ "$i" -ge "$1" ] && return 1
    sleep 1; i=$((i + 1))
  done
  return 0
}

# The top of the ThumbDesk run a listener belongs to: up through the node and sh parents that
# work in a ThumbDesk folder, and no further, so the Terminal's own shell is never touched.
run_root() {
  local pid="$1" parent name
  while :; do
    parent="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
    [ -n "$parent" ] && [ "$parent" -gt 1 ] || break
    name="$(ps -o comm= -p "$parent" 2>/dev/null)"
    case "${name##*/}" in node|sh|pnpm) ;; *) break ;; esac
    is_thumbdesk_dir "$(process_dir "$parent")" || break
    pid="$parent"
  done
  printf '%s' "$pid"
}

# A ThumbDesk still running in a Terminal window (the earlier `pnpm dev` way) holds the ports
# the service needs and keeps showing the old version. Stop that whole run, as Ctrl+C in its
# window would. A program that is not ThumbDesk is left alone. Returns 0 when something was
# stopped.
stop_foreground_run() {
  local port pid found=1
  for port in "$WEB_PORT" "$API_PORT"; do
    for pid in $(listeners "$port"); do
      is_thumbdesk_dir "$(process_dir "$pid")" || continue
      kill_tree "$(run_root "$pid")"
      found=0
    done
  done
  return $found
}

cmd_install() {
  [ "$(uname)" = "Darwin" ] || { echo "The installed form is for macOS." >&2; exit 1; }
  [ -f "$ROOT/.env" ] || cp "$ROOT/.env.example" "$ROOT/.env"
  ensure_gateway_token >/dev/null
  ensure_default_agents >/dev/null
  mkdir -p "$LAUNCH_AGENTS"
  unload
  if ! ports_free 5; then
    stop_foreground_run && echo "Đã tắt bản ThumbDesk đang chạy ở cửa sổ Terminal khác. Bạn đóng cửa sổ đó được."
    ports_free 10 || { stop_foreground_run; ports_free 10; } || true
  fi
  local port pid
  for port in "$WEB_PORT" "$API_PORT"; do
    for pid in $(listeners "$port"); do
      echo "Cổng $port vẫn đang bận: $(ps -o comm= -p "$pid" 2>/dev/null) (PID $pid), chạy từ thư mục $(process_dir "$pid")." >&2
      echo "Bạn tắt chương trình đó, hoặc đổi WEB_PORT / API_PORT trong $ROOT/.env, rồi chạy lại lệnh cài đặt." >&2
      exit 1
    done
  done
  if needs_build; then
    echo "Dựng ThumbDesk (lần đầu mất khoảng một phút)"
    build_all || { echo "Dựng ThumbDesk không thành công. Xem thông báo lỗi ở trên." >&2; exit 1; }
  fi
  ensure_cutout_tool >/dev/null
  write_bootstrap
  write_plist "$LABEL" run "  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>20</integer>" app.log
  write_plist "$UPDATE_LABEL" update "  <key>StartInterval</key><integer>$UPDATE_EVERY_SECONDS</integer>" update.log
  write_app
  launchctl bootstrap "$(domain)" "$LAUNCH_AGENTS/$LABEL.plist" || { echo "macOS không nhận dịch vụ ThumbDesk (launchctl bootstrap)." >&2; exit 1; }
  launchctl bootstrap "$(domain)" "$LAUNCH_AGENTS/$UPDATE_LABEL.plist" || true
  echo
  echo "Đã cài ThumbDesk: $(cat "$STATE/app-path")"
  echo "  Bản:       $(git rev-parse --short HEAD) · $(git log -1 --pretty=%s | cut -c1-70)"
  echo "  Mở:        bấm biểu tượng ThumbDesk trong Applications (kéo vào Dock nếu muốn), hoặc vào $URL"
  echo "  Chạy nền:  tự bật khi bạn đăng nhập máy, không cần giữ cửa sổ Terminal"
  echo "  Cập nhật:  tự kiểm tra GitHub mỗi $((UPDATE_EVERY_SECONDS / 60)) phút và tự cài bản mới"
  echo "  Nhật ký:   $LOGS"
  if [ -x "$STATE/bin/thumbdesk-cutout" ]; then
    echo "  Cắt nền:   làm ngay trên máy này (macOS), không cần dịch vụ ngoài"
  else
    echo "  Cắt nền:   máy này chưa cắt nền thật được (cần macOS 14 trở lên); bạn tải ảnh PNG nền trong suốt"
  fi
  ensure_claude
  cmd_open
}

cmd_uninstall() {
  unload
  rm -f "$LAUNCH_AGENTS/$LABEL.plist" "$LAUNCH_AGENTS/$UPDATE_LABEL.plist" "$BOOTSTRAP"
  local app
  app="$(cat "$STATE/app-path" 2>/dev/null || true)"
  case "$app" in */ThumbDesk.app) rm -rf "$app" ;; esac
  echo "Đã gỡ dịch vụ và biểu tượng ThumbDesk. Thư mục $ROOT và dữ liệu vẫn còn nguyên."
}

cmd_status() {
  echo "Folder:   $ROOT"
  echo "Version:  $(git rev-parse --short HEAD 2>/dev/null) · $(git log -1 --pretty=%s 2>/dev/null | cut -c1-70)"
  echo "Built:    $(built_commit | cut -c1-7) at $(cat "$STATE/built-at" 2>/dev/null || echo '-')"
  if is_loaded "$LABEL"; then echo "Service:  loaded"; else echo "Service:  not loaded"; fi
  if is_loaded "$UPDATE_LABEL"; then echo "Updater:  every $((UPDATE_EVERY_SECONDS / 60)) minutes"; else echo "Updater:  not loaded"; fi
  if curl -fs "$HEALTH_URL" >/dev/null 2>&1; then echo "App:      answering at $URL"; else echo "App:      not answering at $URL"; fi
  echo "Logs:     $LOGS"
}

case "${1:-}" in
  run) cmd_run ;;
  update) cmd_update ;;
  open) cmd_open ;;
  install) cmd_install ;;
  uninstall) cmd_uninstall ;;
  status) cmd_status ;;
  restart) launchctl kickstart -k "$(domain)/$LABEL" ;;
  stop) launchctl bootout "$(domain)/$LABEL" ;;
  *) sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
