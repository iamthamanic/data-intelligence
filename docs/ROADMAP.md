# Roadmap (post–Phase 1)

Items from the v0.1 README *Ausbaustufen*. Not in scope for Phase 1.

## Phase 2

| Item | Intent |
|---|---|
| **Crawl4AI** | JS-rendered pages beyond static UTF-8 HTML |
| **ChangeDetection.io** | Richer change tracking than digest compare |
| **GLEIF** | Legal-entity matching / LEI alignment |
| **Overture** | Broader firm / place matching |
| **DE / TED tenders** | Move experimental `POST /v1/tenders/de` and `POST /v1/tenders/ted` toward production-grade import and validation |
| **Real German signal evaluation** | Stronger evaluation of live DE market signals |

These services are **not** bundled. Current stack: own HTTPS fetches, content digest compare, Graphile Worker.

## Later product tests

- **Business Ultra** as first external test client against the **generic** REST API (no product-specific connector in-repo until that pilot).
- Ops hardening already called out for pilot: backups, retention, monitoring, key rotation, egress firewall — before real customer data.
