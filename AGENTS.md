# AGENTS.md — Data Intelligence

Binding notes for humans and coding agents working in this repo.

## Product model

- **Single-operator appliance**, not multi-tenant SaaS.
- One shared `API_KEY` (Bearer) gates all `/v1/*` routes.
- Ops UI at `GET /` (`src/admin.html`); OpenAPI at `/docs/` (public on loopback; set `PROTECT_DOCS=1` to require Bearer).
- PostgreSQL schemas: `di` + `graphile_worker`.

## Stack

- Node.js **24+**, TypeScript sources run with `--experimental-strip-types`
- Fastify API + Graphile Worker enrich jobs
- Docker Compose: `db` + `api` (default); optional profiles `crawl4ai`, `changedetection`

## Hard rules

- Never commit `.env` or real secrets. Rotate via `.env` + recreate API container.
- `DI_SSRF_DNS_STUB` is **test-only** (fake public IP for unit tests). Never set in production Compose.
- Outbound research URLs must pass `allowed()` + DNS/public IP (`src/url-policy.ts`) before static fetch, Crawl4AI, or ChangeDetection watches.
- `PUT /v1/internal/llm-config` is **off** unless `LLM_CONFIG_ENABLED=1`; AI_URL must be HTTPS with a public host.
- Webhooks: HTTPS only, secret ≥32, `redirect: "error"`.
- Do not build multi-tenant auth, RBAC, or client-bundled server secrets.

## Commands

```bash
npm run check    # tsc --noEmit
npm run lint     # same
npm test         # unit + optional ERP (needs TEST_DATABASE_URL)
./scripts/setup.sh && docker compose up -d --build
```

## Docs map

| Doc | Role |
|-----|------|
| [README.md](README.md) | Overview + CRM + non-tech pointer |
| [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md) | Non-tech Docker setup (DE) |
| [docs/SETUP.md](docs/SETUP.md) | Operator setup |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Binding architecture draft |
| [docs/PRD-PHASE1.md](docs/PRD-PHASE1.md) | Phase-1 product scope |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phase status |
| [`.qa/project.yaml`](.qa/project.yaml) | Test / security gate contract |

## Security debt (accepted for appliance)

- Ops UI keeps API key in `sessionStorage` for the browser session (warn in UI).
- `/docs` CSP allows `'unsafe-inline'` for Swagger UI only; admin HTML uses CSP nonces.
