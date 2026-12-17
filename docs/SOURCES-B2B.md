# B2B-Quellen (Phase 4)

Was Data Intelligence für **Firmen** anreichert — und was bewusst **nicht**.

## Prinzipien

- Nur B2B / Unternehmensdaten. Keine Personen-Suche, keine privaten Socials, kein Harvesting persönlicher Telefon-/E-Mail-Daten über das hinaus, was bereits auf der Firmen-Website (Impressum / JSON-LD) steht.
- Alle neuen Felder sind **Vorschläge** mit Quell-URL bzw. Provider-Hinweis. Aufrufer-Stammdaten werden **nie** überschrieben.
- Standard-`docker compose up` bleibt schlank. Optionale Adapter nur über Env-Flags.

## Was wir holen

| Quelle | Status | Wie |
|---|---|---|
| Firmen-Website (HTTPS, statisch / optional Crawl4AI) | Aktiv | JSON-LD, Impressum-Hinweise, Karriere-/Presse-Signale |
| GLEIF LEI | Aktiv | `POST /v1/match/lei`; bei `MATCH_AUTO=1` auch am Enrichment-Ergebnis unter `matches.lei` |
| Orte (Overture / Nominatim) | Aktiv | `POST /v1/match/places`; bei `MATCH_AUTO=1` → `matches.places` |
| Lokale Vergaben `di.tenders` | Aktiv | Nach Enrichment: Name/Domain-Hints → `tender_hits` (kein neuer Scrape) |
| Unternehmensregister / Handelsregister | Stub | Kein freier Maschinen-API. Interface: `src/sources/register.ts` + optional `REGISTER_API_URL` |
| Bundesanzeiger | Stub / optional | Kein freier Bulk-API. Interface: `src/sources/bundesanzeiger.ts`; bei `BUNDESANZEIGER_ENABLE=1` + URL strikt limitierter Feed/API-Fetch |

## Was wir nicht holen

- NorthData-, Creditreform- oder ähnliche **kostenpflichtige** Register-APIs (kein eingebauter Key/Scraper).
- Interaktive Portale mit Captcha (unternehmensregister.de, handelsregister.de, bundesanzeiger.de UI) — **kein** HTML-Scraper.
- Personenprofile, Xing/LinkedIn-Privatdaten, Mobilnummern aus Drittanbieter-Dumps.

## Rechtlicher Hinweis (kurz)

Nutzungsbedingungen, robots.txt und Gebührenmodelle der Register-/Bekanntmachungsportale ändern sich. Diese Appliance liefert Adapter und ehrliche Limits; der Betreiber ist für die **eigene** Rechtsgrundlage (Lizenzvertrag, erlaubter Feed, Rate Limits) verantwortlich. Vorschläge sind keine amtlichen Auszüge.

## Env-Flags (Phase 4)

```bash
# Nach Website-Enrichment LEI + Places anhängen (nicht-blockierend)
MATCH_AUTO=1

# Lizenzierte/eigene Register-Search-API (Antwort: {results:[{name,register_id,...}]})
REGISTER_API_URL=https://register.example/api
# REGISTER_API_TOKEN=
# REGISTER_LOOKUP=0   # hart aus, auch wenn URL gesetzt

# Optionaler Bundesanzeiger-Feed/API (Timeout 12s, max 1MB)
BUNDESANZEIGER_ENABLE=1
BUNDESANZEIGER_URL=https://notices.example/feed.xml
```

Details: [ROADMAP.md](ROADMAP.md), [.env.example](../.env.example).
