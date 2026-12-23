import type {
  ApplicationDetail,
  ApplicationListItem,
  ApplicationQueryParams,
  CompanyQueryParams,
  CompanySummary,
  CreateApplicationBody,
  CreateApplicationEventBody,
  CreateApplicationEventResponse,
  DataEnvelope,
  DiscoveryJobDetail,
  DiscoveryJobListItem,
  DiscoveryJobsQueryParams,
  DiscoveryOverviewData,
  HealthData,
  OpportunityDetail,
  OpportunityEvaluationHistoryItem,
  OpportunityListItem,
  OpportunityQueryParams,
  OverviewData,
  PaginatedEnvelope,
  SnapshotDetail,
} from "./types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasNumber(obj: Record<string, unknown>, key: string): boolean {
  return typeof obj[key] === "number" && Number.isFinite(obj[key]);
}

function parseErrorEnvelope(payload: unknown, status: number): ApiClientError {
  if (isRecord(payload) && isRecord(payload.error)) {
    const code =
      typeof payload.error.code === "string"
        ? payload.error.code
        : "REQUEST_FAILED";
    const message =
      typeof payload.error.message === "string"
        ? payload.error.message
        : `Request failed (${status})`;
    return new ApiClientError(status, code, message);
  }
  return new ApiClientError(
    status,
    "REQUEST_FAILED",
    `Request failed with status ${status}`,
  );
}

function assertDataEnvelope(payload: unknown, label: string): unknown {
  if (!isRecord(payload) || !("data" in payload)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      `Unexpected ${label} response format`,
    );
  }
  return payload.data;
}

function assertPaginatedEnvelope<T>(
  payload: unknown,
  label: string,
): PaginatedEnvelope<T> {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.data) ||
    !isRecord(payload.meta) ||
    !hasNumber(payload.meta, "page") ||
    !hasNumber(payload.meta, "pageSize") ||
    !hasNumber(payload.meta, "total") ||
    !hasNumber(payload.meta, "totalPages")
  ) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      `Unexpected ${label} response format`,
    );
  }
  return payload as unknown as PaginatedEnvelope<T>;
}

async function fetchJson(
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "GET",
      headers: { Accept: "application/json" },
      ...(signal ? { signal } : {}),
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Could not reach the local Shortlist API at 127.0.0.1:3001.",
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError(
      response.status,
      "INVALID_RESPONSE",
      "The API returned an unreadable response.",
    );
  }

  if (!response.ok) {
    throw parseErrorEnvelope(payload, response.status);
  }

  return payload;
}

async function postJson(path: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Could not reach the local Shortlist API at 127.0.0.1:3001.",
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError(
      response.status,
      "INVALID_RESPONSE",
      "The API returned an unreadable response.",
    );
  }

  if (!response.ok) {
    throw parseErrorEnvelope(payload, response.status);
  }

  return payload;
}

function buildQueryString(
  entries: ReadonlyArray<readonly [string, string | number | undefined]>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs.length > 0 ? `?${qs}` : "";
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthData> {
  const payload = await fetchJson("/api/health", signal);
  const data = assertDataEnvelope(payload, "health");
  if (!isRecord(data) || data.status !== "ok" || data.database !== "ok") {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected health response format",
    );
  }
  return data as unknown as DataEnvelope<HealthData>["data"];
}

export async function fetchOverview(
  signal?: AbortSignal,
): Promise<OverviewData> {
  const payload = await fetchJson("/api/overview", signal);
  const data = assertDataEnvelope(payload, "overview");
  if (
    !isRecord(data) ||
    !hasNumber(data, "totalOpportunities") ||
    !hasNumber(data, "shortlistedOpportunities") ||
    !hasNumber(data, "reviewOpportunities") ||
    !hasNumber(data, "totalApplications") ||
    !isRecord(data.applicationsByStatus)
  ) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected overview response format",
    );
  }
  return data as unknown as OverviewData;
}

export async function fetchOpportunities(
  params: OpportunityQueryParams = {},
  signal?: AbortSignal,
): Promise<PaginatedEnvelope<OpportunityListItem>> {
  const qs = buildQueryString([
    ["page", params.page],
    ["pageSize", params.pageSize],
    ["companyId", params.companyId],
    ["search", params.search],
    ["market", params.market],
    ["decision", params.decision],
    ["lifecycleStatus", params.lifecycleStatus],
    ["ppo", params.ppo],
    ["sort", params.sort],
  ]);
  const payload = await fetchJson(`/api/opportunities${qs}`, signal);
  return assertPaginatedEnvelope<OpportunityListItem>(
    payload,
    "opportunities",
  );
}

export async function fetchOpportunityDetail(
  id: number,
  signal?: AbortSignal,
): Promise<OpportunityDetail> {
  const payload = await fetchJson(`/api/opportunities/${id}`, signal);
  const data = assertDataEnvelope(payload, "opportunity detail");
  if (!isRecord(data) || !isRecord(data.company) || !isRecord(data.opportunity)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected opportunity detail response format",
    );
  }
  return data as unknown as OpportunityDetail;
}

