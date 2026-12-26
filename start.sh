#!/usr/bin/env bash
# Vocolex launcher — starts the local server and opens the app in your browser.
# Usage: ./start.sh            (Ctrl-C stops the server)
#        VOCOLEX_PORT=8790 ./start.sh
set -euo pipefail
cd "$(dirname "$0")"

HOST="127.0.0.1"
PORT="${VOCOLEX_PORT:-8787}"
URL="http://${HOST}:${PORT}"

open_url() {
  if command -v open >/dev/null 2>&1; then
    open "$1" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1 || true
  fi
}

if [ ! -x ".venv/bin/python" ]; then
  echo "✖ Vocolex's Python environment (.venv) is missing."
  echo "  See the 'Install from scratch' section of README.md, then run ./start.sh again."
  exit 1
fi

if [ ! -f "web/dist/index.html" ]; then
  echo "✦ First run: building the web interface…"
  (cd web && npm install --no-audit --no-fund && npm run build)
fi

# Already running? Just open it.
if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
  echo "✦ Vocolex is already running at ${URL}"
  open_url "${URL}"
  exit 0
fi

if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "✖ Port ${PORT} is already used by another app. Try: VOCOLEX_PORT=8790 ./start.sh"
  exit 1
fi

# Open the browser as soon as the API answers (the first start seeds the demo songs).
(
  for _ in $(seq 1 120); do
    if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
      open_url "${URL}"
      exit 0
    fi
    sleep 0.5
  done
) &

echo "✦ Starting Vocolex at ${URL}  (press Ctrl-C to stop)"
exec .venv/bin/python -m uvicorn server.main:app --host "${HOST}" --port "${PORT}"
