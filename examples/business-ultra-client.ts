/**
 * Thin Business Ultra → Data Intelligence client (Phase 3).
 * Run: DI_BASE_URL=http://127.0.0.1:18080 DI_API_KEY=… node --experimental-strip-types examples/business-ultra-client.ts <external_id> <name> <https-website>
 *
 * Copy into Business Ultra as a server-side helper (never expose DI_API_KEY to the browser).
 */
import { pathToFileURL } from "node:url";

const base = (process.env.DI_BASE_URL || "http://127.0.0.1:18080").replace(
  /\/$/,
  "",
);
const key = process.env.DI_API_KEY || process.env.API_KEY;

async function di(
  path: string,
  init: RequestInit & { idempotency?: string } = {},
) {
  if (!key || key.length < 32) {
    throw new Error("Set DI_API_KEY (or API_KEY) to the DI Bearer key (≥32 chars)");
  }
  const headers: Record<string, string> = {
    authorization: "Bearer " + key,
    accept: "application/json",
    ...(init.headers as Record<string, string>),
  };
  if (init.body && !headers["content-type"])
    headers["content-type"] = "application/json";
  if (init.idempotency) headers["idempotency-key"] = init.idempotency;
  const r = await fetch(base + path, { ...init, headers });
  const text = await r.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!r.ok) {
    throw Object.assign(new Error("DI " + r.status + " " + path), {
      status: r.status,
      body: json,
    });
  }
  return json as any;
}

export async function enrichAndWait(input: {
  external_id: string;
  company_name: string;
  website: string;
  profile?: "basic" | "full" | "deep";
  ai_enabled?: boolean;
  pollMs?: number;
  timeoutMs?: number;
}) {
  const { id } = await di("/v1/enrichments", {
    method: "POST",
    idempotency: "bu:" + input.external_id + ":" + Date.now(),
    body: JSON.stringify({
      external_id: input.external_id,
      company_name: input.company_name,
      website: input.website,
      profile: input.profile ?? "full",
      ai_enabled: input.ai_enabled ?? false,
      country: "DE",
    }),
  });
  const deadline = Date.now() + (input.timeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    const job = await di("/v1/jobs/" + id);
    if (job.state === "completed" || job.state === "failed") return job;
    await new Promise((r) => setTimeout(r, input.pollMs ?? 500));
  }
  throw new Error("timeout waiting for job " + id);
}

export async function latestCompany(external_id: string) {
  return di("/v1/companies/" + encodeURIComponent(external_id));
}

export async function suggestLei(name: string, city?: string) {
  return di("/v1/match/lei", {
    method: "POST",
    body: JSON.stringify({ name, city, country: "DE" }),
  });
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(process.argv[1]!).href === import.meta.url;

if (isMain) {
  const [externalId, companyName, website] = process.argv.slice(2);
  if (!key || key.length < 32) {
    console.error("Set DI_API_KEY (or API_KEY) to the DI Bearer key (≥32 chars)");
    process.exit(1);
  }
  if (!externalId || !companyName || !website) {
    console.error(
      "Usage: … business-ultra-client.ts <external_id> <company_name> <https-website>",
    );
    process.exit(1);
  }
  const job = await enrichAndWait({
    external_id: externalId,
    company_name: companyName,
    website,
    profile: "deep",
  });
  console.log(
    JSON.stringify({ job_state: job.state, result: job.result }, null, 2),
  );
  if (job.state === "completed") {
    const company = await latestCompany(externalId);
    console.log(
      JSON.stringify({ company_snapshot: company.result }, null, 2),
    );
  }
}
