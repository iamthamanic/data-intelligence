# Full Gate Suite — data-intelligence

- **HEAD_SHA:** `a2290d3aca5f1708c77f6c60277c11114f530129`
- **Prior HEAD (pre-fix):** `ff5804f3389a6a1d0967b58d6a49e5111401da83`
- **Date:** 2026-12-17
- **Committed:** yes — `fix(enrich): reuse AI cost reservation on job retry` (pushed to `origin/main`)
- **Overall:** **WARN**

---

## A) Test Gate verdict

## Test Gate — PASS

- Depth: standard
- Profile: api-only (auto via detect-stack.sh)
- Scope: both (API + worker; no separate FE package)
- checksCommand: skipped (none in project.yaml; absent yaml)

### Language / app profile
- Primary language(s): ts
- Application type: api
- Recommended required: typecheck, lint, test, typed-strict (touched), secureByDefault RG, npm audit (high+)
- Node lint/tsc forced: n/a (JS/TS)

| Check | Command / probe | Exit | Result |
|-------|-----------------|------|--------|
| typecheck | `npm run check` (`tsc --noEmit`) | 0 | PASS |
| lint | `npm run lint` (= tsc) | 0 | PASS |
| test | `npm test` | 0 | PASS (29 pass, 1 skip) |
| typed-strict | rg loose `any` on repo (no dirty pre-fix scope) | — | PASS* |
| secureByDefault | B-10 / P-06 / F-03 RGs | — | PASS |
| npm audit | `npm audit --audit-level=high` | 0 | PASS (0 high/critical; 4 moderate) |
| gitleaks | local `.env` only (gitignored) | — | PASS for tracked tree |
| prettier | `--check` (optional) | — | SKIP as required gate (style debt noted) |

### Notes
- \* Legacy `: any` / `as any` in `src/research.ts`, `src/match.ts` (and OpenAPI `unrepresentable: "any"`) — not on required FAIL for this run (clean tree / post-fix only `main.ts`). Boy Scout if those files are next touched.
- Auto-provisioned: none
- `.qa/project.yaml` missing — bootstrap recommended, not forced here (audit mode report-only for docs)

---

## B) Audit Runner verdict

**Mode:** audit (read-only script + quality chain)

**Contract:** **BLOCKED_CONTRACT** signals (missing required docs) → overall quality cannot be full PASS.

| Required doc | Present |
|--------------|---------|
| AGENTS.md | no |
| docs/ARCHITECTURE.md | no |
| docs/PRD.md | no (have `docs/PRD-PHASE1.md`) |
| .qa/project.yaml | no |
| README.md | yes |
| .env.example / .gitignore | yes |
| Broken internal md links | 0 |

**Quality chain:**

| Specialist | Status | Verdict |
|------------|--------|---------|
| @audit-changes | ran (branch/post-fix; test-gate PASS; SOLID lite) | WARN — God-file `main.ts` (~550 LOC), duplicated match-cache helpers |
| @ponytail-audit | ran | WARN — see cuts below |
| @codebase-realignment | ran | WARN — no binding ARCHITECTURE.md → cannot prove Soll drift; propose create arch contract |
| UI reuse | SKIPPED | `has_ui: false` for SPA; ops HTML present but no styleguide component system |

**Ponytail (ranked):**
1. `shrink:` `src/main.ts` — split enqueue/worker/routes. [src/main.ts]
2. `yagni:` duplicate `matchCacheGet/Set` in enrich worker and HTTP match routes. [src/main.ts]
3. `delete:` consider whether `docs/UI_STYLEGUIDE.md` is required without SPA (inventory flagged has_ui false). [docs/UI_STYLEGUIDE.md]
4. `stdlib:` lint script aliases tsc only — fine for appliance; optional eslint later.

net: modest — not a bloat disaster; main concentration is `main.ts`.

**Audit-runner overall:** **WARN** (contract gaps + quality WARN; no FAIL_QUALITY blockers after composition fix)

---

## C) Composition Gate verdict + proof path

