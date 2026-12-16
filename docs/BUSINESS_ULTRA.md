# Business Ultra ↔ Data Intelligence (Phase 3)

Business Ultra lives at `…/2-DEV-PROJEKTE/business-ultra` (Fastify + Vite monorepo). It should call Data Intelligence as a **generic** B2B enrichment appliance — no product-specific connector inside DI.

## Local URL

Default Compose publish is loopback. If `setup.sh` found port 8080 busy, use **18080**:

```bash
export DI_BASE_URL=http://127.0.0.1:18080   # or :8080
export DI_API_KEY="$(grep '^API_KEY=' /path/to/data-intelligence/.env | cut -d= -f2-)"
curl -sS "$DI_BASE_URL/health"
```

Do not put `DI_API_KEY` in the Business Ultra browser bundle. Call DI only from `apps/api` (server-side).

## Integration contract

| Step | Method | Path | Notes |
|---|---|---|---|
| 1 Start | `POST` | `/v1/enrichments` | Body: `external_id`, `company_name`, `website` (HTTPS), optional `profile`, `ai_enabled`. Header `Idempotency-Key`. → `202 { id }` |
| 2 Poll | `GET` | `/v1/jobs/{id}` | Until `state` is `completed` or `failed`. On success read `result.facts`, `segments`, `signals`, `opportunities`, `failed`, `changed`, `change_detail`, `analysis` |
| 3 Read | `GET` | `/v1/companies/{external_id}` | Latest completed snapshot for that ERP id |
| Optional | `POST` | `/v1/match/lei` | GLEIF LEI suggestions from name (+ country/city) |
| Optional | `POST` | `/v1/match/places` | Overture (if `OVERTURE_URL`) or Nominatim place candidates |
| Optional | `POST` | `/v1/monitors` | Daily re-enrichment 05:00 UTC |

Auth: `Authorization: Bearer $DI_API_KEY` on every `/v1/*` route.

## Sample client

Runnable copy-paste client in this repo:

```bash
DI_BASE_URL=http://127.0.0.1:18080 DI_API_KEY="$DI_API_KEY" \
  node --experimental-strip-types examples/business-ultra-client.ts \
  bu-42 "Beispiel GmbH" "https://firma.example"
```

Exports: `enrichAndWait`, `latestCompany`, `suggestLei`.

## Suggested Business Ultra next action

1. Add env to `business-ultra/apps/api`: `DI_BASE_URL`, `DI_API_KEY`.
2. Copy `examples/business-ultra-client.ts` into e.g. `apps/api/src/lib/dataIntelligence.ts` (or a small `@bu2/data-intelligence` wrapper).
3. On confirmed company website save, enqueue enrichment (server-side) and store the DI `job.id` / latest `result` on the company record.
4. Keep DI facts as **suggestions** — do not overwrite confirmed ERP Stammdaten automatically.

## Public URL

Only after TLS reverse proxy in front of loopback (see [SETUP.md](SETUP.md)). Hostinger deploy was not run from this phase (read-only / no spend). Until then Ultra should hit `http://127.0.0.1:<API_PUBLISH_PORT>`.
