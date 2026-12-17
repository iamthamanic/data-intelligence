/**
 * Bundesanzeiger public notices adapter (optional, env-gated).
 * Location: src/sources/bundesanzeiger.ts — B2B publication signals only.
 *
 * Reality (2026): bundesanzeiger.de is primarily an interactive portal.
 * There is no free general-purpose machine search API for company filings.
 * When BUNDESANZEIGER_URL points at a permitted RSS/JSON feed (or licensed API),
 * this module fetches with strict timeout and size limits. Otherwise disabled.
 */
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";

export type BundesanzeigerHit = {
  title: string;
  date?: string;
  url?: string;
  summary?: string;
  source: "bundesanzeiger";
  status: "candidate";
};

export type BundesanzeigerResult = {
  hits: BundesanzeigerHit[];
  enabled: boolean;
  provider: string;
  limits: string;
};

const jsonSchema = z.object({
  results: z
    .array(
      z.object({
        title: z.string(),
        date: z.string().optional(),
        url: z.string().optional(),
        summary: z.string().optional(),
      }),
    )
    .default([]),
});

export function bundesanzeigerConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.BUNDESANZEIGER_ENABLE === "1" &&
    Boolean(env.BUNDESANZEIGER_URL?.trim())
  );
}

const LIMITS =
  "Kein freier Bulk-API-Zugriff auf den Bundesanzeiger. " +
  "Optional: BUNDESANZEIGER_ENABLE=1 und BUNDESANZEIGER_URL auf erlaubten RSS/JSON-Feed " +
  "oder lizenzierte API. Timeout 12s, max 1MB Antwort. Nur Firmenbekanntmachungen — keine Personen.";

/**
 * Search public company notices by name when an env-gated feed/API is configured.
 */
export async function searchBundesanzeiger(
  input: { name: string },
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<BundesanzeigerResult> {
  if (!bundesanzeigerConfigured()) {
    return {
      hits: [],
      enabled: false,
      provider: "disabled",
      limits: LIMITS,
    };
  }
  const base = process.env.BUNDESANZEIGER_URL!.trim();
  const limit = Math.min(opts.limit ?? 5, 10);
  const u = new URL(base);
  if (!u.searchParams.has("q")) u.searchParams.set("q", input.name.trim());
  const r = await fetch(u, {
    headers: {
      accept: "application/rss+xml, application/atom+xml, application/json, text/xml, */*",
      "user-agent": "DataIntelligence/0.1 (bundesanzeiger-optional; B2B notices)",
    },
    signal: opts.signal ?? AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!r.ok)
    throw Object.assign(Error("bundesanzeiger_http_" + r.status), {
      statusCode: 502,
    });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.byteLength > 1_000_000)
    throw Object.assign(Error("bundesanzeiger_oversize"), { statusCode: 413 });
  const text = buf.toString("utf8");
  const hits = text.trim().startsWith("{")
    ? parseJson(text, limit)
    : parseFeed(text, limit);
  return {
    hits,
    enabled: true,
    provider: text.trim().startsWith("{") ? "json" : "rss",
    limits: LIMITS,
  };
}

function parseJson(text: string, limit: number): BundesanzeigerHit[] {
  const parsed = jsonSchema.safeParse(JSON.parse(text));
  if (!parsed.success) return [];
  return parsed.data.results.slice(0, limit).map((row) => ({
    title: row.title.slice(0, 300),
    date: row.date,
    url: row.url,
    summary: row.summary?.slice(0, 400),
    source: "bundesanzeiger" as const,
    status: "candidate" as const,
  }));
}

function parseFeed(text: string, limit: number): BundesanzeigerHit[] {
  if (/<!DOCTYPE html/i.test(text)) return [];
  const doc = new XMLParser({
    processEntities: false,
    ignoreAttributes: false,
  }).parse(text);
  const entries = doc.rss?.channel?.item ?? doc.feed?.entry ?? [];
  return [entries]
    .flat()
    .slice(0, limit)
    .map((e: Record<string, unknown>) => {
      const title =
        typeof e.title === "string"
          ? e.title
          : typeof (e.title as { "#text"?: string })?.["#text"] === "string"
            ? (e.title as { "#text": string })["#text"]
            : "";
      const link =
        typeof e.link === "string"
          ? e.link
          : typeof e.link === "object" && e.link && "@_href" in e.link
            ? String((e.link as { "@_href": string })["@_href"])
            : typeof e.id === "string"
              ? e.id
              : undefined;
      const date =
        (typeof e.pubDate === "string" && e.pubDate) ||
        (typeof e.published === "string" && e.published) ||
        (typeof e.updated === "string" && e.updated) ||
        undefined;
      const summary =
        typeof e.description === "string"
          ? e.description
          : typeof e.summary === "string"
            ? e.summary
            : undefined;
      return {
        title: String(title).slice(0, 300),
        date,
        url: link,
        summary: summary?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400),
        source: "bundesanzeiger" as const,
        status: "candidate" as const,
      };
    })
    .filter((h) => h.title.length > 0);
}
