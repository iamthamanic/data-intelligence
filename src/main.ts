import Fastify from "fastify";
import swagger from "@fastify/swagger";
import ui from "@fastify/swagger-ui";
import limit from "@fastify/rate-limit";
import pg from "pg";
import { run } from "graphile-worker";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import {
  createHmac,
  createHash,
  timingSafeEqual,
  randomBytes,
} from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  classify,
  company,
  readPage,
  research,
  type Company,
} from "./research.ts";
import { assertLlmEndpoint } from "./url-policy.ts";
import { search, ted, ocds, german, SourceError } from "./sources.ts";
import {
  changeDetectionConfigured,
  detectChange,
} from "./changedetection.ts";
import { suggestLei, suggestPlaces } from "./match.ts";
import { buildStatus } from "./status.ts";
import {
  attachBundesanzeiger,
  attachMatches,
  attachTenderHits,
} from "./enrich-attach.ts";
import type { TenderHit } from "./tender-link.ts";

function isLoopbackRequest(req: {
  ip?: string;
  headers: Record<string, unknown>;
}) {
  const hostHeader = String(req.headers.host || "")
    .split(":")[0]
    .toLowerCase();
  const loopbackHost =
    hostHeader === "localhost" ||
    hostHeader === "127.0.0.1" ||
    hostHeader === "[::1]" ||
    hostHeader === "::1";
  const ip = String(req.ip || "");
  const loopbackIp =
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "::ffff:127.0.0.1" ||
    ip.endsWith("127.0.0.1");
  return loopbackHost || loopbackIp;
}

/** OpenAPI UI is public on loopback by default; set PROTECT_DOCS=1 to always require Bearer. */
function docsArePublic(req: {
  ip?: string;
  headers: Record<string, unknown>;
}) {
  if (process.env.PROTECT_DOCS === "1") return false;
  if (process.env.DOCS_PUBLIC === "0") return false;
  // Default: public only for local pilot (loopback). Non-loopback requires auth.
  return isLoopbackRequest(req);
}

function injectHtmlNonce(html: string, nonce: string) {
  return html
    .replace(/<style(\s[^>]*)?>/gi, `<style nonce="${nonce}"$1>`)
    .replace(/<script(\s[^>]*)?>/gi, `<script nonce="${nonce}"$1>`);
}

function hash(s: string) {
  return createHash("sha256").update(s).digest();
}
const jobSQL = `with inserted as (
 insert into di.jobs(request,idem) values($1,$2) on conflict(idem) do nothing returning id)
 select id,graphile_worker.add_job('enrich',json_build_object('id',id),max_attempts:=3) from inserted`;
