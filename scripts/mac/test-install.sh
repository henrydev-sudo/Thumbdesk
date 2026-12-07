#!/bin/bash
# Runs the real installer on a Mac and checks the result. Made for the macOS job in
# .github/workflows/mac-install.yml: on a person's Mac it would replace their install.
#
#   test-install.sh <empty folder>
#
# Needs PostgreSQL on localhost:5432 with the role and database of .env.example, and a
# `docker` on PATH. Runs with the bash 3.2 that macOS ships, like the installer.
set -uo pipefail

[ "${CI:-}" = "true" ] || { echo "This replaces the ThumbDesk installed on this Mac. It is for CI only." >&2; exit 1; }
TARGET="${1:?folder to install into}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SETUP="$HERE/../setup-mac.sh"
OUT="${RUNNER_TEMP:-/tmp}"
STATE="$HOME/.thumbdesk"
LOGS="$HOME/Library/Logs/ThumbDesk"
AGENTS="$HOME/Library/LaunchAgents"
DOMAIN="gui/$(id -u)"
LABEL="com.diginovate.thumbdesk"
export PATH="$STATE/bin:$PATH"
passed=0
failed=0

pass() { echo "PASS  $1"; passed=$((passed + 1)); }
fail() { echo "FAIL  $1"; echo "::error title=Mac install::$1"; failed=$((failed + 1)); }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi; }
wait_for() {
  local seconds="$1" i=0; shift
  until "$@" >/dev/null 2>&1; do
    [ "$i" -ge "$seconds" ] && return 1
    sleep 2; i=$((i + 2))
  done
}
thumbdesk() { /bin/bash "$TARGET/scripts/mac/thumbdesk.sh" "$@"; }
head_short() { git -C "$TARGET" rev-parse --short HEAD; }
# The version before HEAD: on a merge commit (main), the merged branch, not main's old line.
previous_version() { git -C "$TARGET" rev-parse -q --verify "HEAD^2" || git -C "$TARGET" rev-parse "HEAD~1"; }
health_version() { curl -fs http://localhost:3001/api/health | sed -E 's/.*"version":"([^"]*)".*/\1/'; }
runs_version() { [ "$(health_version)" = "$1" ]; }
api_pid() { lsof -nP -t -iTCP:3001 -sTCP:LISTEN 2>/dev/null | head -1; }
ports_free() { ! lsof -nP -iTCP:3001 -sTCP:LISTEN >/dev/null 2>&1 && ! lsof -nP -iTCP:5280 -sTCP:LISTEN >/dev/null 2>&1; }
service_runs() { launchctl print "$DOMAIN/$LABEL" | grep -q 'state = running'; }
dev_run_is_gone() { ! pgrep -f 'cli.mjs watch' >/dev/null 2>&1; }
web_answers() { curl -fs http://localhost:5280 | grep -q 'id="root"'; }
has_text() { grep -q "$1" "$2"; }

echo "macOS $(sw_vers -productVersion) on $(uname -m), bash $BASH_VERSION, node $(node -v)"

echo "::group::1. Install into an empty folder"
/bin/bash "$SETUP" "$TARGET" 2>&1 | tee "$OUT/install-1.log"
code="${PIPESTATUS[0]}"
echo "::endgroup::"
if [ "$code" = "0" ]; then pass "the install command finished"; else fail "the install command stopped with code $code"; fi
HEAD_COMMIT="$(head_short)"
check "the app answers with the installed version ($HEAD_COMMIT)" wait_for 60 runs_version "$HEAD_COMMIT"
check "the web app answers on port 5280" web_answers
check "the web app reaches the API" curl -fs http://localhost:5280/api/health
check "launchd runs the service" service_runs
check "launchd knows the updater" launchctl print "$DOMAIN/$LABEL.update"
check "the service's launchd file is valid" plutil -lint "$AGENTS/$LABEL.plist"
check "the updater's launchd file is valid" plutil -lint "$AGENTS/$LABEL.update.plist"
APP="$(cat "$STATE/app-path" 2>/dev/null || true)"
check "ThumbDesk.app exists ($APP)" test -x "$APP/Contents/MacOS/ThumbDesk"
check "ThumbDesk.app has a valid Info.plist" plutil -lint "$APP/Contents/Info.plist"
check "ThumbDesk.app has its icon" test -s "$APP/Contents/Resources/ThumbDesk.icns"
check "opening ThumbDesk.app works" open "$APP"
check "the install printed the version" has_text "Bản: *$HEAD_COMMIT" "$OUT/install-1.log"
check "a new install is recorded under the Mac account's name" has_text "^DEV_USER_NAME=\"$(id -F)\"$" "$TARGET/.env"
check "launchd could read the folder, so the install stayed in it" test "$(sed -n 's/^ROOT="\(.*\)"$/\1/p' "$STATE/service.sh")" = "$TARGET"

# The AI gateway (docs/07-mcp-gateway.md). No Claude account is signed in here, so the checks
# stop at "the app found Claude Code and would call it"; answers are tested in the API tests.
gateway_token() { sed -n 's/^AI_GATEWAY_TOKEN=//p' "$TARGET/.env" | tail -1; }
mcp_code() { curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3001/mcp -H 'content-type: application/json' "$@" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'; }
mcp_refuses() { [ "$(mcp_code "$@")" = "403" ]; }
mcp_accepts() { [ "$(mcp_code -H "authorization: Bearer $(gateway_token)")" = "200" ]; }
gateway_status() { curl -fs http://localhost:3001/api/ai-gateway/status; }
worker_found_claude() { gateway_status | grep -Eq '"worker":\{"state":"(ready|working|error)"'; }
stdio_lists_requests() {
  printf '%s\n%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"ci","version":"1"}}}' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_model_requests","arguments":{}}}' \
    | (cd "$TARGET" && node_modules/.bin/tsx apps/api/src/mcp/model-bridge-server.ts 2>/dev/null) | grep -q 'No requests are waiting'
}
check "the install made a gateway token" test "$(gateway_token | wc -c | tr -d ' ')" -ge 40
check "the gateway refuses a caller without the token" mcp_refuses
check "the gateway refuses another site's page" mcp_refuses -H "authorization: Bearer $(gateway_token)" -H 'origin: https://example.com'
check "the gateway answers a caller with the token" mcp_accepts
check "the installer put Claude Code on this Mac" test -x "$HOME/.local/bin/claude"
check "the background service found Claude Code" wait_for 20 worker_found_claude
check "the stdio MCP server reaches the gateway with the token from .env" stdio_lists_requests
echo "AI gateway: $(gateway_status)"

# Cut-outs on this Mac (scripts/mac/cutout.swift): a real photo from the ones macOS ships,
# cut by the tool itself and then through the app.
CUTOUT="$STATE/bin/thumbdesk-cutout"
check "the install built the cut-out tool" test -x "$CUTOUT"
SAMPLE=""
while IFS= read -r candidate; do
  if "$CUTOUT" "$candidate" "$OUT/cut.png" >/dev/null 2>&1; then SAMPLE="$candidate"; break; fi
done < <(find "/Library/User Pictures" -type f \( -name '*.heic' -o -name '*.tif' -o -name '*.png' -o -name '*.jpg' \) 2>/dev/null | sort | head -40)
echo "Sample photo with a subject: ${SAMPLE:-none found}"
cut_is_partly_transparent() {
  (cd "$TARGET/apps/api" && node -e '
    const sharp = require("sharp");
    sharp(process.argv[1]).stats().then((s) => {
      const alpha = s.channels[3];
      if (!alpha) process.exit(2);
      const share = alpha.mean / 255;
      console.log("subject covers", Math.round(share * 100) + "% of the picture");
      process.exit(alpha.min < 10 && alpha.max > 245 && share > 0.02 && share < 0.98 ? 0 : 1);
    }).catch(() => process.exit(3));' "$1")
}
check "the tool cut the subject out of a real photo" test -n "$SAMPLE"
check "the cut-out has a see-through background and a solid subject" cut_is_partly_transparent "$OUT/cut.png"
cut_is_partly_transparent "$OUT/cut.png" || true
app_cuts_with_the_tool() {
  local project run i
  sips -s format jpeg "$SAMPLE" --out "$OUT/sample.jpg" >/dev/null 2>&1 || return 1
  project="$(curl -fs -X POST http://localhost:3001/api/projects -H 'content-type: application/json' -d '{}' | sed -E 's/.*"data":\{"id":"([^"]*)".*/\1/')"
  curl -fs -X POST "http://localhost:3001/api/projects/$project/source-images?layerKind=character&fileName=sample.jpg" -H 'content-type: image/jpeg' --data-binary "@$OUT/sample.jpg" >/dev/null || return 1
  curl -fs -X POST "http://localhost:3001/api/projects/$project/agent-runs" -H 'content-type: application/json' -d '{"agentId":"cutout"}' >/dev/null || return 1
  i=0
  until curl -fs "http://localhost:3001/api/projects/$project" | grep -q '"cutoutMethod":"model"'; do
    [ "$i" -ge 30 ] && { curl -fs "http://localhost:3001/api/projects/$project/agent-state" | head -c 600; return 1; }
    sleep 2; i=$((i + 1))
  done
}
check "the app cuts an uploaded photo with the tool, labelled as a model cut-out" app_cuts_with_the_tool

# Idea references: a YouTube link becomes a stored thumbnail. This is the one check that
# needs youtube.com; the title comes from a second request that is best effort, so it is
# printed and not required.
REFERENCE="$OUT/idea-reference.json"
link_becomes_a_reference() {
  local project
  project="$(curl -fs -X POST http://localhost:3001/api/projects -H 'content-type: application/json' -d '{}' | sed -E 's/.*"data":\{"id":"([^"]*)".*/\1/')"
  curl -s -X POST "http://localhost:3001/api/projects/$project/idea-references" -H 'content-type: application/json' -d '{"url":"https://www.youtube.com/watch?v=jNQXAC9IVRw"}' > "$REFERENCE"
  grep -q '"youtubeVideoId":"jNQXAC9IVRw"' "$REFERENCE" || return 1
  curl -fs -o "$OUT/idea-reference.jpg" "http://localhost:3001/api/files/$(sed -E 's/.*"fileId":"([^"]*)".*/\1/' "$REFERENCE")" || return 1
  [ "$(sips -g pixelWidth "$OUT/idea-reference.jpg" | awk '/pixelWidth/ {print $2}')" -ge 480 ]
}
check "a YouTube link becomes an idea reference with the video's thumbnail" link_becomes_a_reference
echo "Idea reference: $(head -c 400 "$REFERENCE" 2>/dev/null)"
check "a new install runs the Research and Coach agents for real" has_text "^REAL_AGENTS=brief,research,idea,.*,coach,chat$" "$TARGET/.env"
thumbdesk status

echo "::group::2. The service comes back after its API stops"
before="$(api_pid)"
kill "$before"
sleep 5
check "the API answers again" wait_for 150 runs_version "$HEAD_COMMIT"
after="$(api_pid)"
if [ -n "$after" ] && [ "$after" != "$before" ]; then pass "it is a new process ($before -> $after)"; else fail "the API process did not change ($before -> $after)"; fi
check "the web app answers again" wait_for 60 web_answers
echo "::endgroup::"

echo "::group::3. The updater installs a newer version"
# A Mac that is one version behind: the folder and the record of what was built.
git -C "$TARGET" reset -q --hard "$(previous_version)"
git -C "$TARGET" rev-parse HEAD > "$STATE/built-commit"
echo "the folder is now at $(head_short), one version behind GitHub"
before="$(api_pid)"
: > "$LOGS/update.log"
launchctl kickstart "$DOMAIN/$LABEL.update"
check "the updater reports the new version" wait_for 420 has_text "installed $HEAD_COMMIT" "$LOGS/update.log"
check "the folder is at the new version" test "$(head_short)" = "$HEAD_COMMIT"
check "the app answers with the new version" wait_for 150 runs_version "$HEAD_COMMIT"
after="$(api_pid)"
if [ -n "$after" ] && [ "$after" != "$before" ]; then pass "the app was restarted ($before -> $after)"; else fail "the app was not restarted ($before -> $after)"; fi
cat "$LOGS/update.log"
echo "::endgroup::"

echo "::group::4. Install again over an old version running in a Terminal window, with an edited file"
thumbdesk uninstall
check "the ports are free after uninstall" wait_for 60 ports_free
git -C "$TARGET" reset -q --hard "$(previous_version)"
echo "# edited by hand" >> "$TARGET/README.md"
(cd "$TARGET" && nohup pnpm dev > "$OUT/dev.log" 2>&1 &)
check "the old version runs in the foreground" wait_for 180 curl -fs http://localhost:3001/api/health
check "its web app answers" wait_for 60 curl -fs http://localhost:5280
/bin/bash "$SETUP" "$TARGET" 2>&1 | tee "$OUT/install-2.log"
code="${PIPESTATUS[0]}"
if [ "$code" = "0" ]; then pass "the second install finished"; else fail "the second install stopped with code $code"; fi
check "the edited file went into a stash" has_text "thumbdesk-setup" <(git -C "$TARGET" stash list)
check "the install said it stopped the old version" has_text "Đã tắt bản ThumbDesk đang chạy" "$OUT/install-2.log"
check "the folder is at the new version" test "$(head_short)" = "$HEAD_COMMIT"
check "the old foreground run is gone" wait_for 30 dev_run_is_gone
check "launchd runs the service" wait_for 60 service_runs
check "the app answers with the new version" wait_for 150 runs_version "$HEAD_COMMIT"
check "the web app answers" wait_for 60 web_answers
echo "::endgroup::"

echo "::group::5. Background programs may not read the folder: ThumbDesk moves into the home folder"
OLD="$TARGET"
MOVED="$HOME/$(basename "$OLD")"
echo "# kept setting" >> "$OLD/.env"
mkdir -p "$OLD/apps/api/storage/zz"
echo picture > "$OLD/apps/api/storage/zz/kept-file"
THUMBDESK_TEST_BACKGROUND_BLOCKED=1 /bin/bash "$SETUP" "$OLD" 2>&1 | tee "$OUT/install-3.log"
code="${PIPESTATUS[0]}"
if [ "$code" = "0" ]; then pass "the install finished"; else fail "the install stopped with code $code"; fi
TARGET="$MOVED"
check "the install said where ThumbDesk goes" has_text "sẽ được cài vào $MOVED" "$OUT/install-3.log"
check "ThumbDesk is in the home folder ($MOVED)" test -d "$MOVED/.git"
check "the service runs from there" test "$(sed -n 's/^ROOT="\(.*\)"$/\1/p' "$STATE/service.sh")" = "$MOVED"
check "the settings came along" has_text "# kept setting" "$MOVED/.env"
check "the projects' files came along" test -f "$MOVED/apps/api/storage/zz/kept-file"
check "the old folder still has its files" test -f "$OLD/apps/api/storage/zz/kept-file"
check "launchd runs the service" wait_for 60 service_runs
check "the app answers with the installed version" wait_for 150 runs_version "$HEAD_COMMIT"
check "the web app answers" wait_for 60 web_answers
/bin/bash "$SETUP" "$OLD" 2>&1 | tee "$OUT/install-4.log"
code="${PIPESTATUS[0]}"
if [ "$code" = "0" ]; then pass "the same command again finished"; else fail "the same command again stopped with code $code"; fi
check "it updated the folder ThumbDesk moved to" has_text "đã được chuyển từ $OLD về $MOVED" "$OUT/install-4.log"
check "the service still runs from the home folder" test "$(sed -n 's/^ROOT="\(.*\)"$/\1/p' "$STATE/service.sh")" = "$MOVED"
check "the app answers" wait_for 150 runs_version "$HEAD_COMMIT"
echo "::endgroup::"

echo "::group::6. The package for colleagues: unpacked as Finder does, then run"
/bin/bash "$HERE/build-installer.sh" "$OUT"
rm -rf "$OUT/unpacked"
ditto -x -k "$OUT/ThumbDesk-Installer.zip" "$OUT/unpacked"
COMMAND="$OUT/unpacked/ThumbDesk Installer/Install ThumbDesk.command"
check "the package unpacks with a runnable installer" test -x "$COMMAND"
check "the package has the guide" test -s "$OUT/unpacked/ThumbDesk Installer/Huong dan cai dat.html"
# The command downloads the setup script from GitHub; here it uses the one being tested.
THUMBDESK_SETUP_URL="file://$SETUP" "$COMMAND" < /dev/null 2>&1 | tee "$OUT/install-5.log"
code="${PIPESTATUS[0]}"
if [ "$code" = "0" ]; then pass "the installer from the package finished"; else fail "the installer from the package stopped with code $code"; fi
check "it installed into the home folder" test "$(sed -n 's/^ROOT="\(.*\)"$/\1/p' "$STATE/service.sh")" = "$HOME/THUMBDESK"
check "the app answers" wait_for 150 runs_version "$HEAD_COMMIT"
echo "::endgroup::"

echo "::group::Logs"
thumbdesk status
echo "--- app.log"; tail -n 80 "$LOGS/app.log" 2>/dev/null
echo "--- update.log"; tail -n 40 "$LOGS/update.log" 2>/dev/null
echo "--- dev.log"; tail -n 20 "$OUT/dev.log" 2>/dev/null
echo "::endgroup::"
thumbdesk uninstall

echo "$passed checks passed, $failed failed"
echo "::notice title=Mac install::$passed checks passed, $failed failed on macOS $(sw_vers -productVersion) ($(uname -m)), bash $BASH_VERSION"
[ "$failed" = "0" ]
