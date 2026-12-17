import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { build } from "../src/main.ts";
import { publicIP, company, research } from "../src/research.ts";
const external_id = randomUUID();
const body = {
  external_id,
  company_name: "Test GmbH",
  website: "https://test.example",
  profile: "deep",
};
const read = async (u: URL) =>
  u.pathname === "/impressum"
    ? '<a href="mailto:info@test.example">HRB 321</a>'
    : '<body>Tiefbau. Neues Projekt in Berlin. <a href="/impressum">Impressum</a></body>';
test("only public addresses and HTTPS", () => {
  for (const a of ["127.0.0.1", "169.254.169.254", "::1", "::ffff:10.0.0.1"])
    assert.equal(publicIP(a), false);
  assert(publicIP("1.1.1.1"));
  for (const website of [
    "http://test.example",
    "https://user:pw@test.example",
    "https://127.0.0.1",
    "https://intranet.local",
    "https://app.internal",
    "https://foo.localhost",
    "https://svc.test",
  ])
    assert(!company.safeParse({ ...body, website }).success);
});
test("keeps facts separate from sales hypotheses and feed candidates", async () => {
  const data = await research(
    company.parse({ ...body, feed: "https://test.example/rss" }),
    async (u) =>
      u.pathname === "/rss"
        ? "<rss><channel><item><title>Neuer Standort Hamburg</title></item></channel></rss>"
        : read(u),
  );
  assert.equal(data.facts.email[0].source, "https://test.example/impressum");
  assert.equal(data.signals[1].kind, "expansion");
  assert.equal(data.opportunities[0].status, "hypothesis");
  assert.equal(data.facts.turnover, undefined);
});
test("ERP integration", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.API_KEY = randomUUID();
  process.env.AI_MONTHLY_CALLS = "0";
  const app = await build(read);
  t.after(() => app.close());
  const headers = { authorization: "Bearer " + process.env.API_KEY };
  const post = (path: string, payload: object, key = randomUUID() as string) =>
    app.inject({
      method: "POST",
      url: "/v1/" + path,
      payload,
      headers: { ...headers, "idempotency-key": key },
    });
  const get = (url: string) => app.inject({ url: "/v1/" + url, headers });
  assert.equal((await app.inject("/v1/signals")).statusCode, 401);
  assert.equal((await app.inject("/docs/json")).statusCode, 200);
  const home = await app.inject("/");
  assert.equal(home.statusCode, 200);
  assert.match(String(home.headers["x-frame-options"]), /DENY/i);
  assert.match(String(home.headers["content-security-policy"]), /nonce-/);
  assert.match(String(home.headers["referrer-policy"]), /no-referrer/);
  // llm-config fail-closed unless LLM_CONFIG_ENABLED=1
  delete process.env.LLM_CONFIG_ENABLED;
  assert.equal(
    (
      await app.inject({
        method: "PUT",
        url: "/v1/internal/llm-config",
        headers,
        payload: {
          ai_url: "https://llm.example/v1/chat/completions",
          ai_key: "k".repeat(16),
          ai_model: "x",
          ai_monthly_calls: 1,
        },
      })
    ).statusCode,
    404,
  );
  process.env.PROTECT_DOCS = "1";
  assert.equal((await app.inject("/docs/json")).statusCode, 401);
  assert.equal(
    (await app.inject({ url: "/docs/json", headers })).statusCode,
    200,
  );
  delete process.env.PROTECT_DOCS;
  assert.equal((await post("enrichments", {})).statusCode, 422);
  const r = await post("enrichments", body, external_id);
  assert.equal(r.statusCode, 202, r.body);
  const { id } = r.json();
  assert.equal((await post("enrichments", body, external_id)).json().id, id);
  assert.equal(
    (await post("enrichments", { ...body, profile: "basic" }, external_id))
      .statusCode,
    409,
  );
  async function completed(id: string) {
    for (let i = 0; i < 50; i++) {
      const j = (await get("jobs/" + id)).json();
      if (j.state === "completed") return j.result;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error("timeout");
  }
  assert.equal((await completed(id)).facts.register[0].value, "HRB 321");
  assert.equal(
    (await completed((await post("enrichments", body)).json().id)).changed,
    false,
  );
  assert.deepEqual(
    (
      await completed(
        (await post("enrichments", { ...body, ai_enabled: true })).json().id,
      )
    ).failed,
    ["ai_limit"],
  );
  assert.equal((await get("companies/" + external_id)).statusCode, 200);
  assert.equal(
    (
      await post("events", {
        event_id: external_id,
        external_id,
        service: "HVZ",
        day: new Date().toISOString().slice(0, 10),
        cents: 10000,
      })
    ).statusCode,
    200,
  );
  assert.equal((await get("revenue")).statusCode, 200);
  const notice = {
    releases: [
      {
        ocid: external_id,
        id: "1",
        date: "2026-01-01",
        tender: { title: "Test Tiefbau" },
      },
    ],
  };
  assert.equal((await post("tenders/import", notice)).json().added, 1);
  assert.equal((await post("tenders/import", notice)).json().added, 0);
  for (const path of [
    "signals",
    "tenders?q=Tiefbau",
    "usage",
    "status",
    "monitors",
    "opportunities",
    "segments",
    "competitors",
  ])
    assert.equal((await get(path)).statusCode, 200);
  const statusBody = (await get("status")).json();
  assert.equal(statusBody.ok, true);
  assert.equal(typeof statusBody.integrations?.ai?.configured, "boolean");
  assert.equal(JSON.stringify(statusBody).includes(process.env.API_KEY), false);
});

test("model output must contain a real quote", async (t) => {
  const { classify } = await import("../src/research.ts");
  const text = "Wir bauen Straßen in Berlin.";
  process.env.AI_KEY = "mock";
  process.env.AI_URL = "https://model.example";
  process.env.AI_MODEL = "fixture";
  let quote = "Erfundene Quellenangabe";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ industry: "Bau", summary: "Bau", quote }),
          },
        },
      ],
    }),
  );
  await assert.rejects(classify(text));
  quote = text;
  assert.equal((await classify(text)).industry, "Bau");
});
