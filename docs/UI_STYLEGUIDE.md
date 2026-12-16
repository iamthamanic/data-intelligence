# UI Styleguide — Data Intelligence Ops Console

**Status:** draft  
**Surface:** `src/admin.html` served at `GET /` by Fastify  
**Audience:** einzelner vertrauenswürdiger Betreiber (DE B2B Appliance)

## Goal

Dense, scannable operator console for enrichment, monitors, tenders, match, and integration status — not a marketing site and not multi-tenant SaaS chrome.

## Information architecture

1. Auth gate (API key → `sessionStorage`)
2. Sidebar / wrap nav: Dashboard · Anreicherung · Batch · Monitore · Listen · Umsatz · Vergaben · Entdeckungen · Match · Einstellungen
3. Settings: server flags via `GET /v1/status` + local console prefs (`localStorage`)

## Tokens (Blanc Instrument)

| Token | Role |
|-------|------|
| `--bg` / `--bg-deep` | Cool paper + technical grid wash |
| `--surface` / `--surface-2` | Panels and forms |
| `--ink` / `--muted` / `--faint` | Text hierarchy |
| `--accent` (`#1a4fd6`) | Cobalt primary actions / current nav |
| `--rail` | Dark sidebar |
| `--warn` / `--danger` / `--ok` | Status chips |
| `--display` / `--font` / `--mono` | Syne + IBM Plex Sans + IBM Plex Mono |
| `--radius` 6px / `--radius-sm` 3px | Precise corners |

Every panel/control carries short German explanations (lede, callouts, field hints, empty states). Avoid purple glass, forest mud, neon glow, and cream+terracotta defaults.

## States

- Auth: empty / invalid key / connected
- Async: loading status line, job poll (`queued`→`running`→`completed`/`failed`), empty JSON panes, HTTP errors in dark output
- Focus: `:focus-visible` ring on controls
- Motion: short panel enter; disabled under `prefers-reduced-motion`

## Accessibility

- German labels on all fields; `aria-current` on nav; `aria-live` on enrichment status
- Keyboard: forms and nav buttons operable without hover-only paths
- Contrast: dark sidebar + light main; accent buttons white on forest green
- Touch: primary buttons ≥2.5rem height; responsive nav wraps under ~820px

## Security UX

- API key only in `sessionStorage`; logout clears it
- No `.env` writes from the browser
- Status endpoint exposes booleans/hostnames only

## Acceptance (ops console)

- [ ] Login with valid Bearer key unlocks app; invalid key stays on gate
- [ ] Dashboard shows health, usage, integration chips without secrets
- [ ] Enrichment POSTs, polls job, shows facts/segments/signals/opportunities/sources/failed/analysis
- [ ] Batch, monitors list/create/delete, lists, revenue, tenders, discoveries, match forms call existing `/v1` routes
- [ ] Settings explains server `.env`; prefs persist in `localStorage`
