/**
 * German company register (Unternehmensregister / Handelsregister) adapter.
 * Location: src/sources/register.ts — optional B2B identity lookup.
 *
 * Reality (2026): unternehmensregister.de / handelsregister.de are interactive
 * portals with captcha and paid official extracts. There is no reliable free
 * machine-readable public API for general name+city lookup. This module
 * exposes a stable interface for a licensed/self-hosted backend when
 * REGISTER_API_URL is set; otherwise lookups return disabled.
 */
import { z } from "zod";

export type RegisterCandidate = {
  name: string;
  register_id?: string;
  court?: string;
  city?: string;
  status?: string;
  legal_form?: string;
  source: "register";
  source_url?: string;
  note?: string;
};

export type RegisterLookupResult = {
  candidates: RegisterCandidate[];
  provider: string;
  enabled: boolean;
  limits: string;
};

const responseSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        register_id: z.string().optional(),
        court: z.string().optional(),
        city: z.string().optional(),
        status: z.string().optional(),
        legal_form: z.string().optional(),
        source_url: z.string().url().optional(),
      }),
    )
    .default([]),
});

/** True when a licensed/self-hosted register API base URL is configured. */
export function registerConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.REGISTER_API_URL?.trim()) && env.REGISTER_LOOKUP !== "0";
}

/**
 * Lookup by company name + optional city.
 * Without REGISTER_API_URL: returns empty candidates and documents the limitation.
 * With URL: GET {REGISTER_API_URL}/search?q=&city=&country= — expects {results:[...]}.
 */
export async function suggestRegister(
  input: { name: string; city?: string; country?: string },
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<RegisterLookupResult> {
  const limits =
    "Kein freier Maschinen-API-Zugriff auf Unternehmensregister/Handelsregister. " +
    "Optional: REGISTER_API_URL auf eine lizenzierte/eigene Search-API setzen " +
    "(Antwort: {results:[{name,register_id,court,city,...}]}). " +
    "REGISTER_LOOKUP=0 deaktiviert auch bei gesetzter URL.";
  const base = process.env.REGISTER_API_URL?.trim();
  if (!base || process.env.REGISTER_LOOKUP === "0") {
    return {
      candidates: [],
      provider: "disabled",
      enabled: false,
      limits,
    };
  }
  const limit = Math.min(opts.limit ?? 5, 10);
  const u = new URL(
    base.match(/\/search$/i) ? base : base.replace(/\/$/, "") + "/search",
  );
  u.searchParams.set("q", input.name.trim());
  if (input.city) u.searchParams.set("city", input.city);
  u.searchParams.set("country", (input.country || "DE").toUpperCase());
  u.searchParams.set("limit", String(limit));
  const headers: Record<string, string> = { accept: "application/json" };
  const token = process.env.REGISTER_API_TOKEN?.trim();
  if (token) headers.authorization = "Bearer " + token;
  const r = await fetch(u, {
    headers,
    signal: opts.signal ?? AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!r.ok)
    throw Object.assign(Error("register_http_" + r.status), { statusCode: 502 });
  const parsed = responseSchema.safeParse(await r.json());
  if (!parsed.success)
    throw Object.assign(Error("register_malformed"), { statusCode: 502 });
  return {
    candidates: parsed.data.results.slice(0, limit).map((row) => ({
      ...row,
      source: "register" as const,
      note: "Vorschlag — nie Stammdaten überschreiben",
    })),
    provider: "register_api",
    enabled: true,
    limits,
  };
}