export async function build(read = readPage) {
  const { API_KEY, DATABASE_URL } = process.env;
  if (!API_KEY || API_KEY.length < 32 || !DATABASE_URL)
    throw Error("Missing API_KEY (32+) or DATABASE_URL");
  const { WEBHOOK_URL, WEBHOOK_SECRET } = process.env;
  if (
    WEBHOOK_URL &&
    (!WEBHOOK_URL.startsWith("https://") ||
      !WEBHOOK_SECRET ||
      WEBHOOK_SECRET.length < 32)
  )
    throw Error("Webhook configuration");
  const cap = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(process.env.AI_MONTHLY_CALLS || 0);
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  pool.on("error", () => console.error("Database connection lost"));
  const db = async (sql: string, args: unknown[] = []) =>
    (await pool.query(sql, args)).rows;
  await pool.query(
    await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
  );
  async function enqueue(input: Company, key?: string) {
    const [row] = await db(jobSQL, [input, key]);
    if (row) return row.id;
    const [saved] = await db(
      "select id from di.jobs where idem=$1 and request=$2::jsonb",
      [key, input],
    );
    if (!saved) throw Object.assign(Error(), { statusCode: 409 });
    return saved.id;
  }
  const runner = await run({
    pgPool: pool,
    concurrency: 3,
    noHandleSignals: true,
    crontab: "0 5 * * * monitor",
    taskList: {
      notify: async (payload) => {
        if (!WEBHOOK_URL || !WEBHOOK_SECRET) throw Error("missing webhook");
        const body = JSON.stringify(payload);
        const timestamp = String(Date.now());
        const sig = createHmac("sha256", WEBHOOK_SECRET)
          .update(timestamp + "." + body)
          .digest("hex");
        const r = await fetch(WEBHOOK_URL, {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            "x-di-timestamp": timestamp,
            "x-di-signature": sig,
          },
          body,
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw Error("delivery failed");
      },
      monitor: async () => {
        for (const r of await db("select * from di.monitors"))
          await enqueue(
            r.request,
            "daily:" + r.id + ":" + new Date().toISOString().slice(0, 10),
          );
      },
      enrich: async (payload, h) => {
        const { id } = z.object({ id: z.uuid() }).parse(payload);
        const [job] = await db(
          "update di.jobs set state='running' where id=$1 and state!='completed' returning request",
          [id],
        );
        if (!job) return;
        try {
          const input = company.parse(job.request);
          const { pages, ...result } = await research(input, read);
          const digest = hash(JSON.stringify(pages)).toString("hex");
          const [prev] = await db(
            "select digest,result from di.jobs where request=$1::jsonb and state='completed' order by created desc limit 1",
            [input],
          );
          let changed: boolean | null = prev ? prev.digest !== digest : null;
          let change_detail = null;
          if (changeDetectionConfigured()) {
            change_detail = await detectChange(input.website, digest);
            if (change_detail.changed != null) changed = change_detail.changed;
            if (change_detail.error)
              result.failed.push("changedetection:" + change_detail.error);
          }
          let analysis =
            changed === false && prev ? prev.result.analysis : null;
          if (input.ai_enabled && !analysis) {
            const client = await pool.connect();
            let reserved = false;
            try {
              await client.query("begin");
              await client.query("select pg_advisory_xact_lock(735126)");
              // Reuse this job's prior reservation on enrich retry (crash after
              // reserve, or after AI write before job completed). Do not treat
              // an existing di.costs row as a global monthly limit miss.
              const prior = await client.query(
                "select tokens from di.costs where id=$1 for update",
                [id],
              );
              if (prior.rowCount === 1) {
                reserved = true;
              } else {
                reserved =
                  (
                    await client.query(
                      "insert into di.costs(id) select $1 where (select count(*) from di.costs where created>=date_trunc('month',now()))<$2 on conflict do nothing returning id",
                      [id, cap],
                    )
                  ).rowCount === 1;
              }
              await client.query("commit");
            } catch (e) {
              await client.query("rollback");
              throw e;
            } finally {
              client.release();
            }
            if (reserved) {
              try {
                const text = pages[0].text
                  .slice(0, 6000)
                  .replace(/[\w.+-]+@[\w.-]+/g, "[mail]")
                  .replace(/\+?\d[\d ()/-]{7,}/g, "[nr]");
                analysis = await classify(text);
                await db("update di.costs set tokens=$2 where id=$1", [
                  id,
                  analysis.tokens,
                ]);
              } catch {
                result.failed.push("ai_unavailable");
              }
            } else result.failed.push("ai_limit");
          }
          // Phase 4 supplements — non-blocking; suggestions only, never overwrite master data.
          const matchCacheGet = async (kind: string, key: string) => {
            await db(
              "delete from di.match_cache where created < now() - interval '7 days'",
            );
            const [row] = await db(
              "select payload from di.match_cache where kind=$1 and query_key=$2",
              [kind, key],
            );
            return row?.payload ?? null;
          };
          const matchCacheSet = async (
            kind: string,
            key: string,
            payload: unknown,
          ) => {
            await db(
              "insert into di.match_cache(kind,query_key,payload) values($1,$2,$3) on conflict(kind,query_key) do update set payload=excluded.payload, created=now()",
              [kind, key, payload],
            );
          };
          const matches = await attachMatches(input, result, {
            get: matchCacheGet,
            set: matchCacheSet,
          });
          let tender_hits: TenderHit[] = [];
          try {
            tender_hits = await attachTenderHits(input, (sql, args) =>
              db(sql, args),
            );
          } catch (e) {
            result.failed.push(
              "tender_link:" + (e instanceof Error ? e.message : "error"),
            );
          }
          const bundesanzeiger = await attachBundesanzeiger(input, result);
          await db(
            `with done as (update di.jobs set state='completed',result=$2,digest=$3 where id=$1 returning id) select graphile_worker.add_job('notify',json_build_object('id',id,'state','completed'),max_attempts:=5) from done where $4::boolean`,
            [
              id,
              {
                ...result,
                matches: Object.keys(matches).length ? matches : undefined,
                tender_hits: tender_hits.length ? tender_hits : undefined,
                bundesanzeiger,
                changed,
                change_detail,
                analysis,
                checked_at: new Date(),
              },
              digest,
              Boolean(WEBHOOK_URL),
            ],
          );
        } catch {
          const retry = h.job.attempts < h.job.max_attempts;
          await db("update di.jobs set state=$2 where id=$1", [
            id,
            retry ? "retrying" : "failed",
          ]);
          if (retry) throw Error("research failed");
        }
      },
    },
  });
  const app = Fastify({ bodyLimit: 2000000, trustProxy: false });
  app.addHook("onClose", async () => {
    await runner.stop();
    await pool.end();
  });
  // Security headers on every response. CSP uses a per-response nonce for admin.html
  // inline script/style; Google Fonts are allowlisted. Debt: swagger-ui may need
  // looser CSP on /docs — we set a separate policy there.
  app.addHook("onRequest", async (req, reply) => {
    const nonce = randomBytes(16).toString("base64url");
    (req as { cspNonce?: string }).cspNonce = nonce;
    reply.header("X-Frame-Options", "DENY");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()",
    );
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    const path = req.url.split("?")[0];
    if (path.startsWith("/docs")) {
      // Swagger UI bundles inline styles/scripts — documented CSP debt for /docs only.
      reply.header(
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:",
      );
    } else {
      reply.header(
        "Content-Security-Policy",
        `default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com; script-src 'self' 'nonce-${nonce}'; connect-src 'self'; font-src 'self' https://fonts.gstatic.com data:`,
      );
    }
  });
  await app.register(limit, { max: 120, timeWindow: "1 minute" });
  await app.register(swagger, {
    openapi: {
      info: { title: "Data Intelligence", version: "0.1.0" },
      components: {
        securitySchemes: { token: { type: "http", scheme: "bearer" } },
      },
      security: [{ token: [] }],
    },
  });
  await app.register(ui, { routePrefix: "/docs" });
  app.get("/", async (req, reply) => {
    const nonce = (req as { cspNonce?: string }).cspNonce || "";
    const raw = await readFile(new URL("admin.html", import.meta.url), "utf8");
    return reply.type("text/html").send(injectHtmlNonce(raw, nonce));
  });
  /**
   * BU2 native mode — push LLM BYOK at runtime without container restart.
   * Fail-closed: disabled unless LLM_CONFIG_ENABLED=1; AI_URL must be HTTPS
   * with a public resolvable host (private/link-local rejected).
   */
  app.put("/v1/internal/llm-config", async (req, reply) => {
    if (process.env.LLM_CONFIG_ENABLED !== "1")
      return reply.code(404).send({ error: "not_found" });
    const body = z
      .object({
        ai_url: z.string().url().max(512),
        ai_key: z.string().min(8).max(4096),
        ai_model: z.string().min(1).max(120),
        ai_monthly_calls: z.coerce.number().int().nonnegative().max(500),
      })
      .parse(req.body);
    let aiUrl: URL;
    try {
      aiUrl = new URL(body.ai_url);
    } catch {
      return reply.code(422).send({ error: "invalid_request", message: "invalid URL" });
    }
    try {
      await assertLlmEndpoint(aiUrl);
    } catch (e) {
      return reply.code(422).send({
        error: "invalid_request",
        message: e instanceof Error ? e.message : "address rejected",
      });
    }
    process.env.AI_URL = body.ai_url;
    process.env.AI_KEY = body.ai_key;
    process.env.AI_MODEL = body.ai_model;
    process.env.AI_MONTHLY_CALLS = String(body.ai_monthly_calls);
    return reply.send({ ok: true, model: body.ai_model });
  });
  app.addHook("onRequest", async (req, reply) => {
    const path = req.url.split("?")[0];
    if (path === "/" || path === "/health") return;
    if (path === "/docs" || path.startsWith("/docs/")) {
      if (docsArePublic(req)) return;
      // fall through to Bearer check
    } else if (!path.startsWith("/v1/")) {
      return;
    }
    if (
      !timingSafeEqual(
        hash(req.headers.authorization || ""),
        hash("Bearer " + API_KEY),
      )
    )
      return reply.code(401).send({ error: "unauthorized" });
  });
  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof SourceError) {
      return reply.code(err.statusCode).send({
        error: err.code,
        message: err.message,
      });
    }
    const statusCode =
      err && typeof err === "object" && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : undefined;
    const code = err instanceof z.ZodError ? 422 : statusCode || 500;
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" &&
            err &&
            "message" in err &&
            typeof (err as { message: unknown }).message === "string"
          ? (err as { message: string }).message
          : undefined;
    reply.code(code).send({
      error:
        code === 409
          ? "idempotency_conflict"
          : code === 429
            ? "rate_limit"
            : code >= 500
              ? "processing_failed"
              : "invalid_request",
      message,
      details: err instanceof z.ZodError ? err.issues : undefined,
    });
  });
  app.get("/health", async () => {
    await db("select 1");
    return { ok: true };
  });
  /** Operator capabilities — booleans / hostnames only, no secrets. */
  app.get("/v1/status", async () => buildStatus());
  app.get("/v1/monitors", async () =>
    db("select id, request from di.monitors order by id"),
  );
  function post<T extends z.ZodType>(
    path: string,
    schema: T,
    action: (data: z.output<T>, key?: string) => Promise<unknown>,
    status = 200,
  ) {
    app.post(
      "/v1/" + path,
      {
        schema: {
          body: z.toJSONSchema(schema, {
            io: "input",
            target: "openapi-3.0",
            unrepresentable: "any",
          }),
        },
        validatorCompiler: () => () => true,
      },
      async (req, reply) => {
        const key = z
          .string()
          .min(1)
          .max(160)
          .optional()
          .parse(req.headers["idempotency-key"]);
        const data = await action(
          schema.parse(req.body),
          key ? "erp:" + key : undefined,
        );
        return reply.code(status).send(data);
      },
    );
  }
  post(
    "enrichments",
    company,
    async (c, k) => ({ id: await enqueue(c, k) }),
    202,
  );
  post(
    "batch-enrichments",
    z.array(company).min(1).max(100),
    async (items, k) => {
      const ids = [];
      for (const [i, item] of items.entries())
        ids.push(await enqueue(item, k ? k + ":item:" + i : undefined));
      return { ids };
    },
    202,
  );
  post("monitors", company, async (c) => {
    await db(
      "insert into di.monitors values($1,$2) on conflict(id) do update set request=excluded.request",
      [c.external_id, c],
    );
    return { daily_utc: "05:00" };
  });
  app.delete<{ Params: { id: string } }>("/v1/monitors/:id", async (req) =>
    db("delete from di.monitors where id=$1 returning id", [req.params.id]),
  );
  app.get<{ Params: { id: string } }>(
    "/v1/jobs/:id",
    async (req, rep) =>
      (
        await db("select * from di.jobs where id=$1", [
          z.uuid().parse(req.params.id),
        ])
      )[0] ?? rep.code(404).send({ error: "missing" }),
  );
  app.get<{ Params: { id: string } }>(
    "/v1/companies/:id",
    async (req, rep) =>
      (
        await db(
          "select * from di.jobs where request->>'external_id'=$1 and state='completed' order by created desc limit 1",
          [req.params.id],
        )
      )[0] ?? rep.code(404).send({ error: "missing" }),
  );
  const latest = `with latest as (select distinct on(request->>'external_id') request->>'external_id' as company,request,result,created from di.jobs where state='completed' order by request->>'external_id',created desc) `;
  for (const key of ["signals", "segments", "opportunities", "competitors"]) {
    app.get<{ Querystring: { offset?: string } }>("/v1/" + key, async (req) =>
      db(
        latest +
          (key === "competitors"
            ? "select * from latest where request->>'competitor'='true'"
            : `select company,created,result->'${key}' as items from latest where jsonb_array_length(result->'${key}')>0`) +
          " order by created desc, company limit 100 offset $1",
        [
          z.coerce
            .number()
            .int()
            .nonnegative()
            .parse(req.query.offset || 0),
        ],
      ),
    );
  }
  app.get("/v1/usage", async () => ({
    limit: cap,
    ...(
      await db(
        "select count(*) as reserved_calls,coalesce(sum(tokens),0) as reported_tokens from di.costs where created>=date_trunc('month',now())",
      )
    )[0],
  }));
  post(
    "events",
    z.object({
      event_id: z.string().min(1),
      external_id: company.shape.external_id,
      day: z.iso.date(),
      service: z.string().min(1),
      cents: z.int().nonnegative(),
    }),
    async (e) =>
      db(
        "insert into di.events values($1,$2,$3,$4,$5) on conflict do nothing returning id",
        [e.event_id, e.external_id, e.day, e.service, e.cents],
      ),
  );
  app.get("/v1/revenue", async () =>
    db(
      `with totals as (select company,array_agg(distinct service) services,coalesce(sum(cents) filter(where happened>current_date-30),0) recent,coalesce(sum(cents) filter(where happened<=current_date-30),0) prior from di.events where happened>current_date-60 and happened<=current_date group by company) select *,prior>0 and recent*2<prior as review_decline from totals order by prior desc limit 500`,
    ),
  );
  async function persist(rows: ReturnType<typeof ocds>) {
    const result = await db(
      "insert into di.tenders select distinct on (x->>'ocid', x->>'id') concat(x->>'ocid','/',x->>'id'),x from jsonb_array_elements($1::jsonb) x on conflict do nothing returning id",
      [JSON.stringify(rows)],
    );
    return { parsed: rows.length, added: result.length };
  }
  post(
    "tenders/import",
    z
      .object({
        releases: z.array(z.unknown()).max(5000),
      })
      .strict(),
    async (x) => {
      if (JSON.stringify(x).length > 1_500_000)
        throw Object.assign(Error("import payload too large"), {
          statusCode: 413,
        });
      return persist(ocds(x));
    },
  );
  post(
    "tenders/de",
    z.object({ day: z.iso.date() }).strict(),
    async (x) => persist(await german(x.day)),
  );
  const query = z.object({ query: z.string().min(2).max(500) }).strict();
  post("tenders/ted", query, (x) => ted(x.query));
  post("discoveries", query, (x) => search(x.query));
  const matchCacheGet = async (kind: string, key: string) => {
    await db("delete from di.match_cache where created < now() - interval '7 days'");
    const [row] = await db(
      "select payload from di.match_cache where kind=$1 and query_key=$2",
      [kind, key],
    );
    return row?.payload ?? null;
  };
  const matchCacheSet = async (kind: string, key: string, payload: unknown) => {
    await db(
      "insert into di.match_cache(kind,query_key,payload) values($1,$2,$3) on conflict(kind,query_key) do update set payload=excluded.payload, created=now()",
      [kind, key, payload],
    );
  };
  post(
    "match/lei",
    z
      .object({
        name: z.string().trim().min(2).max(200),
        country: z.string().trim().min(2).max(2).default("DE"),
        city: z.string().trim().min(1).max(100).optional(),
        limit: z.number().int().min(1).max(10).optional(),
      })
      .strict(),
    (x) =>
      suggestLei(
        { name: x.name, country: x.country, city: x.city },
        { get: matchCacheGet, set: matchCacheSet, limit: x.limit },
      ),
  );
  post(
    "match/places",
    z
      .object({
        name: z.string().trim().min(2).max(200),
        address: z.string().trim().min(1).max(300).optional(),
        city: z.string().trim().min(1).max(100).optional(),
        country: z.string().trim().min(2).max(2).default("DE"),
        website: z.string().url().max(512).optional(),
        limit: z.number().int().min(1).max(10).optional(),
      })
      .strict(),
    (x) =>
      suggestPlaces(
        {
          name: x.name,
          address: x.address,
          city: x.city,
          country: x.country,
          website: x.website,
        },
        { get: matchCacheGet, set: matchCacheSet, limit: x.limit },
      ),
  );
  app.get<{ Querystring: { q?: string } }>("/v1/tenders", async (req) =>
    db(
      "select * from di.tenders where payload::text ilike $1 order by payload->>'date' desc limit 100",
      ["%" + (req.query.q || "") + "%"],
    ),
  );
  return app;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const app = await build();
  for (const s of ["SIGINT", "SIGTERM"])
    process.once(s, () => void app.close());
  await app.listen({ host: process.env.HOST || "127.0.0.1", port: 8080 });
}
