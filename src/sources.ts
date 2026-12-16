/**
 * Tender and discovery source adapters (DE OCDS export, TED search, SearXNG).
 * Import path skips bad records and enforces size limits.
 */
import { z } from "zod";
import { unzipSync } from "fflate";

export const record = z.object({
  id: z.string(),
  ocid: z.string(),
  date: z.string(),
  tender: z
    .object({
      title: z.string().optional(),
      description: z.string().optional(),
      status: z.string().optional(),
      tenderPeriod: z.object({ endDate: z.string().optional() }).optional(),
    })
    .optional(),
  buyer: z.object({ name: z.string().optional() }).optional(),
  awards: z
    .array(
      z.object({
        suppliers: z
          .array(z.object({ name: z.string().optional() }))
          .optional(),
      }),
    )
    .optional(),
});

export function ocds(data: unknown) {
  const doc = z.object({ releases: z.array(z.unknown()) }).parse(data);
  return doc.releases
    .map((x) => record.safeParse(x))
    .flatMap((x) => (x.success ? [x.data] : []));
}

/** Safe JSON parse of a blob; skip invalid JSON entirely. */
function parseOcdsBlob(bytes: Uint8Array) {
  try {
    const text = new TextDecoder().decode(bytes);
    if (text.length > 32_000_000) return [];
    return ocds(JSON.parse(text));
  } catch {
    return [];
  }
}

export class SourceError extends Error {
  statusCode: number;
  code: string;
  constructor(code: string, message: string, statusCode = 502) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function german(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
    throw new SourceError("invalid_day", "day must be YYYY-MM-DD", 422);
  const url = "https://oeffentlichevergabe.de/api/notice-exports?pubDay=" + day;
  let r: Response;
  try {
    r = await fetch(url, {
      headers: {
        Accept:
          process.env.DE_ACCEPT ||
          "application/vnd.open-contracting-data-standard.v1.1+json",
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    throw new SourceError(
      "de_unreachable",
      "German notice export unreachable: " +
        (e instanceof Error ? e.message : "network"),
    );
  }
  if (r.status === 404)
    throw new SourceError(
      "de_not_found",
      "No German notice export for day " + day,
      404,
    );
  if (!r.ok)
    throw new SourceError(
      "de_http_" + r.status,
      "German notice export failed with HTTP " + r.status,
    );
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 80_000_000)
    throw new SourceError("de_oversize", "German export exceeds 80MB limit", 413);
  const bytes = new Uint8Array(buf);
  let total = 0;
  let blobs: Uint8Array[];
  try {
    blobs =
      bytes[0] === 80
        ? Object.values(
            unzipSync(bytes, {
              filter: (f) =>
                /\.json$/i.test(f.name) &&
                (total += f.originalSize) < 64_000_000,
            }),
          )
        : [bytes];
  } catch {
    throw new SourceError("de_unzip", "Could not unzip German notice export");
  }
  if (!blobs.length)
    throw new SourceError("de_empty", "German export contained no JSON notices");
  if (total >= 64_000_000)
    throw new SourceError(
      "de_unzip_limit",
      "Unzipped German export exceeds 64MB JSON budget",
      413,
    );
  const rows = blobs.flatMap(parseOcdsBlob);
  if (!rows.length)
    throw new SourceError(
      "de_no_valid_releases",
      "German export had no valid OCDS releases (bad records skipped)",
    );
  return rows;
}

export async function search(q: string) {
  const base = process.env.SEARCH_URL;
  if (!base)
    throw new SourceError(
      "search_unconfigured",
      "SEARCH_URL is not set (SearXNG base URL required)",
      503,
    );
  const u = new URL("/search", base);
  u.searchParams.set("q", q);
  u.searchParams.set("format", "json");
  u.searchParams.set("language", "de-DE");
  let r: Response;
  try {
    r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new SourceError(
      "search_unreachable",
      "SearXNG unreachable: " + (e instanceof Error ? e.message : "network"),
    );
  }
  if (!r.ok)
    throw new SourceError(
      "search_http_" + r.status,
      "SearXNG search failed with HTTP " + r.status,
    );
  return z
    .object({
      results: z.array(z.object({ title: z.string(), url: z.string() })),
    })
    .parse(await r.json())
    .results.slice(0, 20);
}

export async function ted(q: string) {
  const query = q.trim();
  if (query.length < 2 || query.length > 500)
    throw new SourceError(
      "invalid_query",
      "TED query must be 2–500 characters",
      422,
    );
  let r: Response;
  try {
    r = await fetch("https://api.ted.europa.eu/v3/notices/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        fields: [
          "publication-number",
          "notice-title",
          "publication-date",
          "buyer-name",
        ],
        limit: 50,
        page: 1,
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new SourceError(
      "ted_unreachable",
      "TED API unreachable: " + (e instanceof Error ? e.message : "network"),
    );
  }
  if (r.status === 400)
    throw new SourceError(
      "ted_bad_query",
      "TED rejected the query (check Expert Search syntax, e.g. CY=DE)",
      422,
    );
  if (!r.ok)
    throw new SourceError(
      "ted_http_" + r.status,
      "TED search failed with HTTP " + r.status,
    );
  const data = await r.json();
  const notices = data?.notices;
  if (!Array.isArray(notices))
    throw new SourceError("ted_malformed", "TED response missing notices array");
  return notices.slice(0, 50);
}
