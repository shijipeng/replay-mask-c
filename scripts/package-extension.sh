#!/usr/bin/env bash
# 打 Chrome 扩展 ZIP（根目录含 manifest.json，可直接上传商店）
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")"
mkdir -p dist
OUT="dist/replay-mask-c-${VERSION}.zip"
rm -f "$OUT"

zip -r "$OUT" manifest.json background.js content icons \
  -x "*.DS_Store" -x "**/.DS_Store"

echo "OK: $ROOT/$OUT ($(wc -c < "$OUT" | tr -d ' ') bytes)"
