#!/bin/bash
# Opened in Terminal by the ThumbDesk icon: a Claude Code session in the install folder
# that answers the Claude agents through the ThumbDesk MCP model bridge (see README).
cd "$(dirname "$0")/../.." || exit 1
if ! command -v claude >/dev/null 2>&1; then
  echo "Chưa có Claude Code trên máy này, nên các agent Claude sẽ chờ mà không ai trả lời."
  echo "Cài Claude Code, hoặc sửa REAL_AGENTS= (để trống) trong file .env để dùng agent giả."
  exit 1
fi
echo "Giữ cửa sổ này mở trong lúc bạn dùng các agent AI của ThumbDesk."
echo "Đồng ý bật thumbdesk-model-bridge khi được hỏi."
exec claude 'Trả lời các yêu cầu ThumbDesk: dùng wait_for_model_request, get_model_request rồi answer_model_request, lặp lại cho đến khi tôi bảo dừng.'
