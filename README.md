# Data Intelligence

Selbst hostbare REST-API für deutsche B2B-Firmenprofile, Marketingsegmente und Vertriebsindikatoren. Version 0.1 ist ein Pilot für einen einzelnen vertrauenswürdigen Betreiber (**Appliance**, kein Multi-Tenant-SaaS). PostgreSQL speichert alle Ergebnisse. Externe KI ist standardmäßig aus.

Phase-1-Ziel und Vertrag: [docs/PRD-PHASE1.md](docs/PRD-PHASE1.md). Kurzanleitung: [docs/SETUP.md](docs/SETUP.md). Spätere Ausbaustufen: [docs/ROADMAP.md](docs/ROADMAP.md). Alle Variablen: [.env.example](.env.example).

## Start mit Docker Compose (empfohlen)

```bash
./scripts/setup.sh
docker compose up -d --build
# Port kommt aus .env (API_PUBLISH_PORT, Standard 8080; setup.sh weicht auf 18080 aus wenn 8080 belegt ist)
curl -sS "http://127.0.0.1:${API_PUBLISH_PORT:-8080}/health"
```

- **Ops-Console (Admin-UI):** `http://127.0.0.1:<API_PUBLISH_PORT>/` — Anreicherung, Batch, Monitore, Listen, Umsatz, Vergaben, Entdeckungen, Match, Dashboard und Einstellungen. API-Key einmal eingeben (nur `sessionStorage`); dauerhafte Secrets bleiben in Server-`.env`.
- Swagger / OpenAPI: `/docs/`, `/docs/json`
- Health: `GET /health` (ohne Auth)
- Operator-Status (ohne Secrets): `GET /v1/status` (Bearer)

Standard: Compose veröffentlicht nur am **Loopback** (`API_PUBLISH_HOST=127.0.0.1`, Port `API_PUBLISH_PORT`). Im Container lauscht die API auf `HOST=0.0.0.0` (Docker-Default). Der API-Key aus `.env` gehört in vertrauenswürdige Server-Clients und die lokale Ops-Console hinter demselben Trust-Boundary — nie in öffentliche Browser-/Mobile-Apps.

### Öffentliche URL (sicher)

1. Reverse Proxy mit TLS (Caddy, nginx, Traefik) oder privater Tunnel (z. B. Tailscale / Cloudflare Tunnel) auf `127.0.0.1:8080` legen — siehe [docs/SETUP.md](docs/SETUP.md).
2. API-Port **nicht** roh ins Internet binden. Nur wenn der Proxy auf einem **anderen** Host liegt: `API_PUBLISH_HOST=0.0.0.0` in `.env`, Firewall auf den Proxy beschränken, TLS + API-Key behalten.
3. Rate-Limit und Auth bleiben serverseitig (gemeinsamer Bearer-Key).

### Bare Node + PostgreSQL

Node.js 24 und eine eigene PostgreSQL-Datenbank. `DATABASE_URL` und `API_KEY` (mindestens 32 Zeichen) setzen, dann:

```bash
npm ci
npm start
```

Der DB-Benutzer muss die Schemata `di` und `graphile_worker` anlegen dürfen. Für das ERP eine separate Datenbank mit eigenem Benutzer auf demselben Cluster vorsehen. Compose startet auch bei einer externen `DATABASE_URL` den eingebauten DB-Dienst (Volume bleibt). Die Engine schreibt keine ERP-Stammtabellen.

## CRM / ERP-Anbindung (Copy-Paste)

Der ERP-/CRM-Server sendet eine **bestätigte** HTTPS-Firmenwebsite und eine stabile `external_id`. Für mehrere Kontakte derselben Firma dieselbe ID verwenden und den Auftrag einmal pro Firma auslösen. Keine automatische Identitätsprüfung. Im Beispiel eigene Ziel-URL und Firmennamen einsetzen. Die Domain `.example` liefert absichtlich keine Live-Daten.

### 1. Enrichment starten

```bash
export API_KEY="$(grep '^API_KEY=' .env | cut -d= -f2-)"
export BASE=http://127.0.0.1:8080   # oder https://di.ihr-domain.tld hinter dem Proxy

curl -sS "$BASE/v1/enrichments" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Idempotency-Key: erp-42-v1' \
  -H 'Content-Type: application/json' \
  -d '{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"deep","ai_enabled":false}'
```

Antwort **202**: `{"id":"<job-uuid>"}`.

### 2. Job pollen

```bash
JOB_ID=<job-uuid>
curl -sS "$BASE/v1/jobs/$JOB_ID" -H "Authorization: Bearer $API_KEY"
```

`state` ist `queued` → `running` / `retrying` → `completed` oder `failed`. Bei `completed` enthält `result` die Felder `facts`, `segments`, `signals`, `opportunities`, `sources`, `failed`, `changed`, `analysis` und `checked_at`. Einträge in `failed` kennzeichnen Teilergebnisse.

