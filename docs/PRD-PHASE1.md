# Phase 1 — Product scope

Self-hosted **Data Intelligence** API appliance (v0.1): one operator deploys one instance under a URL; any CRM/ERP talks to it via a generic REST API.

## Goal

Make the existing v0.1 API easy to run on any server under a public URL, with clear setup and CRM/ERP connection docs.

## Non-goals (this phase)

- Business Ultra–specific connectors (future test client only)
- Multi-tenant SaaS, billing/Stripe, mobile apps
- Next.js / Supabase rewrite (stack stays Fastify + PostgreSQL + Graphile Worker)
- Phase 2 sources: Crawl4AI, ChangeDetection.io, GLEIF, Overture, production DE/TED hardening

## Deploy model

| Mode | How |
|---|---|
| **Recommended** | `./scripts/setup.sh` then Docker Compose: Postgres 17 + API (see [SETUP.md](SETUP.md)) |
| **Bare metal** | Node.js 24 + own PostgreSQL; set `DATABASE_URL` + `API_KEY` (≥32 chars), then `npm ci` && `npm start` |

- **Not** multi-tenant: one shared Bearer API key per instance (pilot).
- Compose publish default is **loopback** (`API_PUBLISH_HOST=127.0.0.1`). Process listen: `HOST` (Docker `0.0.0.0`). Set publish to `0.0.0.0` only when a remote reverse proxy needs it — always with TLS + API key.
- Operator owns backups, key rotation, retention, and egress policy.

## API contract (CRM / ERP)

1. CRM/ERP holds a stable `external_id` per company and a confirmed HTTPS website.
2. `POST /v1/enrichments` with `Authorization: Bearer <API_KEY>` and `Idempotency-Key` → **202** `{ "id": "<job-uuid>" }`.
3. Poll `GET /v1/jobs/{id}` until `state` is `completed` or `failed`.
4. On success, read `result` (`facts`, `segments`, `signals`, `opportunities`, `sources`, `failed`, `changed`, `analysis`, `checked_at`) or `GET /v1/companies/{external_id}` for the latest completed job.
5. Optional: `POST /v1/batch-enrichments` (1–100, sequential, not atomic), `POST/DELETE /v1/monitors`, webhooks on completion.

OpenAPI: `/docs/` (UI) and `/docs/json`. Full copy-paste flows: root [README.md](../README.md).

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `API_KEY` | yes | ≥32 characters; Bearer token for all `/v1/*` |
| `DB_PASSWORD` | Compose | Postgres password when using bundled `db` |
| `DATABASE_URL` | bare / override | e.g. `postgres://user:pass@host:5432/intelligence` |
| `AI_URL` | no | Full OpenAI-compatible Chat Completions URL |
| `AI_KEY` | no | Bearer for the AI endpoint |
| `AI_MODEL` | no | Model id |
| `AI_MONTHLY_CALLS` | no | Cap reserved AI calls per DB calendar month (default `0`) |
| `SEARCH_URL` | no | SearXNG base URL (JSON search enabled) for `/v1/discoveries` |
| `WEBHOOK_URL` | no | HTTPS endpoint for job-completion POSTs |
| `WEBHOOK_SECRET` | with webhook | ≥32 characters; HMAC key |
| `DE_ACCEPT` | no | Accept header override for experimental DE tender import |
| `HOST` | no | Process listen host (Docker/`setup.sh`: `0.0.0.0`; bare Node code default `127.0.0.1`) |
| `API_PUBLISH_HOST` | Compose | Host interface for published port (default `127.0.0.1`) |
| `API_PUBLISH_PORT` | Compose | Host port mapped to container `8080` (default `8080`) |

See [`.env.example`](../.env.example) and [SETUP.md](SETUP.md).

## Webhook verification

When `WEBHOOK_URL` + `WEBHOOK_SECRET` are set, completed jobs enqueue a `notify` delivery (up to 5 attempts):

- `POST` JSON body: `{ "id": "<job-uuid>", "state": "completed" }`
- Headers: `X-DI-Timestamp` (ms), `X-DI-Signature` = hex HMAC-SHA256 of `timestamp + "." + rawBody` with `WEBHOOK_SECRET`
- Receiver: verify signature and time window, ignore duplicate job ids, then `GET /v1/jobs/{id}` for the payload
- Failed research jobs are **not** webhooked — poll instead

## AI and SearXNG (optional)

- AI runs only when the request has `ai_enabled: true` and monthly reserve allows it. Compatible with Ollama Cloud and other OpenAI-style Chat Completions APIs via `AI_URL` / `AI_KEY` / `AI_MODEL`.
- SearXNG: set `SEARCH_URL` to the instance base; `POST /v1/discoveries` returns unconfirmed URL candidates.

## Crawling policy

The integrated fetcher does **not** auto-check robots.txt or terms of service. Operators must only use allowed sources. Documented in the README; keep this explicit for every deploy.

## Auth model (Phase 1)

Single shared API key. No per-tenant keys, OAuth, or RBAC in this phase.
