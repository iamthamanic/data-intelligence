/**
 * Unit tests for Phase 2 integrations (Crawl4AI, ChangeDetection, GLEIF/Overture, tenders).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  staticInsufficient,
  crawlRendered,
  crawl4aiMode,
} from "../src/crawl4ai.ts";
import { detectChange } from "../src/changedetection.ts";
import {
  suggestLei,
  suggestPlaces,
  _resetRateLimits,
} from "../src/match.ts";
import { german, ted, ocds, SourceError } from "../src/sources.ts";
import { research, company, parse } from "../src/research.ts";
import { buildStatus, safeHostname } from "../src/status.ts";
import { rankTenderHits, scoreTenderPayload } from "../src/tender-link.ts";
import {
  suggestRegister,
  registerConfigured,
} from "../src/sources/register.ts";
import {
  searchBundesanzeiger,
  bundesanzeigerConfigured,
} from "../src/sources/bundesanzeiger.ts";
import {
  attachMatches,
  matchAutoEnabled,
} from "../src/enrich-attach.ts";

test("safeHostname strips paths and credentials", () => {
  assert.equal(safeHostname("https://user:pass@ai.example/v1/chat"), "ai.example");
  assert.equal(safeHostname("http://crawl4ai:11235"), "crawl4ai");
  assert.equal(safeHostname(""), null);
  assert.equal(safeHostname("not a url :::"), null);
});

test("buildStatus returns flags without secrets", () => {
  const s = buildStatus({
    AI_URL: "https://llm.example/v1/chat/completions",
    AI_KEY: "secret-key-value-never-leak",
    AI_MODEL: "fixture",
    AI_MONTHLY_CALLS: "10",
    CRAWL4AI_URL: "http://crawl4ai:11235",
    CRAWL4AI_MODE: "always",
    CHANGEDETECTION_URL: "http://cd.example:5000",
    SEARCH_URL: "https://searx.example",
    WEBHOOK_URL: "https://hooks.example/path",
    WEBHOOK_SECRET: "x".repeat(32),
    OVERTURE_URL: "",
    NOMINATIM_DISABLE: "",
    MATCH_AUTO: "1",
    REGISTER_API_URL: "",
    BUNDESANZEIGER_ENABLE: "",
  });
  assert.equal(s.ok, true);
  assert.equal(s.ai_monthly_calls_cap, 10);
  assert.equal(s.integrations.ai.configured, true);
  assert.equal(s.integrations.ai.hostname, "llm.example");
  assert.equal(s.integrations.crawl4ai.mode, "always");
  assert.equal(s.integrations.webhooks.configured, true);
  assert.equal(s.integrations.webhooks.hostname, "hooks.example");
  assert.equal(s.integrations.gleif.configured, true);
  assert.equal(s.integrations.searxng.configured, true);
  assert.equal(s.integrations.match_auto.configured, true);
  assert.equal(s.integrations.tender_link.configured, true);
  assert.equal(s.integrations.register.configured, false);
  assert.equal(s.integrations.bundesanzeiger.configured, false);
  const blob = JSON.stringify(s);
  assert.equal(blob.includes("secret-key-value-never-leak"), false);
  assert.equal(blob.includes("/v1/chat"), false);
  assert.equal(blob.includes("x".repeat(32)), false);
});

test("staticInsufficient detects SPA shells", () => {
  const real =
    "<html><body>" +
    "Tiefbau und Leitungsbau in Berlin mit Impressum und Kontaktseite. ".repeat(3) +
    "</body></html>";
  assert.equal(staticInsufficient(real), false);
  assert.equal(staticInsufficient('<div id="root"></div>'), true);
  assert.equal(staticInsufficient("<html></html>"), true);
});

test("crawl4aiMode defaults to fallback", () => {
  delete process.env.CRAWL4AI_MODE;
  assert.equal(crawl4aiMode(), "fallback");
  process.env.CRAWL4AI_MODE = "always";
  assert.equal(crawl4aiMode(), "always");
  delete process.env.CRAWL4AI_MODE;
});

test("crawlRendered parses Crawl4AI response", async (t) => {
  process.env.CRAWL4AI_URL = "http://crawl4ai.test";
  t.after(() => {
    delete process.env.CRAWL4AI_URL;
  });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      results: [{ cleaned_html: "<body>Rendered Tiefbau page</body>", success: true }],
    }),
  );
  assert.match(await crawlRendered("https://firma.example"), /Tiefbau/);
});

test("crawlRendered fails clearly when empty", async (t) => {
  process.env.CRAWL4AI_URL = "http://crawl4ai.test";
  t.after(() => delete process.env.CRAWL4AI_URL);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ success: true, results: [{}] }),
  );
  await assert.rejects(() => crawlRendered("https://firma.example"), /crawl4ai_empty/);
});

test("crawlRendered rejects special-use hosts before egress", async (t) => {
  process.env.CRAWL4AI_URL = "http://crawl4ai.test";
  t.after(() => delete process.env.CRAWL4AI_URL);
  let fetched = false;
  t.mock.method(globalThis, "fetch", async () => {
    fetched = true;
    return Response.json({ success: true, results: [{ html: "<body>x</body>" }] });
  });
  await assert.rejects(() => crawlRendered("https://intranet.local"), /invalid URL/);
  await assert.rejects(() => crawlRendered("http://firma.example"), /invalid URL/);
  assert.equal(fetched, false);
});

test("detectChange skips watch when SSRF validation fails", async (t) => {
  process.env.CHANGEDETECTION_URL = "http://cd.test";
  t.after(() => delete process.env.CHANGEDETECTION_URL);
  let fetched = false;
  t.mock.method(globalThis, "fetch", async () => {
    fetched = true;
    return Response.json({});
  });
  const detail = await detectChange("https://intranet.local", "abc");
  assert.equal(detail.provider, "changedetection");
  assert.equal(detail.changed, null);
  assert.match(String(detail.error), /invalid URL|address rejected/);
  assert.equal(fetched, false);
});

test("detectChange records provider errors without throwing", async (t) => {
  process.env.CHANGEDETECTION_URL = "http://cd.test";
  process.env.DI_SSRF_DNS_STUB = "1.1.1.1";
  t.after(() => {
    delete process.env.CHANGEDETECTION_URL;
    delete process.env.DI_SSRF_DNS_STUB;
  });
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("network");
  });
  const detail = await detectChange("https://firma.example", "abc");
  assert.equal(detail.provider, "changedetection");
  assert.equal(detail.changed, null);
  assert.match(String(detail.error), /network|changedetection/);
});

test("detectChange uses watch history digest", async (t) => {
  process.env.CHANGEDETECTION_URL = "http://cd.test";
  process.env.CHANGEDETECTION_API_KEY = "k".repeat(32);
  process.env.DI_SSRF_DNS_STUB = "1.1.1.1";
  t.after(() => {
    delete process.env.CHANGEDETECTION_URL;
    delete process.env.CHANGEDETECTION_API_KEY;
    delete process.env.DI_SSRF_DNS_STUB;
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/v1/watch") && (!init || init.method === "GET" || !init.method)) {
      return Response.json({
        "watch-1": { uuid: "watch-1", url: "https://firma.example", last_changed: 0 },
      });
    }
    if (url.endsWith("/api/v1/watch/watch-1/history")) {
      return Response.json({ "100": "/api/v1/watch/watch-1/history/100" });
    }
    if (url.includes("/history/100")) {
      return new Response("snapshot-body");
    }
    return new Response("nope", { status: 404 });
  });
  const detail = await detectChange("https://firma.example", "deadbeef");
  assert.equal(detail.watch_id, "watch-1");
  assert.equal(detail.changed, true);
  assert.ok(detail.snapshot_digest);
});

test("suggestLei maps GLEIF JSON:API", async (t) => {
  _resetRateLimits();
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        {
          id: "5493001KJTIIGC8Y1R12",
          attributes: {
            lei: "5493001KJTIIGC8Y1R12",
            entity: {
              legalName: { name: "Example GmbH" },
              status: "ACTIVE",
              jurisdiction: "DE",
              legalAddress: { city: "Berlin", country: "DE" },
            },
          },
        },
      ],
    }),
  );
  const r = await suggestLei({ name: "Example GmbH", country: "DE" });
  assert.equal(r.cached, false);
  assert.equal(r.candidates[0].lei, "5493001KJTIIGC8Y1R12");
  assert.equal(r.candidates[0].source, "gleif");
});

test("suggestPlaces uses Overture URL when set", async (t) => {
  _resetRateLimits();
  process.env.OVERTURE_URL = "http://overture.test";
  t.after(() => delete process.env.OVERTURE_URL);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [{ name: "Example GmbH", city: "Hamburg", country: "DE", id: "ov-1" }],
    }),
  );
  const r = await suggestPlaces({ name: "Example GmbH", city: "Hamburg" });
  assert.equal(r.provider, "overture");
  assert.equal(r.candidates[0].source, "overture");
});

test("suggestPlaces falls back to Nominatim", async (t) => {
  _resetRateLimits();
  delete process.env.OVERTURE_URL;
  process.env.NOMINATIM_DISABLE = "";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json([
      {
        name: "Beispiel AG",
        display_name: "Beispiel AG, Berlin",
        lat: "52.5",
        lon: "13.4",
        address: { city: "Berlin", country_code: "de", postcode: "10115" },
        osm_type: "node",
        osm_id: 1,
        type: "company",
      },
    ]),
  );
  const r = await suggestPlaces({ name: "Beispiel AG", city: "Berlin" });
  assert.equal(r.provider, "nominatim_fallback");
  assert.equal(r.candidates[0].source, "nominatim");
});

test("ocds skips bad releases", () => {
  const rows = ocds({
    releases: [
      { ocid: "o1", id: "1", date: "2026-01-01" },
      { ocid: 1, bad: true },
      { ocid: "o2", id: "2", date: "2026-01-02", tender: { title: "OK" } },
    ],
  });
  assert.equal(rows.length, 2);
});

test("german validates day and maps HTTP errors", async (t) => {
  await assert.rejects(() => german("01-01-2026"), (e: unknown) => {
    assert.ok(e instanceof SourceError);
    assert.equal(e.code, "invalid_day");
    return true;
  });
  t.mock.method(globalThis, "fetch", async () => new Response("nope", { status: 503 }));
  await assert.rejects(() => german("2026-01-01"), (e: unknown) => {
    assert.ok(e instanceof SourceError);
    assert.match(e.code, /de_http_503/);
    return true;
  });
});

test("german parses JSON notice export", async (t) => {
  const payload = {
    releases: [{ ocid: "de-1", id: "1", date: "2026-01-01", tender: { title: "Tiefbau" } }],
  };
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify(payload), { status: 200 }),
  );
  const rows = await german("2026-01-01");
  assert.equal(rows[0].ocid, "de-1");
});

test("ted validates and surfaces bad query", async (t) => {
  await assert.rejects(() => ted("x"), (e: unknown) => e instanceof SourceError);
  t.mock.method(globalThis, "fetch", async () => new Response("bad", { status: 400 }));
  await assert.rejects(() => ted("CY=DE"), (e: unknown) => {
    assert.ok(e instanceof SourceError);
    assert.equal(e.code, "ted_bad_query");
    assert.equal(e.statusCode, 422);
    return true;
  });
});

test("ted returns notices array", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ notices: [{ "publication-number": "1" }] }),
  );
  const notices = await ted("CY=DE");
  assert.equal(notices.length, 1);
});

test("expanded DE signal rules remain hypotheses", async () => {
  const data = await research(
    company.parse({
      external_id: "sig-1",
      company_name: "Signal GmbH",
      website: "https://signal.example",
      profile: "basic",
    }),
    async () =>
      "<body>Wir sind Gerüstbau und Facility-Management. Offene Stellen in Berlin. Ausschreibung gewonnen.</body>",
  );
  assert.ok(data.segments.includes("Gerüstbau") || data.segments.includes("Facility"));
  assert.ok(data.opportunities.every((o) => o.status === "hypothesis"));
  assert.ok(data.signals.some((s) => s.kind === "hiring" || s.kind === "tender"));
});

test("career page extracts JobPosting and hiring meta", () => {
  const html = `<html><body>
    <script type="application/ld+json">${JSON.stringify({
      "@type": "JobPosting",
      title: "Bauleiter (m/w/d)",
    })}</script>
    <h2>Polier Tiefbau</h2>
    <p>Jetzt bewerben — offene Stellen.</p>
  </body></html>`;
  const p = parse(html, new URL("https://firma.example/karriere"));
  assert.ok(p.jobs.some((j) => /Bauleiter/i.test(j.title)));
  assert.ok(p.jobs.length >= 1);
  assert.equal(p.fields.job_openings_hint, String(p.jobs.length));
});

test("press page extracts headlines as candidate signals", async () => {
  const data = await research(
    company.parse({
      external_id: "press-1",
      company_name: "Presse GmbH",
      website: "https://presse.example",
      profile: "deep",
    }),
    async (url) => {
      if (/presse/i.test(url.pathname))
        return `<html><body><h2>Neues Bauprojekt in Hamburg gestartet</h2><p>Pressemitteilung vom Montag.</p><a href="/impressum">Impressum</a></body></html>`;
      return `<html><body>Home <a href="/presse">Presse</a><a href="/impressum">Impressum</a></body></html>`;
    },
  );
  assert.ok(
    data.signals.some(
      (s) => s.kind === "press" && s.status === "candidate" && /Bauprojekt/i.test(s.quote),
    ),
  );
});

test("tender-link scores name and domain hits", () => {
  const payload = {
    ocid: "ocds-test-1",
    id: "r1",
    date: "2026-03-01",
    tender: { title: "Tiefbau Musterbau GmbH Berlin" },
  };
  const hit = scoreTenderPayload(
    payload,
    "Musterbau GmbH",
    "https://www.musterbau.de",
  );
  assert.ok(hit);
  assert.ok(hit!.score >= 20);
  const ranked = rankTenderHits(
    [{ id: "ocds-test-1/r1", payload }],
    "Musterbau GmbH",
    "https://musterbau.de",
  );
  assert.equal(ranked[0].ocid, "ocds-test-1");
  assert.ok(ranked[0].score >= 20);
});

test("register adapter disabled without API URL", async () => {
  delete process.env.REGISTER_API_URL;
  assert.equal(registerConfigured({}), false);
  const r = await suggestRegister({ name: "Beispiel GmbH", city: "Berlin" });
  assert.equal(r.enabled, false);
  assert.equal(r.candidates.length, 0);
  assert.match(r.limits, /Kein freier/i);
});

test("register adapter calls licensed API when configured", async (t) => {
  process.env.REGISTER_API_URL = "http://register.test/api";
  t.after(() => delete process.env.REGISTER_API_URL);
  assert.equal(registerConfigured(), true);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          name: "Beispiel GmbH",
          register_id: "HRB 12345",
          city: "Berlin",
          court: "Amtsgericht Charlottenburg",
        },
      ],
    }),
  );
  const r = await suggestRegister({ name: "Beispiel GmbH", city: "Berlin" });
  assert.equal(r.enabled, true);
  assert.equal(r.candidates[0].register_id, "HRB 12345");
  assert.equal(r.candidates[0].source, "register");
});

test("bundesanzeiger stub disabled by default", async () => {
  delete process.env.BUNDESANZEIGER_ENABLE;
  delete process.env.BUNDESANZEIGER_URL;
  assert.equal(bundesanzeigerConfigured({}), false);
  const r = await searchBundesanzeiger({ name: "Beispiel GmbH" });
  assert.equal(r.enabled, false);
  assert.equal(r.hits.length, 0);
});

test("bundesanzeiger parses RSS when enabled", async (t) => {
  process.env.BUNDESANZEIGER_ENABLE = "1";
  process.env.BUNDESANZEIGER_URL = "http://ba.test/feed.xml";
  t.after(() => {
    delete process.env.BUNDESANZEIGER_ENABLE;
    delete process.env.BUNDESANZEIGER_URL;
  });
  assert.equal(bundesanzeigerConfigured(), true);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        `<?xml version="1.0"?><rss><channel><item><title>Jahresabschluss Beispiel GmbH</title><link>https://ba.example/1</link><pubDate>2026-01-15</pubDate></item></channel></rss>`,
        { headers: { "content-type": "application/rss+xml" } },
      ),
  );
  const r = await searchBundesanzeiger({ name: "Beispiel GmbH" });
  assert.equal(r.enabled, true);
  assert.equal(r.hits[0].source, "bundesanzeiger");
  assert.equal(r.hits[0].status, "candidate");
  assert.match(r.hits[0].title, /Jahresabschluss/);
});

test("attachMatches is no-op without MATCH_AUTO", async () => {
  delete process.env.MATCH_AUTO;
  assert.equal(matchAutoEnabled({}), false);
  const result = { facts: {}, failed: [] as string[] };
  const matches = await attachMatches(
    company.parse({
      external_id: "m1",
      company_name: "Match GmbH",
      website: "https://match.example",
    }),
    result,
  );
  assert.equal(matches.lei, undefined);
  assert.equal(matches.places, undefined);
  assert.equal(result.failed.length, 0);
});

test("attachMatches pulls LEI when MATCH_AUTO", async (t) => {
  process.env.MATCH_AUTO = "1";
  t.after(() => delete process.env.MATCH_AUTO);
  _resetRateLimits();
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("gleif.org")) {
      return Response.json({
        data: [
          {
            id: "5493001KJTIIGC8Y1R12",
            attributes: {
              lei: "5493001KJTIIGC8Y1R12",
              entity: {
                legalName: { name: "Match GmbH" },
                legalAddress: { city: "Berlin", country: "DE" },
              },
            },
          },
        ],
      });
    }
    return Response.json([]);
  });
  const result = {
    facts: { city: [{ value: "Berlin", source: "https://match.example" }] },
    failed: [] as string[],
  };
  const matches = await attachMatches(
    company.parse({
      external_id: "m2",
      company_name: "Match GmbH",
      website: "https://match.example",
    }),
    result,
  );
  assert.ok(matches.lei?.candidates?.length);
  assert.equal((matches.lei!.candidates[0] as { lei: string }).lei, "5493001KJTIIGC8Y1R12");
});
