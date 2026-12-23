import type { DiscoveryProvider } from "./types.js";

const APPROVED_GREENHOUSE_HOSTS = new Set([
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
]);

export interface SafeUrlValidationResult {
  readonly allowed: boolean;
  readonly safeUrl: string | null;
  readonly reason: string | null;
}

/**
 * Validates a discovered posting URL against the registered source's provider,
 * board token, and posting identity. Never allows non-HTTPS, credentials,
 * unexpected ports, or unapproved hostnames.
 */
export function validateSafeDiscoveryListingUrl(
  rawUrl: string | null,
  source: {
    readonly provider: DiscoveryProvider;
    readonly boardToken: string;
    readonly externalPostingId: string;
  },
): SafeUrlValidationResult {
  if (!rawUrl || rawUrl.trim().length === 0) {
    return { allowed: false, safeUrl: null, reason: "missing_url" };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, safeUrl: null, reason: "invalid_url" };
  }

  if (parsed.protocol !== "https:") {
    return { allowed: false, safeUrl: null, reason: "non_https_url" };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return { allowed: false, safeUrl: null, reason: "embedded_credentials" };
  }

  if (parsed.port !== "") {
    return { allowed: false, safeUrl: null, reason: "unexpected_port" };
  }

  if (source.provider === "ashby") {
    if (parsed.hostname !== "jobs.ashbyhq.com") {
      return { allowed: false, safeUrl: null, reason: "unapproved_host" };
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(source.externalPostingId) ||
        parsed.pathname !== "/" + source.boardToken + "/" + source.externalPostingId) {
      return { allowed: false, safeUrl: null, reason: "unexpected_job_path" };
    }
    return { allowed: true, safeUrl: parsed.href, reason: null };
  }

  if (source.provider !== "greenhouse") {
    return { allowed: false, safeUrl: null, reason: "unsupported_provider" };
  }

  if (!APPROVED_GREENHOUSE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { allowed: false, safeUrl: null, reason: "unapproved_host" };
  }

  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
  if (
    segments.length !== 3 ||
    segments[0]?.toLowerCase() !== source.boardToken.toLowerCase() ||
    segments[1] !== "jobs" ||
    segments[2] !== source.externalPostingId
  ) {
    return { allowed: false, safeUrl: null, reason: "unexpected_job_path" };
  }

  return { allowed: true, safeUrl: parsed.toString(), reason: null };
}
