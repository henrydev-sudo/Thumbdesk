#!/usr/bin/env bash
# ThumbDesk: one-step install on macOS.
#
#   bash setup-mac.sh [folder] [--foreground]
#
# When macOS does not let background programs read [folder] (an external disk, usually), the
# app is installed in the home folder under the same name instead, with the settings and the
# projects' files copied over.
#
# Installs what is missing (Homebrew, Node 22, Git, Docker Desktop), downloads or updates
# ThumbDesk in [folder] (default: ~/THUMBDESK), starts PostgreSQL in Docker and prepares the
# database. Then it installs ThumbDesk as an app (scripts/mac/thumbdesk.sh): a background
# service that starts at login, an updater that follows this branch on GitHub, and a
# ThumbDesk icon in Applications. Run once; safe to run again.
#
# --foreground keeps the developer way instead: the app runs in this Terminal window with
# live reload until Ctrl+C, and nothing is installed.
set -euo pipefail

TARGET=""
FOREGROUND=0
for arg in "$@"; do
  case "$arg" in
    --foreground) FOREGROUND=1 ;;
    *) TARGET="$arg" ;;
  esac
done
TARGET="${TARGET:-$HOME/THUMBDESK}"
REPO_URL="https://github.com/henrydev-sudo/Thumbdesk.git"
BRANCH="claude/compassionate-edison-3jiib4"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

step() { printf '\n\033[1;35m==> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[1;31mLỗi: %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(uname)" = "Darwin" ] || fail "Script này dành cho macOS."

# macOS keeps background programs away from external disks, and from Desktop, Documents and
# Downloads, until the user allows it, and often never asks: the service then fails with
# "Operation not permitted". The Terminal running this script is allowed, so only launchd can
# tell: a one-off job tries to read a file in the folder.
xml_text() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
background_can_read() {
  [ "${THUMBDESK_TEST_BACKGROUND_BLOCKED:-}" = "1" ] && return 1   # for scripts/mac/test-install.sh
  local dir="$1" state="$HOME/.thumbdesk" label="com.diginovate.thumbdesk.probe" i=0 answer
  mkdir -p "$state"
  rm -f "$state/probe.out"
  echo ok > "$dir/.thumbdesk-probe"
  cat > "$state/probe.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-c</string>
    <string>if /bin/cat "\$0" &gt;/dev/null 2&gt;&amp;1; then echo yes; else echo no; fi &gt; "\$1"</string>
    <string>$(xml_text "$dir/.thumbdesk-probe")</string>
    <string>$(xml_text "$state/probe.out")</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
PLIST
  launchctl bootout "gui/$(id -u)/$label" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$state/probe.plist" >/dev/null 2>&1 || true
  # Half a minute, in case macOS asks the user and waits for the answer.
  while [ ! -s "$state/probe.out" ] && [ "$i" -lt 30 ]; do sleep 1; i=$((i + 1)); done
  answer="$(cat "$state/probe.out" 2>/dev/null || true)"
  launchctl bootout "gui/$(id -u)/$label" >/dev/null 2>&1 || true
  rm -f "$state/probe.plist" "$state/probe.out" "$dir/.thumbdesk-probe"
  [ "$answer" = "yes" ]
}

# The installed app runs in the background, so it must live where background programs may
# read. When they may not read [folder], ThumbDesk goes into the home folder under the same
# name instead, and takes the settings and the projects' files along. The same name keeps the
# same database in Docker. Nothing in the old folder is changed.
MOVED_FROM=""
if [ "$FOREGROUND" = "0" ]; then
  mkdir -p "$TARGET"
  TARGET="$(cd "$TARGET" && pwd)"
  IN_HOME="$HOME/$(basename "$TARGET")"
  if [ "$(cat "$HOME/.thumbdesk/moved-from" 2>/dev/null || true)" = "$TARGET" ] && [ -d "$IN_HOME/.git" ]; then
    MOVED_FROM="$TARGET"
    echo "ThumbDesk đã được chuyển từ $MOVED_FROM về $IN_HOME ở lần cài trước. Cập nhật ở đó."
  else
    echo "Kiểm tra chương trình chạy nền có đọc được $TARGET không. Nếu macOS hỏi quyền, bạn bấm Allow."
    if ! background_can_read "$TARGET"; then
      [ "$TARGET" != "$IN_HOME" ] || fail "macOS không cho chương trình chạy nền đọc $TARGET. Mở System Settings > Privacy & Security > Files and Folders, cho phép bash, rồi chạy lại."
      MOVED_FROM="$TARGET"
      echo "macOS không cho chương trình chạy nền đọc $MOVED_FROM (thường vì đó là ổ đĩa ngoài)."
      echo "ThumbDesk sẽ được cài vào $IN_HOME, kèm cài đặt và file của các dự án. Thư mục cũ giữ nguyên."
    fi
  fi
  if [ -n "$MOVED_FROM" ]; then
    FILES="$MOVED_FROM/apps/api/storage"
    if [ -d "$FILES" ]; then
      need_kb=$(( $(du -sk "$FILES" | cut -f1) + 3145728 ))
      free_kb="$(df -k "$HOME" | tail -1 | awk '{print $4}')"
      [ "$free_kb" -ge "$need_kb" ] || fail "Ổ đĩa trong máy còn $((free_kb / 1048576)) GB trống, cần khoảng $((need_kb / 1048576 + 1)) GB để chuyển ThumbDesk về $IN_HOME. Bạn dọn bớt ổ đĩa rồi chạy lại."
    fi
    mkdir -p "$HOME/.thumbdesk"
    printf '%s' "$MOVED_FROM" > "$HOME/.thumbdesk/moved-from"
    TARGET="$IN_HOME"
  fi
fi

# 1. Homebrew: installs the rest.
step "1/8 Kiểm tra Homebrew"
load_brew() {
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -x "$b" ]; then eval "$("$b" shellenv)"; return 0; fi
  done
  return 1
}
if ! load_brew; then
  echo "Chưa có Homebrew. Bắt đầu cài; máy sẽ hỏi mật khẩu đăng nhập Mac của bạn."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  load_brew || fail "Cài Homebrew xong nhưng không tìm thấy lệnh brew. Mở Terminal mới rồi chạy lại script."
