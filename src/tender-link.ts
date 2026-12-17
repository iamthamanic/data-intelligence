/**
 * Local tender ↔ company linker.
 * Location: src/tender-link.ts — scores di.tenders rows against company name/domain.
 * Purely Postgres-side; no external scrape.
 */

export type TenderHit = {
  ocid: string;
  title?: string;
  date?: string;
  score: number;
  id?: string;
};

function domainOf(website?: string): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

/** Normalize for loose comparison. */
function norm(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9äöüß]+/gi, " ")
    .trim();
}

/**
 * Score a tender payload blob against company name and website domain.
 * Higher = stronger local hint (not a legal match).
 */
export function scoreTenderPayload(
  payload: unknown,
  companyName: string,
  website?: string,
): { score: number; ocid: string; title?: string; date?: string; id?: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const ocid = typeof p.ocid === "string" ? p.ocid : "";
  if (!ocid) return null;
  const blob = JSON.stringify(p).toLowerCase();
  const name = norm(companyName);
  if (name.length < 2) return null;
  const tokens = name.split(/\s+/).filter((t) => t.length >= 3);
  let score = 0;
  if (blob.includes(name)) score += 50;
  else {
    const hits = tokens.filter((t) => blob.includes(t)).length;
    if (hits === 0) return null;
    score += Math.min(40, hits * 12);
  }
  const domain = domainOf(website);
  if (domain && domain.length >= 4 && blob.includes(domain)) score += 35;
  const tender =
    p.tender && typeof p.tender === "object"
      ? (p.tender as Record<string, unknown>)
      : undefined;
  const title =
    typeof tender?.title === "string"
      ? tender.title
      : typeof p.title === "string"
        ? p.title
        : undefined;
  if (title && norm(title).includes(name)) score += 15;
  const date = typeof p.date === "string" ? p.date : undefined;
  const id = typeof p.id === "string" ? p.id : undefined;
  return { score, ocid, title, date, id };
}

/**
 * Rank local tender rows; returns top hits with score >= minScore.
 */
export function rankTenderHits(
  rows: { id?: string; payload: unknown }[],
  companyName: string,
  website?: string,
  opts: { limit?: number; minScore?: number } = {},
): TenderHit[] {
  const limit = opts.limit ?? 10;
  const minScore = opts.minScore ?? 20;
  const scored: TenderHit[] = [];
  for (const row of rows) {
    const s = scoreTenderPayload(row.payload, companyName, website);
    if (!s || s.score < minScore) continue;
    scored.push({
      ocid: s.ocid,
      title: s.title,
      date: s.date,
      score: s.score,
      id: row.id || (s.id ? s.ocid + "/" + s.id : undefined),
    });
  }
  return scored
    .sort((a, b) => b.score - a.score || String(b.date).localeCompare(String(a.date)))
    .slice(0, limit);
}
