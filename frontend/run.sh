#!/usr/bin/env bash
# Starts the FRONTEND on its own (Python standard library only – nothing to install).
# Serves the web app and forwards API calls to the backend.
#
#   ./run.sh                                            → http://localhost:8501
#   PARALLELLAB_API=http://192.168.1.20:8010 ./run.sh     (backend on another machine)
#   HOST=0.0.0.0 PORT=8600 ./run.sh                     (reachable from other machines / other port)
set -euo pipefail
cd "$(dirname "$0")"
export PARALLELLAB_API="${PARALLELLAB_API:-http://localhost:8010}"
export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8501}"

if ! python3 -c "import urllib.request,sys; urllib.request.urlopen(sys.argv[1] + '/api/health', timeout=3)" "$PARALLELLAB_API" 2>/dev/null; then
  echo "[frontend] warning: backend not reachable at $PARALLELLAB_API (start it with backend/run.sh)."
  echo "[frontend] the app starts anyway and shows 'Backend offline' until it is up."
fi
exec python3 -u server.py
