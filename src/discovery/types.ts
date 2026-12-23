export type DiscoveryProvider = "greenhouse" | "ashby";

export interface DiscoveredOpportunity {
  readonly provider: DiscoveryProvider;
  readonly companyKey: string;
  readonly boardToken: string;
  readonly externalPostingId: string;
  readonly internalJobId: string | null;
  readonly requisitionId: string | null;
  readonly title: string;
  readonly locationText: string | null;
  readonly postingUrl: string | null;
  readonly descriptionHtml: string | null;
  readonly departments: readonly string[];
  readonly offices: readonly string[];
  readonly publishedAt: string | null;
  readonly updatedAt: string | null;
  readonly retrievedAt: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export type DiscoveryErrorCode =
  | "INVALID_TOKEN"
  | "HTTP_ERROR"
  | "REDIRECT_REJECTED"
  | "TIMEOUT"
  | "RESPONSE_TOO_LARGE"
  | "MALFORMED_RESPONSE"
  | "NETWORK_ERROR";

export interface DiscoveryError {
  readonly code: DiscoveryErrorCode;
  readonly message: string;
  readonly statusCode: number | null;
  readonly retryable: boolean;
}

export interface RejectedRecord {
  readonly index: number;
  readonly reasons: readonly string[];
}

export interface DiscoverySuccessResult {
  readonly ok: true;
  readonly provider: DiscoveryProvider;
  readonly companyKey: string;
  readonly displayName: string;
  readonly boardToken: string;
  readonly retrievedAt: string;
  readonly durationMs: number;
  readonly totalReturned: number;
  readonly validCount: number;
  readonly rejectedCount: number;
  readonly rejectedRecords: readonly RejectedRecord[];
  readonly opportunities: readonly DiscoveredOpportunity[];
}

export interface DiscoveryFailureResult {
  readonly ok: false;
  readonly provider: DiscoveryProvider;
  readonly companyKey: string;
  readonly displayName: string;
  readonly boardToken: string;
  readonly retrievedAt: string;
  readonly durationMs: number;
  readonly error: DiscoveryError;
}

export type DiscoveryResult = DiscoverySuccessResult | DiscoveryFailureResult;

export interface DiscoverySourceDescriptor {
  readonly companyKey: string;
  readonly displayName: string;
  readonly provider: DiscoveryProvider;
  readonly boardToken: string;
}

export interface DiscoveryConnector {
  readonly provider: DiscoveryProvider;
  listOpportunities(
    source: DiscoverySourceDescriptor,
  ): Promise<DiscoveryResult>;
}

export interface FetchLikeResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init?: RequestInit,
) => Promise<FetchLikeResponse>;
