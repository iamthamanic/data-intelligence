# Composition Gate — enrichment

- HEAD_SHA: a2290d3aca5f1708c77f6c60277c11114f530129
- Date: 2026-12-17
- Verdict: CLEAR
- Fix round: 1 (AI cost reservation reuse on enrich retry)

## Event

Operator (or daily monitor / batch) enqueues a company enrichment; Graphile Worker runs `enrich`, optionally attaches MATCH_AUTO / tender_hits / Bundesanzeiger, persists job result, and may fan out one signed webhook `notify`.

## Hop chain

1. **Producer:** `POST /v1/enrichments` | `POST /v1/batch-enrichments` | cron `monitor` (`0 5 * * *`) → `enqueue` (`src/main.ts`)
2. **Persist:** `di.jobs` insert + `graphile_worker.add_job('enrich')` (idempotency via `idem`)
3. **Worker:** task `enrich` — claim `UPDATE … state!='completed'`, `research()`, optional AI under monthly cap, `attachMatches` / `attachTenderHits` / `attachBundesanzeiger`
4. **Persist result:** `state='completed'` + `result` JSON (includes `matches`, `tender_hits`, …)
5. **Side-effect:** same CTE may `add_job('notify')` iff `WEBHOOK_URL` set → HMAC POST to operator URL
6. **Consumer/UI:** `GET /v1/jobs/:id`, `GET /v1/companies/:external_id`, ops console `/`

Related path: `POST /v1/tenders/import|de` → `di.tenders` → later enrich reads via `attachTenderHits` (local only).

## Simulations

| Case | Intended | Composed | Result |
|------|----------|----------|--------|
| 1 event, N actors | One enrich job → one completed result; webhook once if configured; MATCH_AUTO attaches once per successful enrich attempt; batch = N jobs / N notifies; monitor = one job per monitor per calendar day (`daily:id:date`) | Graphile assigns one worker job; notify enqueued only from completed CTE; monitor idem keys prevent same-day duplicates; tender_hits are suggestions on the job result (not N outbound scrapes) | pass |
| invalid / missing | Bad body → 422; missing webhook pair → boot fail if URL set without secret; MATCH_AUTO off → no LEI/places; tender/register/BA failures → `failed[]`, job still completes | Zod on routes; webhook config validated at `build()`; `attachMatches` gated; try/catch around tender/BA; notify task throws if misconfigured at delivery time (only scheduled when URL set) | pass |
| 2 consumers / crash | No duplicate webhook for one completion; enrich retry must not strand AI as false `ai_limit` after prior `di.costs` reserve; notify retries independently (max 5) | Graphile job lock + completed short-circuit; **fixed:** prior `di.costs` row for same job id reuses reservation (`for update`) instead of counting as monthly miss; notify is separate job after atomic completed write | pass (after fix) |

## Flags

| Tag | Severity | Hops | Why local review missed it | Fix |
|-----|----------|------|----------------------------|-----|
| `stuck-state:` / `reinterpret:` | flag | enrich AI reserve → crash/retry → analysis | Unit tests cover MATCH_AUTO attach, not cost-row + retry composition | **done** in `src/main.ts` (reuse prior `di.costs` for job id) |
| `cardinality:` (note) | note | MATCH_AUTO / GLEIF on enrich retry | External suggest calls may re-fire on full enrich retry | open — acceptable for suggestions; not a user-visible duplicate webhook |

## Skip reason

n/a
