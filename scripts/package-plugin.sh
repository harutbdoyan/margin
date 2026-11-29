#!/bin/sh
# Zip claude-plugin/ into study-manager.plugin (the file you install in the Claude desktop app).
# Checks the plugin first (scripts/check-plugin.mjs), so a description with < or > never gets packaged.
set -eu
cd "$(dirname "$0")/.."
node scripts/check-plugin.mjs
out="$PWD/study-manager.plugin"
rm -f "$out"
(cd claude-plugin && zip -qr -X "$out" . -x '*.DS_Store' -x '*/.git/*')
echo "Wrote study-manager.plugin ($(wc -c < "$out" | tr -d ' ') bytes). Install it in the Claude desktop app."
