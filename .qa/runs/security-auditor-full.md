# Security Auditor — full summary (persisted)

- **Date:** 2026-12-17
- **Baseline HEAD (pre-hardening):** `a2290d3aca5f1708c77f6c60277c11114f530129`
- **Sources:** `.qa/runs/security-review-full.md`, `.qa/runs/security-checklist-full.md`, `.qa/runs/full-gate-suite-2026-12-17.md`

## Executive verdict

Single-key self-hosted appliance is **acceptable for a trusted-operator pilot** after the hardening items below. Residual risk is key leakage and browser-resident ops key (`sessionStorage`), not multi-tenant IDOR.

## Findings → remediation map

| ID / topic | Severity | Auditor status | Remediation in tree |
|------------|----------|----------------|---------------------|
| SSRF via Crawl4AI / ChangeDetection bypassing DNS pin | High | OPEN → fixed | `assertPublicTarget` before crawl/watch; `allowed()` rejects `.local`/`.internal`/…; Crawl4AI re-checks `allowed()` |
| `PUT /v1/internal/llm-config` powerful BYOK | Important | PARTIAL → fixed | Fail-closed unless `LLM_CONFIG_ENABLED=1`; HTTPS + public host (`assertLlmEndpoint`) |
| B-05 Missing security headers | Important | OPEN → fixed | `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, CSP (nonce on `/`, safer defaults elsewhere) |
| Unauthenticated `/docs/` | Important | OPEN → fixed | Public on loopback by default; Bearer when not loopback or `PROTECT_DOCS=1` |
| F-03 Ops UI `sessionStorage` API key | Important | Accepted | Kept; UI warning callout + docs |
| admin integration labels XSS | Important | called out | `escapeHtml` on integration keys/labels |
| Compose `:latest` optional images | Minor | OPEN → fixed | Pin Crawl4AI / ChangeDetection version tags |
| Contract docs missing | Gate WARN | OPEN → fixed | `AGENTS.md`, `docs/ARCHITECTURE.md`, `.qa/project.yaml` |
| SC-05 / SC-07 ops logging & backup | PARTIAL | deferred | Human runbook (proxy logs + DB volume backup) |
| Cheerio moderate advisories | Minor | monitor | No high/critical `npm audit` at baseline |

## Secure-by-default checklist (post-fix intent)

- [x] Research egress gated (HTTPS + public DNS)
- [x] Optional sidecars do not receive unvalidated URLs
- [x] Runtime LLM config disabled by default
- [x] Security headers on Fastify responses
- [x] Docs protected off-loopback / via flag
- [x] No secrets in `/v1/status`
- [x] Webhook HTTPS + HMAC secret length enforced at boot

## Still needs a human

- TLS domain + reverse proxy (Caddy/nginx/Tunnel) in front of loopback publish
- Hostinger / VPS firewall and backup schedule
- Paid / licensed register APIs (`REGISTER_API_URL`) if required
- Rotate `API_KEY` if ever pasted into a shared browser profile
