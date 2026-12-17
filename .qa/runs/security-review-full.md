# Security Review — data-intelligence (whole API/UI surface)

- **Date:** 2026-12-17
- **HEAD SHA:** a2290d3aca5f1708c77f6c60277c11114f530129
- **Scope:** Full API (`/v1`, `/health`, `/docs`, `/`) + ops `admin.html` + worker tasks
- **Context:** Self-hosted single-key appliance

## Secure-by-Default findings

| ID | Severity | Status | Finding |
|----|----------|--------|---------|
| B-03 | Important | PASS | `/v1/*` gated by Bearer `API_KEY` via `timingSafeEqual` on SHA-256 digests; `/` `/health` `/docs/` public by design |
| B-04 | Critical | PASS | SQL uses parameterized `$n` placeholders; no string-concat user SQL observed |
| B-10 | Critical | PASS | Boot throws if `API_KEY`/`DATABASE_URL` missing; webhook requires HTTPS + secret ≥32; no hardcoded secret fallbacks in `src/` |
| B-01 | — | N/A | No end-user password auth; shared API key |
| B-02 / B-07 / B-08 / B-09 | — | N/A / PARTIAL | No RBAC bundles; single key = full access (B-09: no client `x-user-id` trust). `PUT /v1/internal/llm-config` is powerful but key-gated |
| B-05 | Important | OPEN | No Helmet/CSP/HSTS headers on Fastify app; rely on reverse proxy |
| B-06 | Minor | PARTIAL | App rate limit present; edge/CDN DDoS left to operator |
| F-01 | Important | PARTIAL | Compose defaults loopback; TLS expected at proxy (documented) |
| F-03 | Important | OPEN (accepted for appliance) | Ops UI stores API key in `sessionStorage` (not localStorage token pattern, still browser-resident secret) |
| F-04 | Minor | N/A-ish | Bearer API (not cookie session); CSRF less relevant for pure Bearer clients; browser ops UI same-origin |
| F-05 | Important | PASS | No `NEXT_PUBLIC_*` / client-bundled server secrets; key entered by operator in UI |
| P-01 | Important | PASS* | No high/critical `npm audit`; *4 moderate (cheerio) |
| P-02 | Minor | PASS | Error handler maps 5xx to `processing_failed`; Zod details on 422 only |
| P-03 | — | N/A | No session cookies |
| P-04 | — | N/A | No file upload endpoints |
| P-05 | Important | PASS | Global 120/min + match soft limits |
| P-06 | Important | PASS (after fix) | Notify cardinality once per completion; enrich retry AI reservation reuse fixed in `a2290d3` |

## OWASP-oriented notes

- **Broken Access Control:** Shared key model — document residual risk if key leaks.
- **Injection:** Parameterized SQL + Zod; HTML scrape paths use cheerio (moderate advisory — parsing untrusted HTML).
- **Security Misconfiguration:** Missing security headers in-app; OpenAPI UI at `/docs/` is unauthenticated (spec disclosure).
- **SSRF:** Outbound fetch for research/webhooks — webhook `redirect: "error"`; research URL handling should remain HTTPS/public-IP constrained (`test` covers public addresses).
- **Sensitive data exposure:** Status endpoint strips secrets (`buildStatus`); ensure logs never print `API_KEY`/`AI_KEY`.

## Residual OPEN items (not blocking single-tenant pilot)

1. B-05 — add security headers or document proxy-only requirement in OPERATIONS.
2. F-03 — consider ephemeral memory-only key or httpOnly cookie for ops UI if browser threat model matters.
3. Unauthenticated `/docs/` — optional basic-auth at proxy.
4. Cheerio moderate CVEs — monitor upstream.
