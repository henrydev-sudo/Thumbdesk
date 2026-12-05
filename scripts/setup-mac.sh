#!/usr/bin/env bash
# ThumbDesk: one-step install on macOS.
#
#   bash setup-mac.sh [folder] [--foreground]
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
[ -f .env ] || cp .env.example .env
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