fi

# 2. Node 22 or newer.
step "2/8 Kiểm tra Node.js (cần bản 22 trở lên)"
node_major() { node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || true; }
if [ "$(node_major)" = "" ] || [ "$(node_major)" -lt 22 ]; then
  brew install node@22
  export PATH="$(brew --prefix node@22)/bin:$PATH"
fi
echo "Node $(node -v)"

# 3. Git.
step "3/8 Kiểm tra Git"
command -v git >/dev/null 2>&1 || brew install git
git --version

# 4. Docker Desktop, running.
step "4/8 Kiểm tra Docker Desktop"
if ! command -v docker >/dev/null 2>&1; then
  echo "Chưa có Docker Desktop. Bắt đầu cài; máy có thể hỏi mật khẩu."
  brew install --cask docker
fi
if ! docker info >/dev/null 2>&1; then
  echo "Mở Docker Desktop. Lần đầu mở, bạn cần bấm đồng ý điều khoản trong cửa sổ Docker."
  open -a Docker
  for _ in $(seq 1 120); do
    docker info >/dev/null 2>&1 && break
    sleep 2
  done
  docker info >/dev/null 2>&1 || fail "Docker Desktop chưa chạy sau 4 phút. Mở Docker Desktop, chờ biểu tượng cá voi đứng yên, rồi chạy lại script."
fi
echo "Docker đang chạy."

# 5. ThumbDesk code.
step "5/8 Tải ThumbDesk vào $TARGET"
mkdir -p "$TARGET"
cd "$TARGET"
if [ -d .git ]; then
  git fetch origin "$BRANCH"
  if [ "$FOREGROUND" = "1" ]; then
    # The developer way: edits in progress are yours, so a failed update only warns.
    git checkout "$BRANCH"
    git merge --ff-only FETCH_HEAD || echo "Không cập nhật được (bạn có sửa file?). Dùng bản hiện có."
  else
    # An edited file would stop the update and leave the old version running without a word.
    # The edits are kept in a stash, never thrown away.
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
      echo "Có file trong thư mục cài đặt đã bị sửa, nên bản mới chưa cài được:"
      git status --short --untracked-files=no
      git stash push --quiet -m "thumbdesk-setup $(date '+%Y-%m-%d %H:%M')" || fail "Không cất được các file đã sửa. Gửi các dòng ở trên cho người hỗ trợ."
      echo "Đã cất các thay đổi đó vào git stash (xem lại: git stash list) để cài bản mới."
    fi
    git checkout --quiet "$BRANCH"
    if ! git merge --ff-only --quiet FETCH_HEAD; then
      git log --oneline -5 FETCH_HEAD..HEAD || true
      fail "Thư mục $TARGET có commit riêng không có trên GitHub (các dòng ở trên), nên không cập nhật được. Gửi các dòng đó cho người hỗ trợ."
    fi
  fi
elif [ -z "$(find . -mindepth 1 -maxdepth 1 ! -name .DS_Store)" ]; then
  # Finder leaves .DS_Store in folders it has shown; it would stop git clone.
  rm -f .DS_Store
  git clone --branch "$BRANCH" "$REPO_URL" .
else
  fail "Thư mục $TARGET đã có file khác. Dùng một thư mục trống, ví dụ: bash setup-mac.sh ~/THUMBDESK"
fi
echo "Bản ThumbDesk trong thư mục: $(git rev-parse --short HEAD) · $(git log -1 --pretty=%s | cut -c1-70)"

