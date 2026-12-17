#!/usr/bin/env bash
# Geführte Einrichtung für Nicht-Entwickler: Docker prüfen, .env anlegen, Stack starten, Erfolgsbox.
set -euo pipefail
cd "$(dirname "$0")/.."

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  ✓ %s\n' "$*"; }
warn() { printf '  ! %s\n' "$*"; }
die() { printf '  ✗ %s\n' "$*" >&2; exit 1; }

INTERACTIVE=1
AUTO_UP=0
for arg in "$@"; do
  case "$arg" in
    --yes|-y) INTERACTIVE=0; AUTO_UP=1 ;;
    --no-up) AUTO_UP=0; INTERACTIVE=0 ;;
    --help|-h)
      cat <<'USAGE'
Usage: ./scripts/setup.sh [--yes|-y] [--no-up]

  Ohne Flags: interaktiv (Deutsch), Docker prüfen, .env anlegen, optional starten.
  --yes / -y  ohne Rückfragen .env anlegen und docker compose up -d --build
  --no-up     nur .env vorbereiten, Stack nicht starten
USAGE
      exit 0
      ;;
  esac
done

bold "Data Intelligence — Einrichtung"
echo "Dieses Skript bereitet Ihren Rechner vor und startet die App in Docker."
echo

# --- 1) Docker ---
if ! command -v docker >/dev/null 2>&1; then
  die "Docker ist nicht installiert. Bitte Docker Desktop installieren: https://www.docker.com/products/docker-desktop/"
fi
ok "Docker gefunden: $(docker --version 2>/dev/null | head -1)"

if ! docker info >/dev/null 2>&1; then
  die "Docker läuft nicht. Bitte Docker Desktop starten und erneut ./scripts/setup.sh ausführen."
fi
ok "Docker-Daemon erreichbar"

if ! docker compose version >/dev/null 2>&1; then
  die "Docker Compose fehlt. Aktualisieren Sie Docker Desktop."
fi
ok "Docker Compose: $(docker compose version --short 2>/dev/null || echo ok)"

# --- 2) .env ---
umask 077
if [[ ! -e .env ]]; then
  printf 'API_KEY=%s\nDB_PASSWORD=%s\nHOST=0.0.0.0\nAPI_PUBLISH_HOST=127.0.0.1\nAPI_PUBLISH_PORT=8080\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
  ok "Datei .env neu angelegt (API_KEY + DB_PASSWORD)."
else
  ok ".env existiert bereits — unverändert gelassen."
fi

if ! grep -q '^API_PUBLISH_PORT=' .env; then
  echo 'API_PUBLISH_PORT=8080' >> .env
fi
publish_port="$(grep '^API_PUBLISH_PORT=' .env | cut -d= -f2-)"
if [[ "${publish_port}" == "8080" ]] && (lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1); then
  if ! lsof -nP -iTCP:18080 -sTCP:LISTEN >/dev/null 2>&1; then
    if grep -q '^API_PUBLISH_PORT=' .env; then
      sed -i.bak 's/^API_PUBLISH_PORT=.*/API_PUBLISH_PORT=18080/' .env && rm -f .env.bak
    else
      echo 'API_PUBLISH_PORT=18080' >> .env
    fi
    warn "Port 8080 war belegt — API_PUBLISH_PORT=18080 in .env gesetzt."
  fi
fi

missing=0
grep -q '^API_KEY=.\+' .env || { echo "ERROR: set API_KEY in .env (≥32 chars)"; missing=1; }
grep -q '^DB_PASSWORD=.\+' .env || { echo "ERROR: set DB_PASSWORD in .env"; missing=1; }
[[ "$missing" -eq 0 ]] || exit 1

port="$(grep '^API_PUBLISH_PORT=' .env | cut -d= -f2-)"
port="${port:-8080}"
api_key_hint="$(grep '^API_KEY=' .env | cut -d= -f2- | head -c 8)"

# --- 3) Start? ---
do_up="$AUTO_UP"
if [[ "$INTERACTIVE" -eq 1 ]]; then
  echo
  printf "Docker-Stack jetzt bauen und starten? [J/n] "
  read -r answer || true
  case "${answer:-J}" in
    n|N|nein|Nein|no|No) do_up=0 ;;
    *) do_up=1 ;;
  esac
fi

if [[ "$do_up" -eq 1 ]]; then
  bold "Starte: docker compose up -d --build"
  docker compose up -d --build
  echo
  bold "Warte auf Health…"
  ready=0
  for _ in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:${port}/health" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  if [[ "$ready" -eq 1 ]]; then
    ok "API antwortet auf /health"
  else
    warn "Health noch nicht grün — in 30s erneut prüfen oder: docker compose logs -f api"
  fi
fi

# --- 4) Erfolgsbox ---
cat <<EOF

╔══════════════════════════════════════════════════════════════╗
║           Data Intelligence ist bereit (lokal)               ║
╠══════════════════════════════════════════════════════════════╣
║  Ops-Oberfläche:  http://127.0.0.1:${port}/
║  API-Health:      http://127.0.0.1:${port}/health
║  API-Key liegt in:  .env  (Zeile API_KEY=…)
║  Key beginnt mit:   ${api_key_hint}…  (vollständigen Wert in .env kopieren)
╠══════════════════════════════════════════════════════════════╣
║  Nächste 3 Klicks                                            ║
║  1) Browser öffnen → Adresse oben einfügen                   ║
║  2) Assistent: API-Key aus .env einfügen → Verbindungstest   ║
║  3) Erste Firma anreichern (oder Menü „Anreichern“)          ║
╠══════════════════════════════════════════════════════════════╣
║  Anleitung ohne Technik-Jargon:  docs/EINRICHTUNG.md         ║
║  CRM später: Make / Zapier / n8n → Ops-UI „CRM“ (Assistent)  ║
║  Optional später: Crawl4AI / ChangeDetection (Compose-Profile)║
╚══════════════════════════════════════════════════════════════╝

Tipp: Key anzeigen mit:
  grep '^API_KEY=' .env

Öffentliche Domain / HTTPS: Reverse-Proxy vor 127.0.0.1:${port} — siehe docs/SETUP.md
Nur API_PUBLISH_HOST=0.0.0.0 setzen, wenn der Proxy auf einem anderen Rechner läuft.

EOF
