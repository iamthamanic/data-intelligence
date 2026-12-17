/**
 * Optional Crawl4AI HTTP client for JS-rendered pages.
 * Used when CRAWL4AI_URL is set; falls back to static fetch elsewhere.
 *
 * SSRF / egress: callers MUST only pass URLs that already passed
 * `allowed()` + DNS/publicIP (`assertPublicTarget`). This module re-checks
 * `allowed()` before POSTing to Crawl4AI. The Crawl4AI container then
 * fetches the target on its own network — treat that sidecar as trusted
 * egress and keep CRAWL4AI_MODE=fallback (default) unless you need always.
 */
import { z } from "zod";
import { allowed } from "./url-policy.ts";

const resultSchema = z.object({
  success: z.boolean().optional(),
  html: z.string().optional(),
  cleaned_html: z.string().optional(),
  markdown: z
    .union([
      z.string(),
      z.object({ raw_markdown: z.string().optional() }).loose(),
    ])
    .optional(),
});

export function crawl4aiConfigured() {
  return Boolean(process.env.CRAWL4AI_URL?.trim());
}

export function crawl4aiMode(): "fallback" | "always" {
  const m = (process.env.CRAWL4AI_MODE || "fallback").toLowerCase();
  return m === "always" ? "always" : "fallback";
}

/** Heuristic: static HTML looks like an empty SPA shell. */
export function staticInsufficient(html: string) {
  const trimmed = html.trim();
  const lower = trimmed.toLowerCase();
  const hasRoot =
    /id=["'](?:root|app|__next|__nuxt)["']/i.test(trimmed) ||
    /data-reactroot/i.test(trimmed);
  const bodyText = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (bodyText.length < 80) return true;
  if (hasRoot && bodyText.length < 200) return true;
  if (/noscript/i.test(lower) && bodyText.length < 120) return true;
  return false;
}

export async function crawlRendered(url: string): Promise<string> {
  const base = process.env.CRAWL4AI_URL?.replace(/\/$/, "");
  if (!base) throw Error("crawl4ai_unconfigured");
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw Error("invalid URL");
  }
  // Defense in depth — never ask Crawl4AI to fetch a host we would reject statically.
  if (!allowed(target)) throw Error("invalid URL");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  const token = process.env.CRAWL4AI_TOKEN?.trim();
  if (token) headers.authorization = "Bearer " + token;
  const r = await fetch(base + "/crawl", {
    method: "POST",
    redirect: "error",
    headers,
    signal: AbortSignal.timeout(
      Number(process.env.CRAWL4AI_TIMEOUT_MS || 45000) || 45000,
    ),
    body: JSON.stringify({
      urls: [target.href],
      browser_config: {
        type: "BrowserConfig",
        params: { headless: true },
      },
      crawler_config: {
        type: "CrawlerRunConfig",
        params: { stream: false, cache_mode: "bypass" },
      },
    }),
  });
  if (!r.ok) throw Error("crawl4ai_http_" + r.status);
  const data = await r.json();
  if (!data?.success && data?.success !== undefined)
    throw Error("crawl4ai_failed");
  const first = Array.isArray(data?.results) ? data.results[0] : undefined;
  const parsed = resultSchema.safeParse(first);
  if (!parsed.success) throw Error("crawl4ai_empty");
  const html =
    parsed.data.cleaned_html ||
    parsed.data.html ||
    (typeof parsed.data.markdown === "string"
      ? "<body>" + parsed.data.markdown + "</body>"
      : parsed.data.markdown?.raw_markdown
        ? "<body>" + parsed.data.markdown.raw_markdown + "</body>"
        : "");
  if (!html.trim()) throw Error("crawl4ai_empty");
  if (html.length > 2000000) throw Error("crawl4ai_oversize");
  return html;
}
