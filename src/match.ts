/**
 * Company matching helpers: GLEIF LEI resolve + place/company candidates (Overture or Nominatim fallback).
 * Results are rate-limited and optionally cached via Postgres callbacks.
 */
import { createHash } from "node:crypto";
import { z } from "zod";

export type CacheGet = (kind: string, key: string) => Promise<unknown | null>;
export type CacheSet = (
  kind: string,
  key: string,
  payload: unknown,
) => Promise<void>;

const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(bucket: string, maxPerMinute: number) {
  const now = Date.now();
  let b = buckets.get(bucket);
  if (!b || now >= b.reset) {
    b = { count: 0, reset: now + 60_000 };
    buckets.set(bucket, b);
  }
  if (b.count >= maxPerMinute) throw Object.assign(Error("rate_limit"), { statusCode: 429 });
  b.count += 1;
}

function cacheKey(parts: unknown) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

const leiHit = z.object({
  lei: z.string(),
  legal_name: z.string().optional(),
  status: z.string().optional(),
  jurisdiction: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  source: z.literal("gleif"),
});

export type LeiCandidate = z.infer<typeof leiHit>;

export type PlaceCandidate = {
  name: string;
  address?: string;
  city?: string;
  postcode?: string;
  country?: string;
  lat?: number;
  lon?: number;
  category?: string;
  website?: string;
  source: "overture" | "nominatim";
  external_id?: string;
};

async function fromCache<T>(
  kind: string,
  key: string,
  get?: CacheGet,
): Promise<T | null> {
  if (!get) return null;
  const hit = await get(kind, key);
  return (hit as T) ?? null;
}

