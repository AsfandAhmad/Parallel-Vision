#!/usr/bin/env bash
# Starts the BACKEND on its own: builds the C/OpenMP engine if needed, sets up backend/.venv,
# and serves the FastAPI app.
#
#   ./run.sh                    → http://127.0.0.1:8010   (API docs at /docs)
#   HOST=0.0.0.0 PORT=9000 ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8010}"

# 1. compute engine
if [ ! -x engine/photofilter ] || [ engine/photofilter.c -nt engine/photofilter ]; then
  echo "[backend] building OpenMP engine…"
  make -C engine
fi

# 2. python environment (backend only)
if [ ! -x .venv/bin/uvicorn ]; then
  echo "[backend] creating backend/.venv…"
  python3 -m venv .venv
  .venv/bin/pip install -q -r api/requirements.txt
fi

# 3. API server
echo "[backend] API on http://$HOST:$PORT   (docs: http://$HOST:$PORT/docs)"
cd api
exec ../.venv/bin/uvicorn app:app --host "$HOST" --port "$PORT"
