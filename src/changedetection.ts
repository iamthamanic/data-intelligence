/**
 * Optional ChangeDetection.io client for richer change tracking.
 * When CHANGEDETECTION_URL is unset, callers keep digest-based `changed`.
 *
 * SSRF: watches are created only after `assertPublicTarget` (allowed + DNS/public IP).
 * Invalid / private / special-use hosts skip watch creation and return an error detail.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { assertPublicTarget } from "./url-policy.ts";

export function changeDetectionConfigured() {
  return Boolean(process.env.CHANGEDETECTION_URL?.trim());
}

function headers() {
  const h: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
  };
  const key = process.env.CHANGEDETECTION_API_KEY?.trim();
  if (key) h["x-api-key"] = key;
  return h;
}

function baseUrl() {
  const u = process.env.CHANGEDETECTION_URL?.replace(/\/$/, "");
  if (!u) throw Error("changedetection_unconfigured");
  return u;
}

const watchSchema = z
  .object({
    uuid: z.string().optional(),
    url: z.string().optional(),
    last_changed: z.union([z.number(), z.string()]).optional(),
    last_checked: z.union([z.number(), z.string()]).optional(),
    view_url: z.string().optional(),
  })
  .loose();

export type ChangeDetail = {
  provider: "changedetection";
  watch_id?: string;
  last_changed?: string | number | null;
  last_checked?: string | number | null;
  snapshot_digest?: string | null;
  changed: boolean | null;
  error?: string;
};

async function listWatches(): Promise<Record<string, unknown>> {
  const r = await fetch(baseUrl() + "/api/v1/watch", {
    headers: headers(),
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!r.ok) throw Error("changedetection_http_" + r.status);
  return (await r.json()) as Record<string, unknown>;
}

async function ensureWatch(url: string): Promise<string> {
  const all = await listWatches();
  for (const [id, raw] of Object.entries(all)) {
    const w = watchSchema.safeParse(raw);
    if (w.success && w.data.url === url) return id;
  }
  const r = await fetch(baseUrl() + "/api/v1/watch", {
    method: "POST",
    headers: headers(),
    signal: AbortSignal.timeout(15000),
    redirect: "error",
    body: JSON.stringify({
      url,
      title: "di:" + createHash("sha256").update(url).digest("hex").slice(0, 12),
      paused: false,
    }),
  });
  if (!r.ok) throw Error("changedetection_create_" + r.status);
  const created = await r.json();
  const uuid = created?.uuid || created?.id;
  if (typeof uuid !== "string" || !uuid) throw Error("changedetection_no_uuid");
  return uuid;
}

async function latestSnapshotDigest(watchId: string): Promise<string | null> {
  const r = await fetch(baseUrl() + "/api/v1/watch/" + watchId + "/history", {
    headers: headers(),
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!r.ok) return null;
  const hist = await r.json();
  const keys = Object.keys(hist || {}).sort();
  if (!keys.length) return null;
  const latestKey = keys[keys.length - 1];
  const snap = await fetch(
    baseUrl() + "/api/v1/watch/" + watchId + "/history/" + latestKey,
    {
      headers: headers(),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    },
  );
  if (!snap.ok) return null;
  const text = await snap.text();
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Compare current page digest against ChangeDetection history when configured.
 * Returns null `changed` when the service cannot decide yet (new watch / no history).
 */
export async function detectChange(
  url: string,
  currentDigest: string,
): Promise<ChangeDetail> {
  try {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return {
        provider: "changedetection",
        changed: null,
        error: "invalid URL",
      };
    }
    // Skip watch creation when static SSRF validation fails (no CD egress for bad hosts).
    try {
      await assertPublicTarget(target);
    } catch (e) {
      return {
        provider: "changedetection",
        changed: null,
        error: e instanceof Error ? e.message : "address rejected",
      };
    }
    // Keep caller URL string (URL.href may add a trailing "/") so existing watches match.
    const watchId = await ensureWatch(url);
    const all = await listWatches();
    const raw = all[watchId];
    const w = watchSchema.safeParse(raw);
    const snap = await latestSnapshotDigest(watchId);
    let changed: boolean | null = null;
    if (snap) changed = snap !== currentDigest;
    else if (w.success && w.data.last_changed != null)
      changed = Boolean(w.data.last_changed);
    return {
      provider: "changedetection",
      watch_id: watchId,
      last_changed: w.success ? (w.data.last_changed ?? null) : null,
      last_checked: w.success ? (w.data.last_checked ?? null) : null,
      snapshot_digest: snap,
      changed,
    };
  } catch (e) {
    return {
      provider: "changedetection",
      changed: null,
      error: e instanceof Error ? e.message : "changedetection_error",
    };
  }
}
