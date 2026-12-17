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

## Phase 4 — B2B enrichment supplements (done)

Quellenpolitik: [SOURCES-B2B.md](SOURCES-B2B.md). Alles nur Firmen-Vorschläge, nie Stammdaten-Overwrite.

| Item | Status | Notes |
|---|---|---|
| **GLEIF / Places am Job** | Done | `MATCH_AUTO=1` hängt `matches.lei` / `matches.places` nicht-blockierend an Enrichment-Ergebnisse. Endpoints `POST /v1/match/*` unverändert. |
| **Register / Handelsregister** | Stub + Interface | Kein freier öffentlicher Maschinen-API. `src/sources/register.ts` + optional `REGISTER_API_URL`. |
| **Tender ↔ Firma** | Done | Lokale `di.tenders`-Suche → `tender_hits` (ocid, title, date, score). |
| **Karriere / Presse-Signale** | Done | JobPosting-JSON-LD, Headlines auf Deep-Pages, `meta.job_count` / press quotes; Status `candidate`. |
| **Bundesanzeiger** | Stub + optional | `src/sources/bundesanzeiger.ts`; `BUNDESANZEIGER_ENABLE=1` + URL mit Timeout/Size-Limits. |
| **Docs / Status / UI** | Done | `SOURCES-B2B.md`, Roadmap, `GET /v1/status` Flags, Ops-Console DE-Texte für `matches` / `tender_hits`. |

## Later / ops

- Backups, retention, monitoring, key rotation, egress firewall before real customer data.
- No multi-tenant SaaS rewrite, no Next.js rewrite, no Stripe in this appliance.
- Plug licensed register/Bundesanzeiger backends into the Phase-4 adapters when contracts exist.
