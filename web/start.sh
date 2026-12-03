#!/usr/bin/env bash
# 在电脑上启动网页版（本机静态服务，浏览器打开即可）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8765}"
cd "$ROOT"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "端口 $PORT 已被占用，直接打开已有服务。"
else
  python3 -m http.server "$PORT" >/tmp/pdfkit-web.log 2>&1 &
  echo $! > /tmp/pdfkit-web.pid
  sleep 0.3
fi

URL="http://127.0.0.1:$PORT/index.html"
echo "网页版：$URL"
if command -v open >/dev/null 2>&1; then
  open "$URL"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL"
fi