# 6. Libraries and settings. corepack runs the pnpm version the project pins.
step "6/8 Cài thư viện (lần đầu mất vài phút)"
command -v corepack >/dev/null 2>&1 || npm install -g corepack
# pnpm shims in a folder of yours, so no admin password is needed and `pnpm` works in scripts.
SHIMS="$HOME/.thumbdesk/bin"
mkdir -p "$SHIMS"
corepack enable --install-directory "$SHIMS" pnpm
export PATH="$SHIMS:$PATH"
PNPM=(pnpm)
"${PNPM[@]}" install
if [ -n "$MOVED_FROM" ]; then
  # Settings and the projects' files from the folder ThumbDesk moved out of. Files are stored
  # under their sha256 and never overwritten, so only missing ones are copied.
  if [ ! -f .env ] && [ -f "$MOVED_FROM/.env" ]; then cp "$MOVED_FROM/.env" .env; fi
  if [ -d "$MOVED_FROM/apps/api/storage" ]; then
    mkdir -p apps/api/storage
    rsync -a --ignore-existing "$MOVED_FROM/apps/api/storage/" apps/api/storage/
    echo "Đã chép file của các dự án từ $MOVED_FROM."
  fi
fi
if [ ! -f .env ]; then
  # A new install. Everything a person does is recorded under DEV_USER_NAME, so it is the
  # name of this Mac's account, not the one in the example file.
  PERSON="$(id -F 2>/dev/null || true)"
  PERSON="$(printf '%s' "${PERSON:-$(id -un)}" | tr -d '"\\\n')"
  grep -v '^DEV_USER_NAME=' .env.example > .env
  printf '\n# The person using this install (set by scripts/setup-mac.sh from the Mac account).\nDEV_USER_NAME="%s"\n' "$PERSON" >> .env
fi
env_value() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
WEB_PORT="$(env_value WEB_PORT)"; WEB_PORT="${WEB_PORT:-5280}"
API_PORT="$(env_value API_PORT)"; API_PORT="${API_PORT:-3001}"

# 7. Database.
step "7/8 Bật cơ sở dữ liệu PostgreSQL"
port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
if ! docker compose ps --status running postgres 2>/dev/null | grep -q postgres && port_busy 5432; then
  fail "Cổng 5432 đang có chương trình khác dùng (thường là một PostgreSQL khác). Tắt nó rồi chạy lại script."
fi
docker compose up -d --wait postgres
"${PNPM[@]}" db:migrate
"${PNPM[@]}" db:seed

# 8. Install as an app, unless the developer way was asked for.
if [ "$FOREGROUND" = "0" ]; then
  step "8/8 Cài ThumbDesk thành ứng dụng"
  exec /bin/bash "$TARGET/scripts/mac/thumbdesk.sh" install
fi

step "8/8 Bật ThumbDesk trong cửa sổ này"
launchctl bootout "gui/$(id -u)/com.diginovate.thumbdesk" >/dev/null 2>&1 && echo "Đã tạm dừng dịch vụ ThumbDesk chạy nền. Bấm biểu tượng ThumbDesk để bật lại sau."
port_busy "$WEB_PORT" && fail "Cổng $WEB_PORT đang bận. Đổi WEB_PORT trong $TARGET/.env rồi chạy lại script."
port_busy "$API_PORT" && fail "Cổng $API_PORT đang bận. Đổi API_PORT trong $TARGET/.env (và THUMBDESK_API_URL trong .mcp.json) rồi chạy lại script."

# Open the browser once the app answers.
(
  for _ in $(seq 1 120); do
    if curl -fs "http://localhost:$WEB_PORT/api/projects" >/dev/null 2>&1; then
      open "http://localhost:$WEB_PORT"
      exit 0
    fi
    sleep 1
  done
) &

# Claude agents answer through the MCP bridge: open Claude Code next to the app if it is installed.
if grep -qE '^TEXT_PROVIDER=mcp-bridge' .env && grep -qE '^REAL_AGENTS=.+' .env; then
  if command -v claude >/dev/null 2>&1; then
    osascript -e "tell application \"Terminal\" to do script \"cd '$TARGET' && claude 'Trả lời các yêu cầu ThumbDesk: dùng wait_for_model_request, get_model_request rồi answer_model_request, lặp lại cho đến khi tôi bảo dừng.'\"" >/dev/null || true
    echo "Đã mở Claude Code ở cửa sổ Terminal khác. Đồng ý bật thumbdesk-model-bridge khi được hỏi."
  else
    echo "Chưa có Claude Code, nên các agent Claude sẽ chờ mà không ai trả lời."
    echo "Muốn dùng agent giả: sửa REAL_AGENTS= (để trống) trong $TARGET/.env rồi chạy lại script."
  fi
fi

printf '\n\033[1;32mThumbDesk: http://localhost:%s  (giữ cửa sổ này mở; Ctrl+C để tắt)\033[0m\n\n' "$WEB_PORT"
exec "${PNPM[@]}" dev
