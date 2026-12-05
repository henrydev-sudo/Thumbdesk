#!/bin/bash
# Builds ThumbDesk-Installer.zip, the file to hand to a colleague with a Mac: a folder with
# "Install ThumbDesk.command" (double-click to install) and the guide in Vietnamese.
#
#   build-installer.sh [output folder]     default: the current folder
#
# The package holds no copy of the app: the command downloads the current version, so the
# same zip stays valid as ThumbDesk changes. It is not signed, so macOS asks the person to
# confirm the first time; the guide says how, and gives the Terminal line as the other way.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$(cd "${1:-.}" && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir "$STAGE/ThumbDesk Installer"
cp "$HERE/installer/Install ThumbDesk.command" "$HERE/installer/Huong dan cai dat.html" "$STAGE/ThumbDesk Installer/"
chmod 755 "$STAGE/ThumbDesk Installer/Install ThumbDesk.command"
rm -f "$OUT/ThumbDesk-Installer.zip"
(cd "$STAGE" && zip -q -X -r "$OUT/ThumbDesk-Installer.zip" "ThumbDesk Installer")
echo "$OUT/ThumbDesk-Installer.zip"
