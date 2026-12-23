import type {
  DiscoveredOpportunity,
  DiscoveryConnector,
  DiscoveryError,
  DiscoveryResult,
  DiscoverySourceDescriptor,
  FetchLike,
  FetchLikeResponse,
  RejectedRecord,
} from "../types.js";

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_RETRY_DELAY_MS = 1_000;
export const MAX_RETRY_AFTER_MS = 30_000;

export interface ConnectorOptions {
  readonly fetchFn?: FetchLike;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly maxRetries?: number;
  readonly baseRetryDelayMs?: number;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly nowFn?: () => Date;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
    }
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    return Math.min(Math.max(0, delta), MAX_RETRY_AFTER_MS);
  }
  return null;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

export abstract class BoardConnector implements DiscoveryConnector {
  abstract readonly provider: DiscoverySourceDescriptor["provider"];
  protected abstract buildUrl(token: string): string;
  protected abstract parse(body: string, source: DiscoverySourceDescriptor, retrievedAt: string):
    | { ok: true; totalReturned: number; opportunities: readonly DiscoveredOpportunity[]; rejectedRecords: readonly RejectedRecord[] }
    | { ok: false; error: DiscoveryError };

  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly maxRetries: number;
  private readonly baseRetryDelayMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowFn: () => Date;

  constructor(options: ConnectorOptions = {}) {
    this.fetchFn =
      options.fetchFn ??
      ((url: string, init?: RequestInit) =>
        fetch(url, init) as Promise<FetchLikeResponse>);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxResponseBytes =
      options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.nowFn = options.nowFn ?? (() => new Date());
  }

  async listOpportunities(
    source: DiscoverySourceDescriptor,
  ): Promise<DiscoveryResult> {
    const startMs = Date.now();
    const retrievedAt = this.nowFn().toISOString();

    let url: string;
    try {
      url = this.buildUrl(source.boardToken);
    } catch {
      return {
        ok: false,
        provider: this.provider,
        companyKey: source.companyKey,
        displayName: source.displayName,
        boardToken: source.boardToken,
        retrievedAt,
        durationMs: Date.now() - startMs,
        error: {
          code: "INVALID_TOKEN",
          message: "Board token must be a simple identifier (no URLs or paths)",
          statusCode: null,
          retryable: false,
        },
      };
    }

    let lastError: DiscoveryError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchFn(url, {
          method: "GET",
          redirect: "manual",
          headers: {
            Accept: "application/json",
            "User-Agent": "Shortlist-Discovery/0.1 (read-only)",
          },
          signal: controller.signal,
        });

        // Reject any redirect rather than following untrusted locations.
        if (response.status >= 300 && response.status < 400) {
          return {
            ok: false,
            provider: this.provider,
            companyKey: source.companyKey,
            displayName: source.displayName,
            boardToken: source.boardToken,
            retrievedAt,
            durationMs: Date.now() - startMs,
            error: {
              code: "REDIRECT_REJECTED",
              message: `Unexpected redirect response (HTTP ${response.status})`,
              statusCode: response.status,
              retryable: false,
            },
          };
        }

        if (!response.ok) {
          const retryable = isRetryableHttpStatus(response.status);
          lastError = {
            code: "HTTP_ERROR",
            message: `${this.provider} API returned HTTP ${response.status}`,
            statusCode: response.status,
            retryable,
          };

          if (retryable && attempt < this.maxRetries) {
            const retryAfter = parseRetryAfterMs(
              response.headers.get("retry-after"),
            );
            const delayMs =
              retryAfter ?? this.baseRetryDelayMs * Math.pow(2, attempt);
            await this.sleepFn(delayMs);
            continue;
          }

          return {
            ok: false,
            provider: this.provider,
            companyKey: source.companyKey,
            displayName: source.displayName,
            boardToken: source.boardToken,
            retrievedAt,
            durationMs: Date.now() - startMs,
            error: lastError,
          };
        }

        const contentLengthHeader = response.headers.get("content-length");
        if (contentLengthHeader && /^\d+$/.test(contentLengthHeader.trim())) {
          if (Number(contentLengthHeader.trim()) > this.maxResponseBytes) {
            return {
              ok: false,
              provider: this.provider,
              companyKey: source.companyKey,
              displayName: source.displayName,
              boardToken: source.boardToken,
              retrievedAt,
              durationMs: Date.now() - startMs,
              error: {
                code: "RESPONSE_TOO_LARGE",
                message: `Response exceeded ${this.maxResponseBytes} byte limit`,
                statusCode: response.status,
                retryable: false,
              },
            };
          }
        }

        const bodyText = await response.text();
        if (Buffer.byteLength(bodyText, "utf8") > this.maxResponseBytes) {
          return {
            ok: false,
            provider: this.provider,
            companyKey: source.companyKey,
            displayName: source.displayName,
            boardToken: source.boardToken,
            retrievedAt,
            durationMs: Date.now() - startMs,
            error: {
              code: "RESPONSE_TOO_LARGE",
              message: `Response exceeded ${this.maxResponseBytes} byte limit`,
              statusCode: response.status,
              retryable: false,
            },
          };
        }

        const parsed = this.parse(
          bodyText,
          source,
          retrievedAt,
        );
        if (!parsed.ok) {
          return {
            ok: false,
            provider: this.provider,
            companyKey: source.companyKey,
            displayName: source.displayName,
            boardToken: source.boardToken,
            retrievedAt,
            durationMs: Date.now() - startMs,
            error: parsed.error,
          };
        }

        return {
          ok: true,
          provider: this.provider,
          companyKey: source.companyKey,
          displayName: source.displayName,
          boardToken: source.boardToken,
          retrievedAt,
          durationMs: Date.now() - startMs,
          totalReturned: parsed.totalReturned,
          validCount: parsed.opportunities.length,
          rejectedCount: parsed.rejectedRecords.length,
          rejectedRecords: parsed.rejectedRecords,
          opportunities: parsed.opportunities,
        };
      } catch (err: unknown) {
        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.name === "TimeoutError");

        lastError = isAbort
          ? {
              code: "TIMEOUT",
              message: `Request timed out after ${this.timeoutMs}ms`,
              statusCode: null,
              retryable: true,
            }
          : {
              code: "NETWORK_ERROR",
              message:
                err instanceof Error ? err.message : "Network request failed",
              statusCode: null,
              retryable: true,
            };

        if (attempt < this.maxRetries) {
          await this.sleepFn(this.baseRetryDelayMs * Math.pow(2, attempt));
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      ok: false,
      provider: this.provider,
      companyKey: source.companyKey,
      displayName: source.displayName,
      boardToken: source.boardToken,
      retrievedAt,
      durationMs: Date.now() - startMs,
      error: lastError ?? {
        code: "NETWORK_ERROR",
        message: "Unknown discovery failure",
        statusCode: null,
        retryable: false,
      },
    };
  }
}
