# Architecture (binding draft)

**Status:** binding draft for the single-operator appliance  
**Audience:** operators + agents  
**Related:** [PRD-PHASE1.md](PRD-PHASE1.md), [SETUP.md](SETUP.md), [EINRICHTUNG.md](EINRICHTUNG.md)

## Purpose

Data Intelligence enriches **confirmed** company websites into structured B2B facts, segments, and sales hypotheses. CRM/ERP systems call a generic REST API; results are **suggestions** and must never overwrite master data without a human/process decision outside this appliance.

## Runtime topology

```
CRM / Make / Zapier / n8n / Ops UI
        │  Bearer API_KEY
        ▼
   Fastify (:8080) ──► PostgreSQL (di + graphile_worker)
        │                     ▲
        └── enrich job ───────┘
              │
              ├── static HTTPS fetch (SSRF-gated)
              ├── optional Crawl4AI sidecar (profile)
              ├── optional ChangeDetection (profile)
              └── optional LLM (AI_URL / BYOK)
```

Default Compose services: **`db` + `api`**. Profiles `crawl4ai` and `changedetection` are optional and documented as “später”.

## Trust boundary

| Surface | Auth | Notes |
|---------|------|--------|
| `GET /health` | none | liveness only |
| `GET /` | none HTML; API calls need key | Ops console; key in `sessionStorage` |
| `/docs/*` | loopback public; else Bearer if not loopback / `PROTECT_DOCS=1` | Spec disclosure risk |
| `/v1/*` | Bearer `API_KEY` (≥32) | timing-safe compare on SHA-256 digests |
| `PUT /v1/internal/llm-config` | Bearer + `LLM_CONFIG_ENABLED=1` | HTTPS public AI_URL only |

Publish default: `127.0.0.1:<API_PUBLISH_PORT>`. TLS terminates at a reverse proxy in front of the appliance.

## Outbound / SSRF policy

Module: `src/url-policy.ts`.

1. `allowed(url)` — HTTPS, no port/credentials/IP literal, reject special-use suffixes (`.local`, `.internal`, `.localhost`, …).
2. `assertPublicTarget(url)` — DNS must resolve only to public unicast addresses.
3. Crawl4AI and ChangeDetection receive targets **only** after these checks (Crawl4AI re-checks `allowed()`).
4. Runtime LLM endpoint uses `assertLlmEndpoint` (HTTPS + public host; ports allowed).

**Egress note:** Crawl4AI fetches pages from its own container network. Keep `CRAWL4AI_MODE=fallback` unless you accept broader crawl egress; never point research at private hosts.

## Enrichment pipeline

1. `POST /v1/enrichments` → job row + Graphile `enrich` task (202 + job id).
2. Worker: research pages → digest → optional change detection → optional AI (monthly soft cap) → Phase-4 attaches (matches, tenders, bundesanzeiger stubs).
3. Optional `notify` webhook (HMAC) on completion when `WEBHOOK_URL` is set.
4. Clients poll `GET /v1/jobs/{id}` or `GET /v1/companies/{external_id}`.

## Compatibility policy

- Path prefix `/v1` is the public contract; breaking changes require a new major path or explicit migration note.
- Error shape today: `{ error, message?, details? }` (string `error` codes). Future nested `{ error: { code } }` must keep aliases.
- Idempotency: `Idempotency-Key` → stored as `erp:<key>`; body mismatch → 409 `idempotency_conflict`.

## Non-goals (this appliance)

- Multi-tenant isolation, end-user passwords, OAuth provider, or marketplace SaaS billing.
- Automatic legal identity proof of websites.
- Free machine access to paid DE Handelsregister without a licensed `REGISTER_API_URL`.