### 3. Letztes Firmenprofil

```bash
curl -sS "$BASE/v1/companies/42" -H "Authorization: Bearer $API_KEY"
```

Fehlende Fakten bleiben ausgespart. Widersprüche stehen als mehrere Werte mit URL im selben Feld. Kein automatisches Überschreiben bestätigter Stammdaten im ERP.

### 4. Batch (1–100, nacheinander, nicht atomar)

```bash
curl -sS "$BASE/v1/batch-enrichments" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Idempotency-Key: erp-batch-1' \
  -H 'Content-Type: application/json' \
  -d '[{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"full"},{"external_id":"43","company_name":"Andere AG","website":"https://andere.example","profile":"basic"}]'
```

Antwort **202**: `{"ids":["…","…"]}`. Bei Wiederholung dieselbe Reihenfolge und denselben Batch-Schlüssel verwenden.

### 5. Monitor (täglicher Abruf 05:00 UTC)

```bash
curl -sS "$BASE/v1/monitors" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"full"}'

curl -sS -X DELETE "$BASE/v1/monitors/42" -H "Authorization: Bearer $API_KEY"
```

Erneutes `POST` ersetzt die Konfiguration für dieselbe `external_id`.

### 6. Webhooks (optional)

In `.env`: `WEBHOOK_URL` (HTTPS) und `WEBHOOK_SECRET` (≥32 Zeichen). Bei Abschluss: `POST` mit `{"id","state"}`; Header `X-DI-Timestamp` (ms) und `X-DI-Signature` = hex HMAC-SHA256 über `timestamp + "." + rawBody`. Zeitfenster und Signatur prüfen, doppelte Job-IDs ignorieren, Ergebnis per `GET /v1/jobs/{id}` laden. Bis zu fünf Zustellversuche. Fehlgeschlagene Recherchen per Polling abfragen.

### Idempotenz

Unveränderter `Idempotency-Key` verhindert doppelte Einzelaufträge. Bei geänderten Daten mit demselben Schlüssel folgt **409**. Für eine neue Recherche neuen Schlüssel verwenden.

| Profil | Maximale Seitenzahl inkl. Startseite | Erhebung |
|---|---:|---|
| basic | 2 | Startseite und erster passender Link, bevorzugt Impressum |
| full | 4 | zusätzlich Kontakt und Leistungen |
| deep | 7 | auch Projekte, Presse, Standorte, Karriere und Preise |

Der integrierte Parser liest statisches UTF-8-HTML über HTTPS bis 2 MB pro Seite, JSON-LD, mailto, tel und Registerhinweise. Er folgt nur ausgewählten Links derselben Origin und bis zu drei Weiterleitungen derselben Domain einschließlich www. Nur zugelassene Quellen verwenden. Keine automatische Prüfung von Nutzungsbedingungen oder robots.txt. Ein optionales Feld feed verarbeitet bis zu 15 RSS- oder Atom-Titel. Signale sind Schlüsselworttreffer. Auch alte Meldungen oder verneinte Aussagen können Treffer sein. Vertriebschancen sind regelbasierte Hypothesen. Die deutschen Regeln liegen in src/research.ts.

## Weitere Endpunkte

Monitors und Webhooks: siehe Abschnitte oben. Kurzüberblick:

| Route unter /v1 | Funktion |
|---|---|
| GET /signals, /segments, /opportunities, /competitors | Letzte erfolgreiche Profile, je 100 ab offset. Für Wettbewerber `competitor=true` setzen. `changed` vergleicht den Seiteninhalt mit der letzten identischen Anfrage. Es gibt keine quellenübergreifende Ereignishistorie. |
| POST /events | Umsatz in Cent, z. B. `{"event_id":"o-1","external_id":"42","day":"2026-12-01","service":"HVZ","cents":12500}`. Wiederholte ID wird ignoriert. |
| GET /revenue | Letzte 30 Tage gegen vorherige 30 Tage. `review_decline` bei über 50 Prozent Rückgang. Maximal 500 Firmen. |
| POST /tenders/import | OCDS-Paket mit `releases`. Dubletten anhand `ocid` und `id`. Ungültige Einzelmeldungen werden übersprungen. |
| GET /tenders?q=Tiefbau | Bis zu 100 lokale Vergaben. |
| POST /tenders/de | Deutscher Tagesimport mit `{"day":"2026-12-01"}`. Strukturierte Fehler (`error`/`message`). `DE_ACCEPT` optional. |
| POST /tenders/ted | TED-Suche mit `{"query":"CY=DE"}`. Validierung und klare HTTP-Fehler. Kein lokaler Import. |
| POST /match/lei | GLEIF-LEI-Vorschläge aus Name (+ Land/Stadt). Öffentliche API, Cache 7 Tage. |
| POST /match/places | Orts-/Firmenkandidaten: Overture (`OVERTURE_URL`) oder Nominatim-Fallback. |
| POST /discoveries | `{"query":"Tiefbau Berlin"}`. Erfordert eigene SearXNG-Instanz mit aktiviertem JSON und `SEARCH_URL`. Gibt unbestätigte Kandidaten zurück. |
| GET /usage | Reservierte Aufrufe und gemeldete Tokens für den laufenden DB-Kalendermonat. |
| GET /status | Operator-Flags: Integrationen inkl. Phase-4 (`match_auto`, `register`, `bundesanzeiger`, `tender_link`) — Booleans + Hostnames, keine Secrets. |
| GET /monitors | Liste der gespeicherten Monitore (`id`, `request`). |

