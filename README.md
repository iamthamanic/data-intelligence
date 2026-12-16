# Data Intelligence

Selbst hostbare REST-API für deutsche B2B-Firmenprofile, Marketingsegmente und Vertriebsindikatoren. Version 0.1 ist ein Pilot für einen einzelnen vertrauenswürdigen Betreiber. PostgreSQL speichert alle Ergebnisse. Externe KI ist standardmäßig aus.

## Start mit Docker Compose

Im Projektverzeichnis einmalig die lokalen Zugangsdaten erzeugen. Die Datei .env bleibt außerhalb von Git.

```bash
umask 077
if [ ! -e .env ]; then
  printf 'API_KEY=%s\nDB_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
fi
docker compose up -d --build
docker compose logs -f api
```

Die Bedienoberfläche liegt auf http://127.0.0.1:8080/ und Swagger auf http://127.0.0.1:8080/docs/. OpenAPI JSON liegt unter /docs/json. Der API-Key aus .env gehört ausschließlich in vertrauenswürdige Clients. Für entfernten Zugriff einen privaten Tunnel oder einen abgesicherten TLS-Proxy verwenden. Nur die API ist am Loopback des Hosts veröffentlicht.

Alternativ Node.js 24 mit eigener PostgreSQL-Datenbank verwenden. DATABASE_URL und API_KEY (mindestens 32 Zeichen) als Umgebungsvariablen setzen, dann npm ci und npm start. Für das ERP eine separate Datenbank mit eigenem Benutzer auf demselben Cluster vorsehen. Der Benutzer muss die Schemata di und graphile_worker anlegen dürfen. Compose startet auch bei einer externen URL den eingebauten DB-Dienst. Die Engine schreibt keine ERP-Stammtabellen.

## ERP-Anbindung

Der Server des ERP sendet eine bestätigte Firmenwebsite und eine stabile Unternehmens-ID. Für mehrere Kontakte derselben Firma dieselbe ID verwenden und den Auftrag einmal pro Firma auslösen. Keine automatische Identitätsprüfung. Im folgenden Beispiel die eigene freigegebene Ziel-URL und den Firmennamen einsetzen. Die reservierte Domain .example liefert absichtlich keine Live-Daten.

```bash
export API_KEY="$(grep '^API_KEY=' .env | cut -d= -f2-)"
curl -sS http://127.0.0.1:8080/v1/enrichments \
 -H "Authorization: Bearer $API_KEY" \
 -H 'Idempotency-Key: erp-42-v1' -H 'Content-Type: application/json' \
 -d '{"external_id":"42","company_name":"Beispiel GmbH","website":"https://firma.example","profile":"deep","ai_enabled":false}'
```

202 liefert {"id":"…"} zurück. Mit derselben Autorisierung GET /v1/jobs/{id} bis completed oder failed abrufen. Bei completed enthält result die Felder facts, segments, signals, opportunities, sources, failed, changed, analysis und checked_at. Einträge in failed kennzeichnen Teilergebnisse. GET /v1/companies/42 liefert den letzten erfolgreichen Auftrag. Fehlende Fakten bleiben ausgespart. Widersprüche stehen als mehrere Werte mit URL im selben Feld. Kein automatisches Überschreiben bestätigter Stammdaten.

Ein unveränderter Idempotency-Key verhindert doppelte Einzelaufträge. Bei geänderten Daten mit demselben Schlüssel folgt 409. Für eine neue Recherche neuen Schlüssel verwenden. POST /v1/batch-enrichments akzeptiert ein Array von 1–100 Firmen, verarbeitet es nacheinander und ist nicht atomar. Bei Wiederholung dieselbe Reihenfolge und denselben Batch-Schlüssel verwenden.

| Profil | Maximale Seitenzahl inkl. Startseite | Erhebung |
|---|---:|---|
| basic | 2 | Startseite und erster passender Link, bevorzugt Impressum |
| full | 4 | zusätzlich Kontakt und Leistungen |
| deep | 7 | auch Projekte, Presse, Standorte, Karriere und Preise |

Der integrierte Parser liest statisches UTF-8-HTML über HTTPS bis 2 MB pro Seite, JSON-LD, mailto, tel und Registerhinweise. Er folgt nur ausgewählten Links derselben Origin und bis zu drei Weiterleitungen derselben Domain einschließlich www. Nur zugelassene Quellen verwenden. Keine automatische Prüfung von Nutzungsbedingungen oder robots.txt. Ein optionales Feld feed verarbeitet bis zu 15 RSS- oder Atom-Titel. Signale sind Schlüsselworttreffer. Auch alte Meldungen oder verneinte Aussagen können Treffer sein. Vertriebschancen sind regelbasierte Hypothesen. Die deutschen Regeln liegen in src/research.ts.

## Weitere Endpunkte

