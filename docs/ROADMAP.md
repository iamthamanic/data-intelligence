# Roadmap

## Phase 1 — done

Appliance REST API, Graphile Worker enrichments, static HTML research, optional AI + SearXNG, monitors/webhooks, OCDS import.

## Phase 2 — implemented (optional services)

| Item | Status | How to enable |
|---|---|---|
| **Crawl4AI** | Done | Set `CRAWL4AI_URL`. Compose: `docker compose --profile crawl4ai up -d` then point URL at `http://crawl4ai:11235` (from `api`) or `http://127.0.0.1:11235`. Mode `CRAWL4AI_MODE=fallback\|always`. Static fetch remains default; failures recorded as `crawl4ai:<url>`. |
| **ChangeDetection.io** | Done | Set `CHANGEDETECTION_URL` (+ `CHANGEDETECTION_API_KEY`). Compose: `--profile changedetection`. Enrichment result may include `change_detail`; digests still used when CD is off. |
| **GLEIF** | Done | `POST /v1/match/lei` — public GLEIF JSON:API, Postgres cache 7d, `GLEIF_RPM`. |
| **Overture / places** | Done | `POST /v1/match/places` — `OVERTURE_URL` search API if self-hosted; else Nominatim fallback (`NOMINATIM_*`). |
| **DE / TED tenders** | Hardened | `POST /v1/tenders/de` and `/ted` return structured `error` + `message`; import size limits; bad OCDS rows skipped. |
| **DE signals** | Expanded | Additional B2B segments/signals in `src/research.ts`; opportunities stay `hypothesis`. |

Default `docker compose up` stays light (profiles off). Env reference: [`.env.example`](../.env.example), [SETUP.md](SETUP.md).

## Phase 3 — Business Ultra pilot

- Contract + sample client: [BUSINESS_ULTRA.md](BUSINESS_ULTRA.md), `examples/business-ultra-client.ts`.
- Wire into Business Ultra `apps/api` with `DI_BASE_URL` + `DI_API_KEY` (server-side only).
- Public URL only behind TLS proxy; local pilot: `http://127.0.0.1:<API_PUBLISH_PORT>`.

## Later / ops

- Backups, retention, monitoring, key rotation, egress firewall before real customer data.
- No multi-tenant SaaS rewrite, no Next.js rewrite, no Stripe in this appliance.
