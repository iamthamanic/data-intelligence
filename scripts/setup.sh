#!/usr/bin/env bash
# One-path local/production bootstrap: create .env secrets if missing, then print next steps.
set -euo pipefail
cd "$(dirname "$0")/.."

umask 077
if [[ ! -e .env ]]; then
  printf 'API_KEY=%s\nDB_PASSWORD=%s\nHOST=0.0.0.0\nAPI_PUBLISH_HOST=127.0.0.1\nAPI_PUBLISH_PORT=8080\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
  echo "Created .env (API_KEY + DB_PASSWORD)."
else
  echo ".env already exists — left unchanged."
fi

# If host :8080 is already taken, pick a free loopback publish port for this machine.
if ! grep -q '^API_PUBLISH_PORT=' .env; then
  echo 'API_PUBLISH_PORT=8080' >> .env
fi
publish_port="$(grep '^API_PUBLISH_PORT=' .env | cut -d= -f2-)"
if [[ "${publish_port}" == "8080" ]] && (lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1); then
  # Prefer 18080 for local proof when another stack owns 8080.
  if ! lsof -nP -iTCP:18080 -sTCP:LISTEN >/dev/null 2>&1; then
    if grep -q '^API_PUBLISH_PORT=' .env; then
      sed -i.bak 's/^API_PUBLISH_PORT=.*/API_PUBLISH_PORT=18080/' .env && rm -f .env.bak
    else
      echo 'API_PUBLISH_PORT=18080' >> .env
    fi
    echo "Note: host :8080 busy — set API_PUBLISH_PORT=18080 in .env"
  fi
fi

missing=0
grep -q '^API_KEY=.\+' .env || { echo "ERROR: set API_KEY in .env (≥32 chars)"; missing=1; }
grep -q '^DB_PASSWORD=.\+' .env || { echo "ERROR: set DB_PASSWORD in .env"; missing=1; }
[[ "$missing" -eq 0 ]] || exit 1

port="$(grep '^API_PUBLISH_PORT=' .env | cut -d= -f2-)"
port="${port:-8080}"
cat <<EOF

Next:
  docker compose up -d --build
  curl -sS http://127.0.0.1:${port}/health
  open http://127.0.0.1:${port}/docs/

Public URL: put a TLS reverse proxy on 127.0.0.1:${port} (see docs/SETUP.md).
Only set API_PUBLISH_HOST=0.0.0.0 if the proxy is on another host — keep API_KEY + TLS.

EOF
