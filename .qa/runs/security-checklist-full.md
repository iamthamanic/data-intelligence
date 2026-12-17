# Security Checklist — data-intelligence

- **Date:** 2026-12-17
- **Mode:** audit
- **HEAD SHA:** a2290d3aca5f1708c77f6c60277c11114f530129
- **Stack notes:** Self-hosted Fastify + Postgres + Graphile Worker appliance; single shared Bearer `API_KEY` (not multi-tenant SaaS).
- **Verdict:** PARTIAL

## Summary

| ID | Gate | Result | Severity | Notes |
|----|------|--------|----------|-------|
| SC-01 | Authorization / IDOR | N/A (documented) | — | Single-key appliance: any holder of `API_KEY` can read/write all jobs/monitors/tenders. No per-user ownership model. Multi-tenant IDOR N/A until multi-key/RBAC. |
| SC-02 | Never trust the client | PASS | Critical | Zod schemas on mutating `/v1` bodies; `.strict()` on several tender/match routes; server computes AI quota / digests; `external_id` not used as authz boundary beyond resource lookup. |
| SC-03 | Rate limiting | PASS | Important | `@fastify/rate-limit` max 120/min global; GLEIF/places soft RPM in `match.ts`. No separate stricter auth bucket (auth is shared key, not login). |
| SC-04 | Supply chain | PASS | Important | `package-lock.json` committed; `npm ci` usable; `npm audit --audit-level=high` → 0 high/critical (4 moderate via cheerio/css-what). No Dependabot evidence in-repo. |
| SC-05 | Logging & monitoring | PARTIAL | Important (launch) | `console.error` on pool errors; no Sentry/central logs; no auth-abuse alert. Operator-owned per PRD. |
| SC-06 | Secrets | PASS | Critical | `.env` gitignored; not in git history; boot fails closed without `API_KEY` (32+) / `DATABASE_URL`; webhook secret min 32; no B-10 hardcoded secret defaults in `src/`. Local `.env` present on disk (expected). Admin UI keeps key in `sessionStorage` (appliance UX). |
| SC-07 | Backups & recovery | PARTIAL | Important (launch) | Docs assign backups to operator; no automated backup/restore rehearsal evidence in repo. Compose volume for Postgres exists; rollback = prior image/tag (operator). |

## Evidence

### SC-01
- Test performed: Code + PRD review (`docs/PRD-PHASE1.md`: “Not multi-tenant: one shared Bearer API key”).
- Result: N/A for classic User-A/User-B IDOR; **PARTIAL** if this instance is exposed to multiple untrusted integrators sharing one key (then all data is shared by design).

### SC-02
- Zod `company` / match / tenders schemas; mass-assignment limited; `PUT /v1/internal/llm-config` authenticated and schema-bound (mutates process env — appliance trust model).

### SC-03
- `app.register(limit, { max: 120, timeWindow: "1 minute" })` in `src/main.ts`.

### SC-04
- Lockfile present; audit high=0 critical=0 moderate=4 (cheerio chain).

### SC-05
- No error SDK / paging alert found in codebase or compose.

### SC-06
- `git check-ignore` → `.env`; `git log -- .env` empty; gitleaks hits only local untracked `.env` (values not recorded here).
- RG B-10: no `process.env.*SECRET\|\| 'literal'` in `src/`. Example client uses `DI_API_KEY \|\| API_KEY` (alt env names, not hardcoded secret).

### SC-07
- README/PRD/ROADMAP mention operator backups; no restore script or rehearsal log.

## Findings to fix

| ID | Issue | Action |
|----|-------|--------|
| SC-05 | No security-event logging / abuse alert | Add structured auth-deny + rate-limit logs; optional alert webhook |
| SC-07 | No backup/restore proof | Document Compose volume backup + one restore drill date |
| SC-04 | Moderate cheerio/css-what | Track upstream; avoid `npm audit fix --force` (breaking) until cheerio patches |
| SC-01 follow-up | Shared key = full data plane | If multiple CRM tenants: split keys or row-level tenancy (product decision) |

## Out of scope / N/A

- SC-01 multi-tenant IDOR — N/A for current single-key appliance contract.

## Secure-by-Default cross-ref

- Related: B-03 (API key gate), B-04 (parameterized SQL), B-10 (fail-closed secrets), P-05 (rate limit), P-06 (worker/notify), F-03 (sessionStorage API key in admin UI).
- `@security-review` also run: yes (same session).

## Next steps

1. Operator: enable TLS reverse proxy + rotate `API_KEY` if ever logged.
2. Add minimal security logging (401/429 counts).
3. Schedule Postgres backup + restore rehearsal; record in ops notes.
4. Decide multi-tenant auth before selling to multiple untrusted parties on one instance.