export async function fetchOpportunitySnapshots(
  id: number,
  signal?: AbortSignal,
): Promise<readonly SnapshotDetail[]> {
  const payload = await fetchJson(`/api/opportunities/${id}/snapshots`, signal);
  const data = assertDataEnvelope(payload, "opportunity snapshots");
  if (!Array.isArray(data)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected opportunity snapshots response format",
    );
  }
  return data as readonly SnapshotDetail[];
}

export async function fetchOpportunityEvaluations(
  id: number,
  signal?: AbortSignal,
): Promise<readonly OpportunityEvaluationHistoryItem[]> {
  const payload = await fetchJson(
    `/api/opportunities/${id}/evaluations`,
    signal,
  );
  const data = assertDataEnvelope(payload, "opportunity evaluations");
  if (!Array.isArray(data)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected opportunity evaluations response format",
    );
  }
  return data as readonly OpportunityEvaluationHistoryItem[];
}

export async function fetchApplications(
  params: ApplicationQueryParams = {},
  signal?: AbortSignal,
): Promise<PaginatedEnvelope<ApplicationListItem>> {
  const qs = buildQueryString([
    ["page", params.page],
    ["pageSize", params.pageSize],
    ["status", params.status],
  ]);
  const payload = await fetchJson(`/api/applications${qs}`, signal);
  return assertPaginatedEnvelope<ApplicationListItem>(payload, "applications");
}

export async function fetchApplicationDetail(
  id: number,
  signal?: AbortSignal,
): Promise<ApplicationDetail> {
  const payload = await fetchJson(`/api/applications/${id}`, signal);
  const data = assertDataEnvelope(payload, "application detail");
  if (!isRecord(data) || !hasNumber(data, "id") || !Array.isArray(data.events)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected application detail response format",
    );
  }
  return data as unknown as ApplicationDetail;
}

export async function createApplication(
  body: CreateApplicationBody,
): Promise<ApplicationDetail> {
  const payload = await postJson("/api/applications", body);
  const data = assertDataEnvelope(payload, "create application");
  if (!isRecord(data) || !hasNumber(data, "id")) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected create application response format",
    );
  }
  return data as unknown as ApplicationDetail;
}

export async function createApplicationEvent(
  applicationId: number,
  body: CreateApplicationEventBody,
): Promise<CreateApplicationEventResponse> {
  const payload = await postJson(
    `/api/applications/${applicationId}/events`,
    body,
  );
  const data = assertDataEnvelope(payload, "application event");
  if (!isRecord(data) || !isRecord(data.application) || !isRecord(data.event)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected application event response format",
    );
  }
  return data as unknown as CreateApplicationEventResponse;
}

export async function fetchCompanies(
  params: CompanyQueryParams = {},
  signal?: AbortSignal,
): Promise<PaginatedEnvelope<CompanySummary>> {
  const qs = buildQueryString([
    ["page", params.page],
    ["pageSize", params.pageSize],
    ["search", params.search],
  ]);
  const payload = await fetchJson(`/api/companies${qs}`, signal);
  return assertPaginatedEnvelope<CompanySummary>(payload, "companies");
}

export async function fetchDiscoveryOverview(
  signal?: AbortSignal,
): Promise<DiscoveryOverviewData> {
  const payload = await fetchJson("/api/discovery/overview", signal);
  const data = assertDataEnvelope(payload, "discovery overview");
  if (!isRecord(data) || !hasNumber(data, "distinctPostings")) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected discovery overview response format",
    );
  }
  return data as unknown as DiscoveryOverviewData;
}

export async function fetchDiscoveryJobs(
  params: DiscoveryJobsQueryParams = {},
  signal?: AbortSignal,
): Promise<PaginatedEnvelope<DiscoveryJobListItem>> {
  const qs = buildQueryString([
    ["page", params.page],
    ["pageSize", params.pageSize],
    ["search", params.search],
    ["country", params.country],
    ["employmentType", params.employmentType],
    ["careerStage", params.careerStage],
    ["roleFamily", params.roleFamily],
    ["workMode", params.workMode],
    ["companyKey", params.companyKey],
    ["sort", params.sort],
  ]);
  const payload = await fetchJson(`/api/discovery/jobs${qs}`, signal);
  return assertPaginatedEnvelope<DiscoveryJobListItem>(
    payload,
    "discovery jobs",
  );
}

export async function fetchDiscoveryJobDetail(
  id: number,
  signal?: AbortSignal,
): Promise<DiscoveryJobDetail> {
  const payload = await fetchJson(`/api/discovery/jobs/${id}`, signal);
  const data = assertDataEnvelope(payload, "discovery job detail");
  if (!isRecord(data) || !hasNumber(data, "id") || !isRecord(data.company)) {
    throw new ApiClientError(
      502,
      "INVALID_RESPONSE",
      "Unexpected discovery job detail response format",
    );
  }
  return data as unknown as DiscoveryJobDetail;
}
