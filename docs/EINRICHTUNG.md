# Einrichtung ohne Programmierkenntnisse

Diese Anleitung bringt **Data Intelligence** auf Ihrem Laptop oder Server zum Laufen — mit **Docker Desktop** und wenigen Klicks. Sie müssen keinen Code schreiben.

Technische Details: [SETUP.md](SETUP.md) · Architektur: [ARCHITECTURE.md](ARCHITECTURE.md)

---

## Was passiert eigentlich?

1. Docker startet zwei Bausteine: eine **Datenbank** und die **API** (inkl. Bedienoberfläche).
2. Sie öffnen die Oberfläche im Browser und fügen den **API-Schlüssel** ein (steht in der Datei `.env`).
3. Sie lassen eine Firmen-Website anreichern. Ihr CRM (Make / Zapier / n8n) kann später dieselben Schritte per HTTP nachmachen — ohne eigenen Programmierer, oft mit „HTTP-Modul“-Bausteinen.

Optional später (nicht nötig zum Start): JS-Rendering (Crawl4AI) und Änderungsüberwachung (ChangeDetection).

---

## Schritt 1 — Docker Desktop installieren

1. Laden Sie [Docker Desktop](https://www.docker.com/products/docker-desktop/) für Mac oder Windows herunter.
2. Installieren und **starten**, bis das Whale-Symbol „läuft“.
3. Fertig, wenn Sie in einem Terminal `docker version` ohne Fehlermeldung sehen.

---

## Schritt 2 — Projektordner öffnen & Skript starten

Im Terminal (Mac: „Terminal“, Windows: PowerShell) in den Projektordner wechseln, dann:

```bash
./scripts/setup.sh
```

Das Skript:

- prüft, ob Docker läuft,
- legt bei Bedarf eine geheime Datei `.env` an (API-Schlüssel + Datenbankpasswort),
- fragt, ob der Stack gestartet werden soll,
- zeigt am Ende eine **grüne Erfolgsbox** mit der Browser-Adresse.

Ohne Rückfragen (für IT-Skripte):

```bash
./scripts/setup.sh --yes
```

---

## Schritt 3 — Browser öffnen

1. Adresse aus der Erfolgsbox öffnen, typischerweise: `http://127.0.0.1:8080/`
2. (Falls Port 8080 belegt war: oft `http://127.0.0.1:18080/`)

Sie sehen den **Einrichtungs-Assistenten** (fünf kurze Schritte).

---

## Schritt 4 — API-Schlüssel einfügen

1. Öffnen Sie die Datei `.env` im Projektordner mit einem Texteditor.
2. Kopieren Sie den langen Wert hinter `API_KEY=` (ohne Anführungszeichen, eine Zeile).
3. Im Assistenten einfügen → **Schlüssel prüfen** → Verbindungstest.

Der Schlüssel bleibt nur in dieser Browser-Sitzung. Schließen Sie den Tab, müssen Sie ihn erneut einfügen. Geben Sie den Schlüssel nicht in Chat-Tools oder öffentliche Formulare.

---

## Schritt 5 — Erste Firma anreichern

1. Dem Assistenten folgen **oder** links auf **Anreichern**.
2. Ausfüllen:
   - **Externe ID** — z. B. die Kundennummer aus Ihrem CRM (`42`)
   - **Firmenname**
   - **Website** — echte `https://…`-Adresse der Firma
3. Profil z. B. `full` lassen, KI erstmal aus.
4. Starten und warten, bis der Job `completed` zeigt.

Ergebnis = Vorschläge (Fakten, Segmente, Signale). **Nicht** automatisch Stammdaten im CRM überschreiben.

---

## CRM anbinden (ohne Code) — Make / Zapier / n8n

Sie brauchen von Ihrer IT (oder aus der Erfolgsbox):

| Was | Beispiel |
|-----|----------|
| Basis-URL | `http://127.0.0.1:8080` lokal, oder `https://di.ihre-domain.de` hinter HTTPS |
| Header | `Authorization: Bearer <API_KEY>` |
| Optional | `Idempotency-Key: <eindeutiger-schlüssel-pro-auftrag>` |

**Ablauf in jedem No-Code-Tool:**

1. **HTTP POST** → `{BASE}/v1/enrichments`  
   Body (JSON), z. B.:
   ```json
   {
     "external_id": "42",
     "company_name": "Beispiel GmbH",
     "website": "https://firma.example",
     "profile": "full",
     "ai_enabled": false
   }
   ```
2. Antwort enthält `"id": "<job-uuid>"` (Status 202).
3. **HTTP GET** in einer Schleife / mit Warte-Schritt → `{BASE}/v1/jobs/<job-uuid>`  
   bis `state` = `completed` oder `failed`.
4. Ergebnis aus `result` in Ihr CRM-Feld-Mapping schreiben (nur nach Prüfung).

**Make:** Modul „HTTP → Make a request“.  
**Zapier:** „Webhooks by Zapier“ / „Code“ nur wenn nötig — meist reicht Webhooks.  
**n8n:** Node „HTTP Request“.

Wenn Sie keinen öffentlichen HTTPS-Zugang haben: Tunnel (z. B. Cloudflare Tunnel, Tailscale) oder Ihre IT stellt eine Domain vor den Dienst. Roh-Port **nicht** ungeschützt ins Internet öffnen.

Webhook (optional, für „Job fertig“-Push): siehe [SETUP.md](SETUP.md) — braucht HTTPS und ein langes Geheimnis.

---

## Was Sie später brauchen können (Mensch / IT)

- **Eigene Domain mit HTTPS** (Caddy, nginx, Hostinger-Proxy, …)
- Firewall: nur Proxy darf den API-Port erreichen
- Backup der Docker-Volume-Datenbank
- Bezahlte Handelsregister-APIs, falls Sie Register-Lookups wollen (`REGISTER_API_URL`)

Die Basis (`db` + `api`) reicht für den Alltag. Crawl4AI / ChangeDetection sind optionale Profile — siehe [SETUP.md](SETUP.md) Abschnitt „Optional profiles“.