export async function suggestLei(
  input: {
    name: string;
    country?: string;
    city?: string;
  },
  opts: { get?: CacheGet; set?: CacheSet; limit?: number } = {},
): Promise<{ candidates: LeiCandidate[]; cached: boolean; limits: string }> {
  const country = (input.country || "DE").toUpperCase();
  const key = cacheKey(["lei", input.name.trim().toLowerCase(), country, input.city || ""]);
  const cached = await fromCache<{ candidates: LeiCandidate[] }>(
    "lei",
    key,
    opts.get,
  );
  if (cached)
    return {
      candidates: cached.candidates,
      cached: true,
      limits: "GLEIF public API; cache TTL 7d; ~60 req/min soft cap",
    };
  rateLimit("gleif", Number(process.env.GLEIF_RPM || 30) || 30);
  const u = new URL("https://api.gleif.org/api/v1/lei-records");
  u.searchParams.set("filter[entity.legalName]", input.name.trim());
  u.searchParams.set("filter[entity.legalAddress.country]", country);
  if (input.city)
    u.searchParams.set("filter[entity.legalAddress.city]", input.city);
  u.searchParams.set("page[size]", String(Math.min(opts.limit ?? 5, 10)));
  const r = await fetch(u, {
    headers: { accept: "application/vnd.api+json" },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!r.ok) throw Object.assign(Error("gleif_http_" + r.status), { statusCode: 502 });
  const data = await r.json();
  const candidates: LeiCandidate[] = (data?.data || [])
    .map((row: any) => {
      const attrs = row?.attributes || {};
      const entity = attrs.entity || {};
      const addr = entity.legalAddress || {};
      return leiHit.safeParse({
        lei: attrs.lei || row?.id,
        legal_name: entity.legalName?.name,
        status: entity.status || attrs.registration?.status,
        jurisdiction: entity.jurisdiction,
        city: addr.city,
        country: addr.country,
        source: "gleif",
      });
    })
    .flatMap((x: { success: boolean; data?: LeiCandidate }) =>
      x.success && x.data ? [x.data] : [],
    );
  if (opts.set) await opts.set("lei", key, { candidates });
  return {
    candidates,
    cached: false,
    limits:
      "GLEIF public JSON:API (api.gleif.org); no key required; soft rate limit via GLEIF_RPM (default 30/min); results cached 7 days in Postgres when DB available",
  };
}

async function overtureSearch(
  q: string,
  limit: number,
): Promise<PlaceCandidate[]> {
  const base = process.env.OVERTURE_URL?.replace(/\/$/, "");
  if (!base) return [];
  rateLimit("overture", Number(process.env.OVERTURE_RPM || 20) || 20);
  const reqUrl = new URL(base.match(/\/search$/i) ? base : base + "/search");
  reqUrl.searchParams.set("q", q);
  reqUrl.searchParams.set("limit", String(limit));
  const r = await fetch(reqUrl, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!r.ok)
    throw Object.assign(Error("overture_http_" + r.status), { statusCode: 502 });
  const data = await r.json();
  const rows = Array.isArray(data?.results)
    ? data.results
    : Array.isArray(data)
      ? data
      : [];
  return rows.slice(0, limit).map((row: any) => ({
    name: String(row.name || row.names?.primary || q),
    address: row.address || row.street || undefined,
    city: row.city || row.locality || undefined,
    postcode: row.postcode || row.postalcode || undefined,
    country: row.country || "DE",
    lat: typeof row.lat === "number" ? row.lat : row.geometry?.coordinates?.[1],
    lon: typeof row.lon === "number" ? row.lon : row.geometry?.coordinates?.[0],
    category: row.category || row.categories?.main || undefined,
    website: row.website || row.websites?.[0] || undefined,
    source: "overture" as const,
    external_id: row.id || row.external_id || undefined,
  }));
}

async function nominatimSearch(
  q: string,
  country: string,
  limit: number,
): Promise<PlaceCandidate[]> {
  if (process.env.NOMINATIM_DISABLE === "1") return [];
  rateLimit("nominatim", Number(process.env.NOMINATIM_RPM || 60) || 60);
  const u = new URL(
    process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org/search",
  );
  u.searchParams.set("q", q);
  u.searchParams.set("format", "jsonv2");
  u.searchParams.set("addressdetails", "1");
  u.searchParams.set("countrycodes", country.toLowerCase());
  u.searchParams.set("limit", String(limit));
  const r = await fetch(u, {
    headers: {
      accept: "application/json",
      "user-agent": process.env.NOMINATIM_UA || "DataIntelligence/0.1 (company-match; contact: ops@localhost)",
    },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!r.ok) throw Object.assign(Error("nominatim_http_" + r.status), { statusCode: 502 });
  const rows = await r.json();
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, limit).map((row: any) => ({
    name: String(row.name || row.display_name?.split(",")[0] || q),
    address: row.display_name,
    city:
      row.address?.city ||
      row.address?.town ||
      row.address?.village ||
      undefined,
    postcode: row.address?.postcode,
    country: (row.address?.country_code || country).toUpperCase(),
    lat: row.lat != null ? Number(row.lat) : undefined,
    lon: row.lon != null ? Number(row.lon) : undefined,
    category: row.type || row.class,
    source: "nominatim" as const,
    external_id: row.osm_type && row.osm_id ? row.osm_type + "/" + row.osm_id : undefined,
  }));
}

export async function suggestPlaces(
  input: {
    name: string;
    address?: string;
    city?: string;
    country?: string;
    website?: string;
  },
  opts: { get?: CacheGet; set?: CacheSet; limit?: number } = {},
): Promise<{
  candidates: PlaceCandidate[];
  cached: boolean;
  provider: string;
  limits: string;
}> {
  const country = (input.country || "DE").toUpperCase();
  const q = [input.name, input.address, input.city, country]
    .filter(Boolean)
    .join(", ");
  const key = cacheKey(["place", q.toLowerCase(), input.website || ""]);
  const cached = await fromCache<{
    candidates: PlaceCandidate[];
    provider: string;
  }>("place", key, opts.get);
  if (cached)
    return {
      ...cached,
      cached: true,
      limits:
        "Overture Places are open data (CDLA); REST via OVERTURE_URL. Without it, Nominatim fallback (OSM usage policy).",
    };
  const limit = Math.min(opts.limit ?? 5, 10);
  let candidates: PlaceCandidate[] = [];
  let provider = "none";
  if (process.env.OVERTURE_URL?.trim()) {
    candidates = await overtureSearch(q, limit);
    provider = "overture";
  }
  if (!candidates.length) {
    candidates = await nominatimSearch(q, country, limit);
    provider = candidates.length ? "nominatim_fallback" : provider;
  }
  if (opts.set) await opts.set("place", key, { candidates, provider });
  return {
    candidates,
    cached: false,
    provider,
    limits:
      "Overture: set OVERTURE_URL to a places search API returning {results:[{name,address,...}]}. Public Overture data has no hosted REST — optional self-host. Fallback: Nominatim (NOMINATIM_URL, max NOMINATIM_RPM/min, require valid User-Agent). Cache TTL 7d.",
  };
}

/** Test-only: reset in-memory rate limit buckets. */
export function _resetRateLimits() {
  buckets.clear();
}
