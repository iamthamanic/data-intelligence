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
export async function german(day: string) {
  const url = "https://oeffentlichevergabe.de/api/notice-exports?pubDay=" + day;
  const r = await fetch(url, {
    headers: {
      Accept:
        process.env.DE_ACCEPT ||
        "application/vnd.open-contracting-data-standard.v1.1+json",
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw Error();
  const bytes = new Uint8Array(await r.arrayBuffer());
  let total = 0;
  const blobs =
    bytes[0] === 80
      ? Object.values(
          unzipSync(bytes, {
            filter: (f) =>
              /\.json$/i.test(f.name) && (total += f.originalSize) < 64000000,
          }),
        )
      : [bytes];
  if (!blobs.length || total >= 64000000) throw Error();
  return blobs.flatMap((b) => ocds(JSON.parse(new TextDecoder().decode(b))));
}
export async function search(q: string) {
  const base = process.env.SEARCH_URL;
  if (!base) throw Error();
  const u = new URL("/search", base);
  u.searchParams.set("q", q);
  u.searchParams.set("format", "json");
  u.searchParams.set("language", "de-DE");
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error();
  return z
    .object({
      results: z.array(z.object({ title: z.string(), url: z.string() })),
    })
    .parse(await r.json())
    .results.slice(0, 20);
}
export async function ted(q: string) {
  const r = await fetch("https://api.ted.europa.eu/v3/notices/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: q,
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
  if (!r.ok) throw Error();
  return (await r.json()).notices;
}
