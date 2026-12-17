# Data Intelligence

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-24%2B-green.svg)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED.svg)](compose.yaml)
[![API](https://img.shields.io/badge/API-REST%20%2F%20v1-111827.svg)](#crm--erp-anbindung)

Selbst hostbare **REST-API** für deutsche B2B-Firmenprofile, Marketingsegmente und Vertriebsindikatoren.

| | |
|---|---|
| **Modell** | Appliance für einen vertrauenswürdigen Betreiber (kein Multi-Tenant-SaaS) |
| **Speicher** | PostgreSQL (`di` + `graphile_worker`) |
| **Auth** | Gemeinsamer Bearer-`API_KEY` (≥32 Zeichen) auf allen `/v1/*`-Routen |
| **UI** | Ops-Console unter `/` · Swagger unter `/docs/` |
| **Stand** | Phasen 1–4 implementiert · externe KI standardmäßig aus |

**Docs:** [Einrichtung ohne Code](docs/EINRICHTUNG.md) · [SETUP](docs/SETUP.md) · [Architecture](docs/ARCHITECTURE.md) · [PRD Phase 1](docs/PRD-PHASE1.md) · [Roadmap](docs/ROADMAP.md) · [Quellen B2B](docs/SOURCES-B2B.md) · [Business Ultra](docs/BUSINESS_ULTRA.md) · [UI Styleguide](docs/UI_STYLEGUIDE.md) · [`.env.example`](.env.example)

---

## Für Nicht-Entwickler

Sie brauchen **Docker Desktop**, keinen Programmierer:

1. Docker Desktop installieren und starten  
2. Im Projektordner `./scripts/setup.sh` ausführen (fragt nach, baut & startet)  
3. Browser öffnen → Adresse aus der Erfolgsbox (meist `http://127.0.0.1:8080/`)  
4. `API_KEY` aus der Datei `.env` einfügen → Console  
5. Erste Firma unter **Anreicherung** starten; CRM später über Make/Zapier/n8n (Anleitung in der Ops-UI und in [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md))

Standard-Stack = nur **Datenbank + API**. Optionale Profile (Crawl4AI, ChangeDetection) sind „später“.

---

## Schnellstart

```bash
./scripts/setup.sh                 # interaktiv: Docker prüfen, .env, optional up --build
docker compose up -d --build       # falls Sie --no-up genutzt haben
curl -sS "http://127.0.0.1:${API_PUBLISH_PORT:-8080}/health"
```

| Oberfläche | URL |
|---|---|
| **Ops-Console** (Anreicherung, Batch, Monitore, Listen, Umsatz, Vergaben, Match, Dashboard) | `http://127.0.0.1:<PORT>/` |
| Swagger / OpenAPI | `/docs/` · `/docs/json` |
| Health (ohne Auth) | `GET /health` → `{"ok":true}` |
| Operator-Status (Bearer, keine Secrets) | `GET /v1/status` |

API-Key einmal in der Console eingeben (nur `sessionStorage`). Dauerhafte Secrets bleiben in der Server-`.env`.

Compose veröffentlicht standardmäßig nur am **Loopback** (`API_PUBLISH_HOST=127.0.0.1`). Im Container: `HOST=0.0.0.0`. Den Key nur in Server-Clients und der lokalen Console hinter derselben Trust-Boundary nutzen — nie in öffentlichen Browser-/Mobile-Apps.

<details>
<summary><strong>Öffentliche URL (TLS)</strong></summary>

1. Reverse Proxy mit TLS (Caddy, nginx, Traefik) oder privater Tunnel (Tailscale / Cloudflare Tunnel) auf `127.0.0.1:<API_PUBLISH_PORT>` — siehe [docs/SETUP.md](docs/SETUP.md).
2. API-Port **nicht** roh ins Internet binden. Nur wenn der Proxy auf einem **anderen** Host liegt: `API_PUBLISH_HOST=0.0.0.0`, Firewall auf den Proxy beschränken, TLS + API-Key behalten.
3. Rate-Limit und Auth bleiben serverseitig.

</details>

<details>
<summary><strong>Bare Node + PostgreSQL</strong></summary>

Node.js 24 und eigene PostgreSQL-DB. `DATABASE_URL` und `API_KEY` (≥32 Zeichen) setzen:

```bash
npm ci && npm start
```

Der DB-Benutzer muss die Schemata `di` und `graphile_worker` anlegen dürfen. Für das ERP eine separate Datenbank mit eigenem Benutzer auf demselben Cluster vorsehen. Compose startet auch bei externer `DATABASE_URL` den eingebauten DB-Dienst (Volume bleibt). Die Engine schreibt **keine** ERP-Stammtabellen.

</details>

---

## CRM / ERP-Anbindung

Der ERP-/CRM-Server sendet eine **bestätigte** HTTPS-Firmenwebsite und eine stabile `external_id`. Mehrere Kontakte derselben Firma → dieselbe ID, Auftrag einmal pro Firma. Keine automatische Identitätsprüfung. Ergebnisse sind **Vorschläge** — nie Stammdaten überschreiben.

```mermaid
sequenceDiagram
  participant ERP as CRM / ERP
  participant API as Data Intelligence
  participant W as Worker
  ERP->>API: POST /v1/enrichments<br/>Bearer + Idempotency-Key
  API-->>ERP: 202 { id }
  loop Poll oder Webhook
    ERP->>API: GET /v1/jobs/{id}
    API-->>ERP: state + result
  end
  ERP->>API: GET /v1/companies/{external_id}
  API-->>ERP: letztes completed Profil
```

### Auth & Header (jeder `/v1/*`-Call)

```http
Authorization: Bearer <API_KEY>
Idempotency-Key: <stabiler-schlüssel>   # Pflicht sinnvoll bei enrich + batch
Content-Type: application/json
```

| Header | Regel |
|---|---|
| `Authorization` | `Bearer` + Wert aus `.env` → `API_KEY` |
| `Idempotency-Key` | Unverändert → kein Doppelauftrag. Geänderte Body-Daten mit gleichem Key → **409** `idempotency_conflict`. Neue Recherche → neuer Key. |

### 1 · Enrichment starten

```bash
export API_KEY="$(grep '^API_KEY=' .env | cut -d= -f2-)"
export BASE=http://127.0.0.1:8080   # oder https://di.ihr-domain.tld hinter dem Proxy

curl -sS "$BASE/v1/enrichments" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Idempotency-Key: erp-42-v1' \
  -H 'Content-Type: application/json' \
  -d '{
    "external_id": "42",
    "company_name": "Beispiel GmbH",
    "website": "https://firma.example",
    "profile": "deep",
    "ai_enabled": false
  }'
```

Antwort **202**: `{"id":"<job-uuid>"}`. Die Domain `.example` liefert absichtlich keine Live-Daten.

| `profile` | Max. Seiten (inkl. Start) | Fokus |
|---|---:|---|
| `basic` | 2 | Startseite + erster passender Link (bevorzugt Impressum) |
| `full` | 4 | + Kontakt, Leistungen |
| `deep` | 7 | + Projekte, Presse, Standorte, Karriere, Preise |

### 2 · Job pollen

```bash
JOB_ID=<job-uuid>
curl -sS "$BASE/v1/jobs/$JOB_ID" -H "Authorization: Bearer $API_KEY"
```

`state`: `queued` → `running` / `retrying` → `completed` | `failed`.

Bei `completed` enthält `result` u. a.:

| Feld | Bedeutung |
|---|---|
| `facts`, `segments`, `signals`, `opportunities`, `sources` | Kernergebnis |
| `failed`, `changed`, `analysis`, `checked_at` | Teilergebnisse / Diff / optionale KI |
| `change_detail` | optional, wenn ChangeDetection aktiv |
| `matches.lei` / `matches.places` | wenn `MATCH_AUTO=1` |
| `tender_hits` | lokale Vergaben-Treffer aus `di.tenders` |

Einträge in `failed` kennzeichnen Teilergebnisse (Job kann trotzdem `completed` sein).

### 3 · Letztes Firmenprofil

```bash
curl -sS "$BASE/v1/companies/42" -H "Authorization: Bearer $API_KEY"
```

Fehlende Fakten bleiben ausgespart. Widersprüche = mehrere Werte mit URL im selben Feld. Kein automatisches Überschreiben bestätigter ERP-Stammdaten.

### 4 · Batch (1–100, nacheinander, nicht atomar)

```bash
curl -sS "$BASE/v1/batch-enrichments" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Idempotency-Key: erp-batch-1' \
  -H 'Content-Type: application/json' \
  -d '[
    {"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"full"},
    {"external_id":"43","company_name":"Andere AG","website":"https://andere.example","profile":"basic"}
  ]'
```

Antwort **202**: `{"ids":["…","…"]}`. Bei Wiederholung dieselbe Reihenfolge und denselben Batch-Schlüssel verwenden.

### 5 · Monitor (täglicher Abruf 05:00 UTC)

```bash
curl -sS "$BASE/v1/monitors" \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"full"}'

curl -sS "$BASE/v1/monitors" -H "Authorization: Bearer $API_KEY"   # Liste
curl -sS -X DELETE "$BASE/v1/monitors/42" -H "Authorization: Bearer $API_KEY"
```

Erneutes `POST` ersetzt die Konfiguration für dieselbe `external_id`.

### 6 · Webhooks (optional)

In `.env`: `WEBHOOK_URL` (HTTPS) und `WEBHOOK_SECRET` (≥32 Zeichen).

| | |
|---|---|
| Payload | `POST` → `{"id","state"}` |
| Header | `X-DI-Timestamp` (ms), `X-DI-Signature` = hex HMAC-SHA256 über `timestamp + "." + rawBody` |
| Client | Zeitfenster + Signatur prüfen, doppelte Job-IDs ignorieren, Ergebnis per `GET /v1/jobs/{id}` laden |
| Zustellung | bis zu fünf Versuche; fehlgeschlagene Recherchen per Polling abfragen |

### Parser-Hinweise (kurz)

Statisches UTF-8-HTML über HTTPS (bis 2 MB/Seite), JSON-LD, mailto, tel, Registerhinweise. Nur Links derselben Origin; bis zu drei Redirects derselben Domain inkl. www. Optionales Feld `feed`: bis zu 15 RSS-/Atom-Titel. Signale = Schlüsselworttreffer (auch alte/verneinte Meldungen möglich). Chancen = regelbasierte Hypothesen (`src/research.ts`). Keine automatische robots.txt-/ToS-Prüfung.

---

## API-Überblick `/v1`

| Methode | Route | Funktion |
|---|---|---|
| `POST` | `/enrichments` | Einzelauftrag → **202** `{id}` |
| `POST` | `/batch-enrichments` | 1–100 Aufträge → **202** `{ids}` |
| `GET` | `/jobs/:id` | Job-Status + `result` |
| `GET` | `/companies/:id` | Letztes `completed` für `external_id` |
| `POST` / `GET` / `DELETE` | `/monitors` · `/monitors/:id` | Tägliche Re-Anreicherung |
| `GET` | `/status` | Operator-Flags (Integrationen, Hostnames — keine Secrets) |
| `GET` | `/usage` | Reservierte AI-Aufrufe / Tokens (DB-Kalendermonat) |
| `GET` | `/signals` · `/segments` · `/opportunities` · `/competitors` | Letzte erfolgreiche Profile (je 100 ab `offset`) |
| `POST` | `/events` | Umsatz in Cent (`event_id`, `external_id`, `day`, `service`, `cents`) |
| `GET` | `/revenue` | 30 vs. 30 Tage; `review_decline` bei >50 % Rückgang |
| `POST` | `/tenders/import` | OCDS-Paket `releases` |
| `GET` | `/tenders?q=` | Bis 100 lokale Vergaben |
| `POST` | `/tenders/de` | Deutscher Tagesimport `{day}` |
| `POST` | `/tenders/ted` | TED-Suche `{query}` (kein lokaler Import) |
| `POST` | `/match/lei` | GLEIF-LEI-Vorschläge (Cache 7 Tage) |
| `POST` | `/match/places` | Orte: `OVERTURE_URL` oder Nominatim |
| `POST` | `/discoveries` | `{query}` — erfordert eigene SearXNG + `SEARCH_URL` |

Phase-4-Ergänzungen am Enrichment-Ergebnis: bei `MATCH_AUTO=1` → `matches.*`; immer lokal → `tender_hits`; optional Register/Bundesanzeiger über Env. Details: [SOURCES-B2B.md](docs/SOURCES-B2B.md).

---

## Umgebung & Setup

| Schritt | Befehl / Datei |
|---|---|
| Secrets anlegen | `./scripts/setup.sh` → schreibt `.env` mit `API_KEY` + `DB_PASSWORD` |
| Vorlage | [`.env.example`](.env.example) — alle Variablen kommentiert |
| Stack | `docker compose up -d --build` (`compose.yaml`) |
| Port | `API_PUBLISH_PORT` (Default `8080`; `setup.sh` kann auf `18080` ausweichen) |

### Wichtige Variablen

| Variable | Pflicht | Zweck |
|---|---|---|
| `API_KEY` | ja | Bearer für `/v1/*` (≥32 Zeichen) |
| `DB_PASSWORD` | ja (Compose) | Passwort des Bundle-Postgres |
| `HOST` / `API_PUBLISH_HOST` / `API_PUBLISH_PORT` | nein | Listen vs. Publish (Defaults siehe `.env.example`) |
| `DATABASE_URL` | bare Node | eigene Postgres-URL |
| `AI_URL` / `AI_KEY` / `AI_MODEL` / `AI_MONTHLY_CALLS` | nein | OpenAI-kompatible Chat-Completions |
| `WEBHOOK_URL` / `WEBHOOK_SECRET` | nein | Completion-Webhooks (beide zusammen) |
| `SEARCH_URL` | nein | SearXNG-Base für Discoveries |
| `MATCH_AUTO` | nein | `1` = LEI + Places am Enrichment-Ergebnis |
| `CRAWL4AI_*` / `CHANGEDETECTION_*` | nein | optionale Compose-Profiles |
| `REGISTER_API_URL` / `BUNDESANZEIGER_*` | nein | Phase-4-Stubs / lizenzierte Feeds |

---

## KI (optional)

`AI_URL` = vollständige URL eines **OpenAI-kompatiblen** Chat-Completions-Endpunkts. Dazu `AI_MODEL`, `AI_KEY`, `AI_MONTHLY_CALLS` (Aufruf-Limit, keine Geldbeträge). Nur bei `ai_enabled: true` wird ein gekürzter Startseiten-Auszug übertragen. Bei gleicher Anfrage und unverändertem Inhalt wird eine vorhandene Analyse wiederverwendet. Belege müssen im Text vorkommen — sachliche Prüfung bleibt beim Menschen.

```bash
# optionaler Modelltest (4 Anfragen/Modell, außerhalb Worker-Limit)
BENCH_MODELS=modellA,modellB node src/benchmark.ts
```

---

## Optionale Dienste (Compose Profiles)

Standard-Compose bleibt schlank:

```bash
# JS-Rendering
docker compose --profile crawl4ai up -d
# .env: CRAWL4AI_URL=http://crawl4ai:11235  (oder http://127.0.0.1:11235)

# ChangeDetection.io
docker compose --profile changedetection up -d
# .env: CHANGEDETECTION_URL=http://changedetection:5000  (+ CHANGEDETECTION_API_KEY)
```

GLEIF braucht keine Extra-Container. Overture Places: eigene Search-API unter `OVERTURE_URL`, sonst Nominatim-Fallback.

```bash
# Phase 4: LEI + Places ans Enrichment hängen
MATCH_AUTO=1
```

---

## Business Ultra

Erster Client-Pilot: [docs/BUSINESS_ULTRA.md](docs/BUSINESS_ULTRA.md) · Beispiel `examples/business-ultra-client.ts`.

Server-seitig `DI_BASE_URL` + `DI_API_KEY` setzen (nie im Browser-Bundle). Vertrag = dieselben Enrich → Poll → Company-Schritte wie oben.

---

## Entwicklung

```bash
npm ci
npm run check    # Typecheck (identisch zu npm run lint)
npm test
TEST_DATABASE_URL=postgres://user:password@localhost:5432/di_test npm test
```

Nur isolierte leere Testdatenbank. Ohne `TEST_DATABASE_URL` wird der Integrationstest übersprungen. Lokaler Nachweis: Node 24, PostgreSQL 17+, statische Testseiten — keine kostenpflichtigen Dienste.

Vor Pilotbetrieb: Compose, externe Quellen, Berechtigungen, Egress-Firewall, Webhooks, Löschfristen, Backups, Schlüsselrotation. Ops-Console unter `/` ist die Betriebsoberfläche ([UI Styleguide](docs/UI_STYLEGUIDE.md)).

---

Apache-2.0 für den Projektcode. Abhängigkeiten und fremde Daten unterliegen ihren eigenen Lizenzen.
