# UI Styleguide — Data Intelligence Ops Console

**Status:** draft  
**Surface:** `src/admin.html` served at `GET /` by Fastify  
**Audience:** einzelner vertrauenswürdiger Betreiber (DE B2B Appliance, oft ohne Code)  
**Visual system:** Kontor Signal (replaces Blanc Instrument)

## Goal

Klarer Einstieg für Non-Tech (Docker + `.env` + erste Firma + CRM-Bausteine), danach eine schlanke Arbeitsfläche. Alle API-Fähigkeiten bleiben erreichbar — fortgeschrittene Werkzeuge unter **Erweitert**.

## Information architecture

1. **First-run wizard** (gate, bis Health + Key + optional erste Firma / CRM):
   1. Was ist Data Intelligence
   2. API-Key aus `.env` / `setup.sh`-Erfolgsbox
   3. Verbindungstest (`/health` + `/v1/status`)
   4. Erste Anreicherung (geführt, überspringbar)
   5. CRM anbinden Make/Zapier/n8n (überspringbar)
2. Nach Abschluss: `localStorage di_onboarded` — gültiger Key springt direkt in die App
3. **Primary nav:** Start · Anreichern · Ergebnisse · CRM · Einstellungen
4. **Erweitert** (details): Batch JSON · Monitore · Listen · Umsatz · Vergaben/TED · Entdeckungen · Match LEI/Places
5. Settings: Server-Flags via `GET /v1/status` + lokale Prefs (`localStorage`) + Assistent erneut

## Start as command desk

- Hero: short lede + quiet „Status aktualisieren“
- **Command strip:** one primary CTA (Firma anreichern) + two secondary routes (Ergebnisse, CRM)
- **Desk grid:** Systemstatus metrics + compact Hinweise (not a wall of callout cards)
- Integrations as a single quiet block underneath

## Tokens (Kontor Signal)

| Token | Role |
|-------|------|
| `--bg` / `--bg-deep` | Cool stone wash (no technical grid) |
| `--surface` / `--surface-2` | Nested / elevated panels |
| `--ink` / `--muted` / `--faint` | Text hierarchy |
| `--accent` (`#0d7a6f`) | Teal primary actions / focus / brand seal |
| `--rail` (`#0b0f16`) | Graphite sidebar |
| `--rail-active` | Soft teal wash + 3px left bar for current nav |
| `--warn` / `--danger` / `--ok` | Status chips + callouts + wizard success |
| `--display` / `--font` / `--mono` | Instrument Sans + JetBrains Mono |
| `--radius` 10px / `--radius-sm` 6px | Soft precise corners |

German ledes, quiet Hinweise, empty states und Wizard-Fortschritt. Avoid purple glass, cobalt+Syne “Blanc Instrument”, neon glow, cream+terracotta defaults.

## States

- Auth / wizard: empty → key paste → health+status → guided enrich → CRM skip/finish
- Async: loading status line, job poll (`queued`→`running`→`completed`/`failed`), empty JSON panes
- Focus: `:focus-visible` ring; motion: panel enter + subtle success fade; disabled under `prefers-reduced-motion`

## Accessibility

- German labels; `aria-current` on nav; `aria-live` on enrichment / wizard status
- Keyboard: forms and nav operable without hover-only paths
- Contrast: dark sidebar + light main; accent buttons white on teal
- Touch: primary buttons ≥2.5rem; responsive nav wraps under ~820px

## Security UX

- API key only in `sessionStorage`; logout clears it
- No `.env` writes from the browser; warn against sharing the key
- Status endpoint exposes booleans/hostnames only

## Acceptance (ops console)

- [ ] First visit shows 5-step wizard; invalid key stays on step 2
- [ ] Health + `/v1/status` unlock step 4; CRM step skippable
- [ ] Primary nav: Start · Anreichern · Ergebnisse · CRM · Einstellungen
- [ ] Erweitert still exposes batch, monitors, lists, revenue, tenders, discoveries, match
- [ ] Enrichment POSTs, polls job, shows structured result sections
- [ ] Settings explains server `.env`; prefs persist; „Assistent erneut“ clears onboard flag
- [ ] Start reads as calm command desk (one primary CTA), not a tile/callout dump