Phase-4-Ergänzungen am Enrichment-Ergebnis (Vorschläge): bei `MATCH_AUTO=1` → `matches.lei` / `matches.places`; immer lokal → `tender_hits` aus `di.tenders`; optional Register/Bundesanzeiger über Env. Details: [docs/SOURCES-B2B.md](docs/SOURCES-B2B.md), [docs/ROADMAP.md](docs/ROADMAP.md).

## KI und Kosten

AI_URL ist die vollständige URL eines kompatiblen Chat-Completions-Endpunkts. AI_MODEL, AI_KEY und AI_MONTHLY_CALLS setzen. Die letzte Variable begrenzt Aufrufe, keine Geldbeträge. Nur bei ai_enabled=true wird ein gekürzter Auszug der Startseite übertragen. Einfache Maskierung für E-Mail und Nummern ersetzt keine Datenschutzprüfung. Bei gleicher Anfrage und unverändertem Inhalt wird eine vorhandene Analyse wiederverwendet. Der Beleg muss im übertragenen Text vorkommen. Seine sachliche Aussagekraft muss ein Mensch prüfen.

Der optionale Modelltest kostet vier Anfragen je Modell außerhalb des Worker-Limits. Mit gesetzten AI_URL und AI_KEY über BENCH_MODELS=modellA,modellB node src/benchmark.ts ausführen. Vier synthetische Branchenfälle prüfen Format, Textbeleg, Branchentreffer und Laufzeit. Kein Beleg für produktive Modellqualität.

## Entwicklung und Freigabe

```bash
npm ci
npm run check   # oder: npm run lint (gleiche Typecheck-Prüfung)
npm test
TEST_DATABASE_URL=postgres://user:password@localhost:5432/di_test npm test
```

Nur eine isolierte leere Testdatenbank verwenden. Der Integrationstest legt Tabellen an, startet einen Worker und lässt Testdaten zurück. Ohne `TEST_DATABASE_URL` wird er übersprungen. Lokaler Nachweis mit Node 24, PostgreSQL 19 und statischen Testseiten. Der Test verwendet keine kostenpflichtigen Dienste.

Vor dem Pilotbetrieb Compose mit PostgreSQL 17, externe Quellen, Berechtigungen, Egress-Firewall und Webhooks prüfen. Die lokale API hat einen gemeinsamen Schlüssel und keine Mandantentrennung. Aufträge und Ergebnisse bleiben gespeichert. Löschfristen, Backups, Überwachung und Schlüsselrotation vor der Verarbeitung echter Kundendaten einrichten. Kein Lasttest für große Bestände. Die Ops-Console unter `/` ist die Betriebsoberfläche für den Appliance-Betreiber (siehe [docs/UI_STYLEGUIDE.md](docs/UI_STYLEGUIDE.md)).

### Optionale Phase-2-Dienste

Standard-Compose bleibt schlank. Profile nur bei Bedarf:

```bash
# JS-Rendering
docker compose --profile crawl4ai up -d
# in .env: CRAWL4AI_URL=http://crawl4ai:11235  (oder http://127.0.0.1:11235)

# ChangeDetection.io
docker compose --profile changedetection up -d
# in .env: CHANGEDETECTION_URL=http://changedetection:5000  (+ CHANGEDETECTION_API_KEY)
```

GLEIF braucht keine Extra-Container. Overture Places: eigene Search-API unter `OVERTURE_URL`, sonst Nominatim-Fallback. Details: [docs/ROADMAP.md](docs/ROADMAP.md), [docs/SETUP.md](docs/SETUP.md), [.env.example](.env.example).

Business Ultra als erster Client: [docs/BUSINESS_ULTRA.md](docs/BUSINESS_ULTRA.md), Beispiel `examples/business-ultra-client.ts`.

Apache-2.0 für den Projektcode. Abhängigkeiten und fremde Daten unterliegen ihren eigenen Lizenzen.
