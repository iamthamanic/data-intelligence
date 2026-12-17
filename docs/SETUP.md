# Setup (one page)

Self-hosted Data Intelligence API (Phase 1). Full API contract: [PRD-PHASE1.md](PRD-PHASE1.md). Variables: [`.env.example`](../.env.example).

## 1. Install

- Docker + Docker Compose (recommended), **or**
- Node.js **24+** (see `.nvmrc`) + PostgreSQL 17 (user may create schemas `di` and `graphile_worker`). Node 22 is insufficient for current `undici` / type-stripping.

```bash
git clone https://github.com/iamthamanic/data-intelligence.git
cd data-intelligence
```

## 2. Env

```bash
./scripts/setup.sh          # creates .env with API_KEY + DB_PASSWORD if missing
# or: cp .env.example .env && edit API_KEY / DB_PASSWORD (each ≥32 chars)
```

Production notes:

| Variable | Default | When to change |
|---|---|---|
| `HOST` | `0.0.0.0` (Docker) | Bare Node: keep `127.0.0.1` unless a local proxy needs bind-all |
| `API_PUBLISH_HOST` | `127.0.0.1` | Set `0.0.0.0` only if a reverse proxy on another host must reach the published port |
| `API_PUBLISH_PORT` | `8080` | Host port → container `8080`; `setup.sh` may switch to `18080` if `:8080` is busy |
| `API_KEY` | required | Rotate via new `.env` + recreate API container |

Always terminate TLS at the proxy and keep the Bearer key in server-side CRM/ERP clients only.

Security-related env (optional):

| Variable | Default | Meaning |
|---|---|---|
| `PROTECT_DOCS` | unset | `1` = Bearer required for `/docs` always |
| `DOCS_PUBLIC` | unset | `0` = same as protect; otherwise `/docs` is public on **loopback** only |
| `LLM_CONFIG_ENABLED` | unset | `1` enables `PUT /v1/internal/llm-config` (HTTPS + public AI host required) |
| `CRAWL4AI_MODE` | `fallback` | Prefer `fallback`; Crawl4AI only receives SSRF-checked URLs |

Non-technical walkthrough: [EINRICHTUNG.md](EINRICHTUNG.md).

## 3. Compose

```bash
docker compose up -d --build
# Use the port printed by setup.sh (8080 by default, or 18080 if 8080 was busy)
curl -sS "http://127.0.0.1:${API_PUBLISH_PORT:-8080}/health"    # {"ok":true}
open "http://127.0.0.1:${API_PUBLISH_PORT:-8080}/docs/"         # Swagger UI
```

## 4. TLS reverse proxy

Point Caddy / nginx / Traefik / Cloudflare Tunnel at `127.0.0.1:<API_PUBLISH_PORT>` (default `8080`). Example Caddy:

```
di.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

If the proxy is **not** on the same host, set `API_PUBLISH_HOST=0.0.0.0` in `.env`, recreate the stack, and firewall the published port to the proxy only.

## 5. First enrichment

```bash
export API_KEY="$(grep '^API_KEY=' .env | cut -d= -f2-)"
export BASE=http://127.0.0.1:8080   # or https://di.example.com

curl -sS "$BASE/v1/enrichments" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Idempotency-Key: erp-42-v1' \
  -H 'Content-Type: application/json' \
  -d '{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"deep","ai_enabled":false}'

# Poll until state is completed|failed
curl -sS "$BASE/v1/jobs/<job-uuid>" -H "Authorization: Bearer $API_KEY"
```

## 6. Webhooks (optional)

Set `WEBHOOK_URL` (HTTPS) and `WEBHOOK_SECRET` (≥32 chars). On completion the API POSTs `{"id","state"}` with `X-DI-Timestamp` and `X-DI-Signature` (hex HMAC-SHA256 of `timestamp + "." + rawBody`). Verify, then `GET /v1/jobs/{id}`. Failed research jobs are not webhooked — poll instead.

## 7. Optional profiles (Phase 2)

Default `docker compose up` does **not** start Crawl4AI or ChangeDetection.

```bash
# Crawl4AI (JS rendering) — then set CRAWL4AI_URL in .env and recreate api
docker compose --profile crawl4ai up -d
# From the api container network: CRAWL4AI_URL=http://crawl4ai:11235
# From the host / bare Node:     CRAWL4AI_URL=http://127.0.0.1:11235
# CRAWL4AI_MODE=fallback|always   CRAWL4AI_TOKEN=… if the image requires JWT

# ChangeDetection.io — then set CHANGEDETECTION_URL (+ API key) and recreate api
docker compose --profile changedetection up -d
# CHANGEDETECTION_URL=http://changedetection:5000
# CHANGEDETECTION_API_KEY=<from CD settings>
```

Matching endpoints need no compose profile: `POST /v1/match/lei` (GLEIF public) and `POST /v1/match/places` (`OVERTURE_URL` or Nominatim). See [.env.example](../.env.example).

Phase 4 supplements (optional):

```bash
# Attach LEI + places to enrichment results (non-blocking side channel)
MATCH_AUTO=1

# Only if you have a licensed/self-hosted register search API:
# REGISTER_API_URL=https://…   REGISTER_API_TOKEN=…

# Only if you have a permitted Bundesanzeiger RSS/JSON feed:
# BUNDESANZEIGER_ENABLE=1
# BUNDESANZEIGER_URL=https://…
```

B2B source policy (what we fetch / don’t): [SOURCES-B2B.md](SOURCES-B2B.md).

Business Ultra wiring: [BUSINESS_ULTRA.md](BUSINESS_ULTRA.md).

## Verify locally

```bash
npm ci && npm run check && npm run lint && npm test
# Integration (spins its own Postgres if you use the helper below):
docker run -d --name di-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=di_test -p 5433:5432 postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5433/di_test npm test
```
