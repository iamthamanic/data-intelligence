/**
 * Safe operator status flags for the admin UI.
 * Returns booleans and hostnames only — never secrets or full URLs with paths/credentials.
 */

/** Extract hostname from a URL string; returns null if unparseable. */
export function safeHostname(raw?: string | null): string | null {
  const s = raw?.trim();
  if (!s) return null;
  try {
    const u = new URL(s.includes("://") ? s : "https://" + s);
    return u.hostname || null;
  } catch {
    return null;
  }
}

export type IntegrationFlag = {
  configured: boolean;
  hostname?: string | null;
  mode?: string;
  model_set?: boolean;
  disabled?: boolean;
  note?: string;
};

export type StatusPayload = {
  ok: true;
  version: string;
  ai_monthly_calls_cap: number;
  integrations: {
    ai: IntegrationFlag;
    crawl4ai: IntegrationFlag;
    changedetection: IntegrationFlag;
    searxng: IntegrationFlag;
    webhooks: IntegrationFlag;
    gleif: IntegrationFlag;
    overture: IntegrationFlag;
    nominatim: IntegrationFlag;
    match_auto: IntegrationFlag;
    register: IntegrationFlag;
    bundesanzeiger: IntegrationFlag;
    tender_link: IntegrationFlag;
  };
};

function crawlMode(env: NodeJS.ProcessEnv): "fallback" | "always" {
  const m = (env.CRAWL4AI_MODE || "fallback").toLowerCase();
  return m === "always" ? "always" : "fallback";
}

/** Build non-secret capability flags from env (defaults to process.env). */
export function buildStatus(
  env: NodeJS.ProcessEnv = process.env,
): StatusPayload {
  const aiUrl = env.AI_URL?.trim();
  const aiKey = env.AI_KEY?.trim();
  const aiModel = env.AI_MODEL?.trim();
  const searchUrl = env.SEARCH_URL?.trim();
  const webhookUrl = env.WEBHOOK_URL?.trim();
  const webhookSecret = env.WEBHOOK_SECRET?.trim();
  const crawlUrl = env.CRAWL4AI_URL?.trim();
  const cdUrl = env.CHANGEDETECTION_URL?.trim();
  const overtureUrl = env.OVERTURE_URL?.trim();
  const nominatimDisabled = env.NOMINATIM_DISABLE === "1";
  const nominatimUrl =
    env.NOMINATIM_URL?.trim() ||
    "https://nominatim.openstreetmap.org/search";
  const registerUrl = env.REGISTER_API_URL?.trim();
  const registerOn =
    Boolean(registerUrl) && env.REGISTER_LOOKUP !== "0";
  const baUrl = env.BUNDESANZEIGER_URL?.trim();
  const baOn = env.BUNDESANZEIGER_ENABLE === "1" && Boolean(baUrl);
  const matchAuto =
    env.MATCH_AUTO === "1" || env.MATCH_AUTO === "true";
  const cap = Number(env.AI_MONTHLY_CALLS || 0) || 0;

  return {
    ok: true,
    version: "0.1.0",
    ai_monthly_calls_cap: cap,
    integrations: {
      ai: {
        configured: Boolean(aiUrl && aiKey && aiModel),
        hostname: safeHostname(aiUrl),
        model_set: Boolean(aiModel),
      },
      crawl4ai: {
        configured: Boolean(crawlUrl),
        hostname: safeHostname(crawlUrl),
        mode: crawlMode(env),
      },
      changedetection: {
        configured: Boolean(cdUrl),
        hostname: safeHostname(cdUrl),
      },
      searxng: {
        configured: Boolean(searchUrl),
        hostname: safeHostname(searchUrl),
      },
      webhooks: {
        configured: Boolean(
          webhookUrl?.startsWith("https://") &&
            webhookSecret &&
            webhookSecret.length >= 32,
        ),
        hostname: safeHostname(webhookUrl),
      },
      gleif: {
        configured: true,
        hostname: "api.gleif.org",
        note: "Öffentliche API, kein Schlüssel nötig",
      },
      overture: {
        configured: Boolean(overtureUrl),
        hostname: safeHostname(overtureUrl),
      },
      nominatim: {
        configured: !nominatimDisabled,
        hostname: safeHostname(nominatimUrl),
        disabled: nominatimDisabled,
        note: overtureUrl
          ? "Fallback wenn Overture fehlschlägt"
          : "Standard-Fallback für Orts-Matching",
      },
      match_auto: {
        configured: matchAuto,
        note: matchAuto
          ? "Nach Anreicherung LEI/Places anhängen (MATCH_AUTO)"
          : "Aus — nur manuell über POST /v1/match/*",
      },
      register: {
        configured: registerOn,
        hostname: safeHostname(registerUrl),
        disabled: !registerOn,
        note: registerOn
          ? "Lizenzierte/eigene Register-API"
          : "Kein freier Register-API — siehe docs/SOURCES-B2B.md",
      },
      bundesanzeiger: {
        configured: baOn,
        hostname: safeHostname(baUrl),
        disabled: !baOn,
        note: baOn
          ? "Env-Feed/API aktiv (Timeout/Size-Limits)"
          : "Stub — BUNDESANZEIGER_ENABLE=1 + URL nötig",
      },
      tender_link: {
        configured: true,
        note: "Lokale di.tenders-Treffer → tender_hits (kein Scrape)",
      },
    },
  };
}
