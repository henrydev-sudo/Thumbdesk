#!/bin/bash
# ThumbDesk for macOS: double-click to install, or to repair an install. Part of
# ThumbDesk-Installer.zip (scripts/mac/build-installer.sh).
#
# Downloads the current setup script from GitHub and installs ThumbDesk into ~/THUMBDESK:
# a background service, an updater and a ThumbDesk icon in Applications. See the guide next
# to this file.
# THUMBDESK_SETUP_URL is for the installer test (scripts/mac/test-install.sh).
SETUP_URL="${THUMBDESK_SETUP_URL:-https://raw.githubusercontent.com/henrydev-sudo/Thumbdesk/main/scripts/setup-mac.sh}"
SETUP="${TMPDIR:-/tmp}/thumbdesk-setup.sh"

finish() {
  echo
  echo "$1"
  # Opened by a double-click, the window would close or scroll away: wait for the person.
  if [ -t 0 ]; then read -n 1 -s -r -p "Bấm một phím bất kỳ để đóng."; echo; fi
  exit "$2"
}

echo "Cài ThumbDesk vào $HOME/THUMBDESK"
echo "Lần đầu mất 15 đến 30 phút. Máy có thể hỏi mật khẩu đăng nhập Mac của bạn."
echo
curl -fsSL "$SETUP_URL" -o "$SETUP" || finish "Không tải được bộ cài từ GitHub. Bạn kiểm tra mạng rồi bấm đúp file này lần nữa." 1
if /bin/bash "$SETUP" "$HOME/THUMBDESK"; then
  finish "Xong. Từ nay bạn mở ThumbDesk bằng biểu tượng trong Applications." 0
fi
finish "Cài đặt chưa xong. Bạn chụp màn hình cửa sổ này gửi người hỗ trợ, rồi bấm đúp file này để thử lại." 1
