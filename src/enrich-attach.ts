/**
 * Non-blocking enrichment supplements (Phase 4).
 * Location: src/enrich-attach.ts — attaches matches, tender_hits, optional register/BA.
 * Never overwrites caller master data; failures are recorded in `failed` only.
 */
import { suggestLei, suggestPlaces, type CacheGet, type CacheSet } from "./match.ts";
import {
  suggestRegister,
  registerConfigured,
} from "./sources/register.ts";
import {
  searchBundesanzeiger,
  bundesanzeigerConfigured,
} from "./sources/bundesanzeiger.ts";
import { rankTenderHits, type TenderHit } from "./tender-link.ts";
import type { Company } from "./research.ts";

export type EnrichResultBase = {
  facts: Record<string, { value: string; source: string }[]>;
  failed: string[];
  [key: string]: unknown;
};

export type MatchBundle = {
  lei?: {
    candidates: unknown[];
    cached?: boolean;
    limits?: string;
  };
  places?: {
    candidates: unknown[];
    provider?: string;
    cached?: boolean;
    limits?: string;
  };
  register?: {
    candidates: unknown[];
    provider?: string;
    enabled?: boolean;
    limits?: string;
  };
};

function firstFact(
  facts: EnrichResultBase["facts"],
  key: string,
): string | undefined {
  return facts[key]?.[0]?.value;
}

/** Whether MATCH_AUTO enables GLEIF/places attachment during enrichment. */
export function matchAutoEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.MATCH_AUTO === "1" || env.MATCH_AUTO === "true";
}

/**
 * Attach LEI / places / optional register suggestions (non-blocking).
 */
export async function attachMatches(
  input: Company,
  result: EnrichResultBase,
  opts: { get?: CacheGet; set?: CacheSet } = {},
): Promise<MatchBundle> {
  const matches: MatchBundle = {};
  const city = firstFact(result.facts, "city");
  const street = firstFact(result.facts, "street");
  const name =
    firstFact(result.facts, "name") || input.company_name;

  if (matchAutoEnabled()) {
    try {
      const lei = await suggestLei(
        { name, country: input.country, city },
        { get: opts.get, set: opts.set, limit: 5 },
      );
      matches.lei = {
        candidates: lei.candidates,
        cached: lei.cached,
        limits: lei.limits,
      };
    } catch (e) {
      result.failed.push(
        "match_lei:" + (e instanceof Error ? e.message : "error"),
      );
    }
    try {
      const places = await suggestPlaces(
        {
          name,
          address: street,
          city,
          country: input.country,
          website: input.website,
        },
        { get: opts.get, set: opts.set, limit: 5 },
      );
      matches.places = {
        candidates: places.candidates,
        provider: places.provider,
        cached: places.cached,
        limits: places.limits,
      };
    } catch (e) {
      result.failed.push(
        "match_places:" + (e instanceof Error ? e.message : "error"),
      );
    }
  }

  if (registerConfigured()) {
    try {
      const reg = await suggestRegister({
        name,
        city,
        country: input.country,
      });
      matches.register = {
        candidates: reg.candidates,
        provider: reg.provider,
        enabled: reg.enabled,
        limits: reg.limits,
      };
    } catch (e) {
      result.failed.push(
        "match_register:" + (e instanceof Error ? e.message : "error"),
      );
    }
  }

  return matches;
}

/**
 * Query local di.tenders for name/domain hints and return ranked hits.
 */
export async function attachTenderHits(
  input: Company,
  queryRows: (sql: string, args: unknown[]) => Promise<{ id: string; payload: unknown }[]>,
): Promise<TenderHit[]> {
  const name = input.company_name.trim();
  if (name.length < 2) return [];
  const tokens = name
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .slice(0, 4);
  const domain = (() => {
    try {
      return new URL(input.website).hostname.replace(/^www\./i, "");
    } catch {
      return "";
    }
  })();
  const patterns = [name, ...tokens, domain].filter(Boolean);
  if (!patterns.length) return [];
  // Pull a bounded candidate set via OR of ilike patterns, then score in process.
  const clauses = patterns.map((_, i) => `payload::text ilike $${i + 1}`);
  const args = patterns.map((p) => "%" + p + "%");
  const rows = await queryRows(
    `select id, payload from di.tenders where ${clauses.join(" or ")} order by payload->>'date' desc nulls last limit 80`,
    args,
  );
  return rankTenderHits(rows, input.company_name, input.website, {
    limit: 10,
    minScore: 20,
  });
}

/**
 * Optional Bundesanzeiger side channel (env-gated).
 */
export async function attachBundesanzeiger(
  input: Company,
  result: EnrichResultBase,
): Promise<{ hits: unknown[]; enabled: boolean; provider: string; limits: string } | undefined> {
  if (!bundesanzeigerConfigured()) return undefined;
  try {
    return await searchBundesanzeiger({ name: input.company_name });
  } catch (e) {
    result.failed.push(
      "bundesanzeiger:" + (e instanceof Error ? e.message : "error"),
    );
    return undefined;
  }
}