| Route unter /v1 | Funktion |
|---|---|
| POST /monitors | Gleicher Body wie Einzelauftrag. Täglicher Abruf um 05:00 UTC ab dem nächsten Lauf. Erneutes Senden ersetzt die Konfiguration dieser ID. |
| DELETE /monitors/{id} | Stoppt zukünftige Läufe für die externe ID. |
| GET /signals, /segments, /opportunities, /competitors | Letzte erfolgreiche Profile, je 100 ab offset. Für Wettbewerber competitor=true setzen. changed vergleicht den Seiteninhalt mit der letzten identischen Anfrage. Es gibt keine quellenübergreifende Ereignishistorie. |
| POST /events | Umsatz in Cent, z. B. {"event_id":"o-1","external_id":"42","day":"2026-12-01","service":"HVZ","cents":12500}. Wiederholte ID wird ignoriert. |
| GET /revenue | Letzte 30 Tage gegen vorherige 30 Tage. review_decline bei über 50 Prozent Rückgang. Maximal 500 Firmen. |
| POST /tenders/import | OCDS-Paket mit releases. Dubletten anhand ocid und id. Ungültige Einzelmeldungen werden übersprungen. |
| GET /tenders?q=Tiefbau | Bis zu 100 lokale Vergaben. |
| POST /tenders/de | Experimenteller deutscher Tagesimport mit {"day":"2026-12-01"}. DE_ACCEPT für den OCDS-Medientyp anpassbar. Live-Format noch zu prüfen. |
| POST /tenders/ted | Experimentelle direkte TED-Suche mit {"query":"CY=DE"}. Kein lokaler Import. |
| POST /discoveries | {"query":"Tiefbau Berlin"}. Erfordert eigene SearXNG-Instanz mit aktiviertem JSON und SEARCH_URL. Gibt unbestätigte Kandidaten zurück. |
| GET /usage | Reservierte Aufrufe und gemeldete Tokens für den laufenden DB-Kalendermonat. |

Optional WEBHOOK_URL (HTTPS) und WEBHOOK_SECRET (mindestens 32 Zeichen) konfigurieren. Bei Abschluss folgt POST mit id und state. X-DI-Signature ist HMAC-SHA256 als Hex über X-DI-Timestamp (Millisekunden), einen Punkt und den unveränderten Request-Body. Zeitfenster und Signatur prüfen, doppelte Job-IDs ignorieren und Ergebnis per GET laden. Bis zu fünf Zustellversuche. Fehlgeschlagene Recherchen per Polling abfragen.

## KI und Kosten

AI_URL ist die vollständige URL eines kompatiblen Chat-Completions-Endpunkts. AI_MODEL, AI_KEY und AI_MONTHLY_CALLS setzen. Die letzte Variable begrenzt Aufrufe, keine Geldbeträge. Nur bei ai_enabled=true wird ein gekürzter Auszug der Startseite übertragen. Einfache Maskierung für E-Mail und Nummern ersetzt keine Datenschutzprüfung. Bei gleicher Anfrage und unverändertem Inhalt wird eine vorhandene Analyse wiederverwendet. Der Beleg muss im übertragenen Text vorkommen. Seine sachliche Aussagekraft muss ein Mensch prüfen.

Der optionale Modelltest kostet vier Anfragen je Modell außerhalb des Worker-Limits. Mit gesetzten AI_URL und AI_KEY über BENCH_MODELS=modellA,modellB node src/benchmark.ts ausführen. Vier synthetische Branchenfälle prüfen Format, Textbeleg, Branchentreffer und Laufzeit. Kein Beleg für produktive Modellqualität.

## Entwicklung und Freigabe

```bash
npm ci
npm run check
npm test
TEST_DATABASE_URL=postgres://user:password@localhost:5432/di_test npm test
```

Nur eine isolierte leere Testdatenbank verwenden. Der Integrationstest legt Tabellen an, startet einen Worker und lässt Testdaten zurück. Ohne TEST_DATABASE_URL wird er übersprungen. Lokaler Nachweis mit Node 24, PostgreSQL 19 und statischen Testseiten. Der Test verwendet keine kostenpflichtigen Dienste.

Vor dem Pilotbetrieb Compose mit PostgreSQL 17, externe Quellen, Berechtigungen, Egress-Firewall und Webhooks prüfen. Die lokale API hat einen gemeinsamen Schlüssel und keine Mandantentrennung. Aufträge und Ergebnisse bleiben gespeichert. Löschfristen, Backups, Überwachung und Schlüsselrotation vor der Verarbeitung echter Kundendaten einrichten. Kein Lasttest für große Bestände. Das UI ist eine einfache Betriebsansicht.

Weitere Ausbaustufen sind JS-Rendering mit Crawl4AI, ChangeDetection.io für detaillierte Änderungen, GLEIF und Overture für Firmenabgleich sowie eine Auswertung realer deutscher Signale. Diese Dienste sind nicht mitgeliefert. Die aktuelle Version nutzt eigene HTTP-Abrufe, Inhaltsvergleich und Graphile Worker. Ein Verzeichnis aller bestehenden Repositories oder ein Datenanbieter-Abo ist zum Start nicht erforderlich.

Apache-2.0 für den Projektcode. Abhängigkeiten und fremde Daten unterliegen ihren eigenen Lizenzen.