## Composition Gate — CLEAR

- HEAD_SHA: `a2290d3aca5f1708c77f6c60277c11114f530129`
- Proof: `.qa/runs/composition-gate-enrichment.md`

Events covered: enrich lifecycle, webhook notify, daily monitor cron, tender import → tender_hits, MATCH_AUTO attaches.

**Fix applied (round 1):** enrich retry reused monthly-cap miss when `di.costs` already reserved for the same job → now reuses reservation (`SELECT … FOR UPDATE`).

---

## D) API Design findings (priority)

Surface: Fastify `/v1` under Bearer auth; OpenAPI at `/docs/`.

| Priority | Gap | Recommendation (propose only — no mass break) |
|----------|-----|-----------------------------------------------|
| P1 | Inconsistent error envelope (`error` string vs nested; `missing` vs `not_found`) | Standardize `{ error: { code, message, details? } }` in next minor; keep aliases |
| P1 | List pagination only `offset` (signals/segments/…); no `limit`/`total`/`cursor` | Add `limit` + `meta.total` or cursor; document max 100 |
| P2 | Verby/collection mix: `POST /v1/enrichments` (good) vs action-ish `tenders/ted`, `discoveries` | Keep; document as RPC-style subresources under v1 |
| P2 | `202` on enrich without `Location: /v1/jobs/{id}` | Add Location header (non-breaking) |
| P2 | Idempotency: header → `erp:` prefix; 409 `idempotency_conflict` — good; batch item keys undocumented in OpenAPI narrative | Document in README/OpenAPI |
| P3 | Flat responses (no `data` wrapper) — OK for internal appliance | Keep; note if public partner API later |
| P3 | Rate-limit headers not exposed | Optionally add X-RateLimit-* |
| P3 | Versioning stuck at path `/v1` — good | Maintain compatibility policy in ARCHITECTURE |
| OK | Zod validation → 422; SourceError status mapping; webhook HMAC | Retain |

---

## E) Security Checklist SC-01…07

Proof: `.qa/runs/security-checklist-full.md` — **PARTIAL**

| ID | Result |
|----|--------|
| SC-01 | N/A (single-key appliance; multi-tenant IDOR not applicable) |
| SC-02 | PASS |
| SC-03 | PASS |
| SC-04 | PASS (moderate cheerio noted) |
| SC-05 | PARTIAL |
| SC-06 | PASS |
| SC-07 | PARTIAL |

---

## F) Security Review findings

Proof: `.qa/runs/security-review-full.md`

Highlights: B-03/B-04/B-10/P-05/P-06 PASS; B-05 headers OPEN; F-03 sessionStorage API key OPEN (appliance-accepted); P-01 moderate cheerio; `/docs/` unauthenticated.

---

## G) Top 10 actions ranked

1. Add `AGENTS.md` + `.qa/project.yaml` (testGate/typedStrict/security) — unblocks audit contract.
2. Add `docs/ARCHITECTURE.md` (or rename/link PRD-PHASE1 as binding) — realignment Soll.
3. Split `src/main.ts` worker vs HTTP routes — maintainability + reviewability.
4. Deduplicate match-cache helpers — DRY.
5. Standardize API error codes + optional `Location` on 202 — API design P1/P2.
6. Security headers (or document mandatory proxy headers) — B-05.
7. Structured 401/429 logging + one alert path — SC-05.
8. Backup/restore runbook + one rehearsal note — SC-07.
9. Boy Scout: remove `any` in `research.ts` / `match.ts` on next touch — typed-strict debt.
10. Track cheerio/css-what moderate advisories — SC-04/P-01.

---

## H) Overall

**WARN**

- Test gate: **PASS** (evidence above)
- Composition: **CLEAR** after fix (committed + pushed)
- Security checklist: **PARTIAL** (honest N/A/PARTIAL on SC-01/05/07)
- Audit contract: missing required docs
- No claim of full quality PASS (contract + WARN specialists)

**Committed:** yes (`a2290d3`) · **Pushed:** yes (`origin/main`)
