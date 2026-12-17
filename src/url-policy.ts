/**
 * Shared HTTPS / public-host policy for outbound research URLs.
 * Used by static fetch, Crawl4AI handoff, ChangeDetection watches, and llm-config.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ip from "ipaddr.js";

/** Special-use / internal host suffixes — never crawl or watch these. */
const BLOCKED_HOST_SUFFIXES = [
  ".local",
  ".internal",
  ".localhost",
  ".lan",
  ".home",
  ".corp",
  ".private",
  ".intranet",
  ".localdomain",
  ".test", // RFC 2606 special-use (lab fixtures use .example instead)
] as const;

export function publicIP(address: string) {
  return ip.process(address).range() === "unicast";
}

function hostnameBlocked(host: string) {
  const h = host.toLowerCase();
  if (isIP(h)) return true;
  if (h.split(".").includes("localhost")) return true;
  if (
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(
      h,
    ) ||
    !/\.[a-z]{2,}$/.test(h)
  )
    return true;
  return BLOCKED_HOST_SUFFIXES.some(
    (s) => h === s.slice(1) || h.endsWith(s),
  );
}

/**
 * Static HTTPS+public-hostname gate for outbound research URLs.
 * Rejects credentials, ports, IP literals, and special-use TLDs (.local, .internal, …).
 * Callers that open sockets must also await assertPublicTarget() (DNS → public unicast).
 */
export function allowed(url: URL) {
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    !hostnameBlocked(url.hostname)
  );
}

/**
 * DNS + unicast check after allowed(). Use before any egress (static fetch,
 * Crawl4AI handoff, ChangeDetection watch create, runtime AI_URL).
 */
async function resolvePublicIps(hostname: string) {
  // Test-only stub (never set in production). Lets unit tests avoid real DNS.
  const stub = process.env.DI_SSRF_DNS_STUB?.trim();
  if (stub) {
    if (!publicIP(stub)) throw Error("address rejected");
    return [{ address: stub, family: stub.includes(":") ? 6 : 4 }];
  }
  try {
    return await lookup(hostname, { all: true });
  } catch {
    throw Error("address rejected");
  }
}

export async function assertPublicTarget(url: URL) {
  if (!allowed(url)) throw Error("invalid URL");
  const ips = await resolvePublicIps(url.hostname);
  if (!ips.length || ips.some((i) => !publicIP(i.address)))
    throw Error("address rejected");
  return ips;
}

/**
 * Runtime LLM BYOK endpoint: HTTPS + public hostname (ports allowed for
 * OpenAI-compatible hosts). Fail-closed for private/link-local DNS.
 */
export async function assertLlmEndpoint(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("invalid URL");
  if (hostnameBlocked(url.hostname)) throw Error("invalid URL");
  const ips = await resolvePublicIps(url.hostname);
  if (!ips.length || ips.some((i) => !publicIP(i.address)))
    throw Error("address rejected");
  return ips;
}
