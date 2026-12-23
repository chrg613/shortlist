import type { DatabaseConnection } from "../../db/client.js";
import { NORMALIZER_VERSION } from "../../discovery/normalization/types.js";
import type {
  CareerStage,
  EmploymentType,
  LocationResolutionStatus,
  RoleFamily,
  RoleFamilyEvidence,
  Seniority,
  WorkMode,
} from "../../discovery/normalization/types.js";
import type { DiscoveryProvider } from "../../discovery/types.js";
import { validateSafeDiscoveryListingUrl } from "../../discovery/url.js";
import { ApiError } from "../errors.js";
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  buildPaginationMeta,
} from "../schemas.js";
import type {
  DiscoveryJobSort,
  DiscoveryJobsQuery,
  PaginationMeta,
} from "../schemas.js";

// Read existing rows until an offline normalization or refresh adds v5.
export const selectedVersion = `np.normalizer_version = COALESCE(
  (SELECT n.normalizer_version FROM normalized_postings n
   WHERE n.posting_version_id = cv.version_id AND n.normalizer_version IN (?, 'normalizer-v4', 'normalizer-v3') ORDER BY n.normalizer_version DESC LIMIT 1), 'normalizer-v2')`;
export const effectiveType = `CASE WHEN np.normalizer_version = 'normalizer-v2'
  AND np.career_stage = 'student' AND (lower(np.clean_title) LIKE '%intern%' OR np.clean_title LIKE '%インターン%')
  THEN 'internship' ELSE np.employment_type END`;

export const LATEST_VERSION_AND_NORM_CTES = `
  WITH latest_versions AS (
    SELECT
      id AS version_id,
      source_posting_id,
      version,
      captured_at,
      external_posting_id,
      internal_job_id,
      requisition_id,
      posting_url,
      title,
      location_text,
      description_html,
      departments_json,
      offices_json,
      metadata_json,
      ROW_NUMBER() OVER (
        PARTITION BY source_posting_id
        ORDER BY version DESC
      ) AS rn
    FROM posting_versions
  ),
  current_versions AS (
    SELECT * FROM latest_versions WHERE rn = 1
  )
`;

export function assertDiscoveryAvailable(
  conn: DatabaseConnection | null,
): DatabaseConnection {
  if (!conn) {
    throw new ApiError(
      503,
      "DISCOVERY_UNAVAILABLE",
      "Discovery database is not configured or unavailable",
    );
  }
  return conn;
}

function escapeLikePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function parseJsonStringArray(raw: string | null): string[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string")
    : [];
}

function incrementCount(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

export interface DiscoveryOverviewSource {
  readonly companyKey: string;
  readonly displayName: string;
  readonly provider: DiscoveryProvider;
  readonly boardToken: string;
  readonly officialDomain: string;
  readonly careersUrl: string;
  readonly mappingReviewedAt: string;
  readonly latestSuccessAt: string | null;
  readonly postingCount: number;
}

export interface DiscoveryOverviewData {
  readonly normalizerVersion: string;
  readonly activePostings:number;
  readonly failedSources:string[];
  readonly distinctPostings: number;
  readonly sources: readonly DiscoveryOverviewSource[];
  readonly latestSuccessAt: string | null;
  readonly internshipCount: number;
  readonly graduateCount: number;
  readonly countryDistribution: Readonly<Record<string, number>>;
  readonly employmentDistribution: Readonly<Record<string, number>>;
  readonly roleFamilyDistribution: Readonly<Record<string, number>>;
  readonly normalizationCoverage: {
    readonly totalPostings: number;
    readonly normalizedCount: number;
    readonly pendingCount: number;
  };
}

export function activePostingIds(conn:DatabaseConnection){
  const rows=conn.sqlite.prepare(`
    WITH recent AS (
      SELECT id,row_number() OVER(PARTITION BY source_id ORDER BY retrieved_at DESC,id DESC) AS position
      FROM discovery_runs WHERE status IN ('success','partial') AND retrieved_at>=? AND retrieved_at<=?
    )
    SELECT source_posting_id AS id FROM posting_observations JOIN recent ON recent.id=discovery_run_id WHERE position=1
  `).all(new Date(Date.now()-72*3600000).toISOString(),new Date().toISOString()) as {id:number}[];
  return new Set(rows.map(row=>row.id));
}

export function getDiscoveryOverview(
  discoveryConn: DatabaseConnection | null,
): DiscoveryOverviewData {
  const conn = assertDiscoveryAvailable(discoveryConn);

  const sourceRows = conn.sqlite
    .prepare(
      `
      SELECT
        ds.id,
        ds.company_key,
        ds.display_name,
        ds.provider,
        ds.board_token,
        ds.official_domain,
        ds.careers_url,
        ds.mapping_reviewed_at,
        COUNT(DISTINCT sp.id) AS posting_count,
        MAX(CASE WHEN dr.status IN ('success', 'partial') THEN dr.retrieved_at ELSE NULL END) AS latest_success_at
      FROM discovery_sources ds
      LEFT JOIN source_postings sp ON sp.source_id = ds.id
      LEFT JOIN discovery_runs dr ON dr.source_id = ds.id
      GROUP BY ds.id
      ORDER BY ds.display_name COLLATE NOCASE ASC, ds.id ASC
      `,
    )
    .all() as Array<{
    id: number;
    company_key: string;
    display_name: string;
    provider: DiscoveryProvider;
    board_token: string;
    official_domain: string;
    careers_url: string;
    mapping_reviewed_at: string;
    posting_count: number;
    latest_success_at: string | null;
  }>;

  const latestPostingRows = conn.sqlite
    .prepare(
      `
      ${LATEST_VERSION_AND_NORM_CTES}
      SELECT
        sp.id AS posting_id,
        np.id AS normalized_id,
        np.countries_json,
        ${effectiveType} AS employment_type,
        np.career_stage,
        np.role_families_json
      FROM source_postings sp
      INNER JOIN current_versions cv ON cv.source_posting_id = sp.id
      LEFT JOIN normalized_postings np
        ON np.posting_version_id = cv.version_id
       AND ${selectedVersion}
      `,
    )
    .all(NORMALIZER_VERSION) as Array<{
    posting_id: number;
    normalized_id: number | null;
    countries_json: string | null;
    employment_type: EmploymentType | null;
    career_stage: CareerStage | null;
    role_families_json: string | null;
  }>;

  const countryDistribution: Record<string, number> = {};
  const employmentDistribution: Record<string, number> = {};
  const roleFamilyDistribution: Record<string, number> = {};
  let normalizedCount = 0;
  let pendingCount = 0;
  let internshipCount = 0;
  let graduateCount = 0;

  for (const row of latestPostingRows) {
    if (row.normalized_id === null) {
      pendingCount += 1;
      continue;
    }
    normalizedCount += 1;

    const countries = parseJsonStringArray(row.countries_json);
    if (countries.length === 0) {
      incrementCount(countryDistribution, "UNKNOWN");
    } else {
      for (const c of countries) incrementCount(countryDistribution, c);
    }

    const empType = row.employment_type ?? "unknown";
    incrementCount(employmentDistribution, empType);
    if (empType === "internship") {
      internshipCount += 1;
    }
    if (row.career_stage === "graduate") {
      graduateCount += 1;
    }

    for (const family of parseJsonStringArray(row.role_families_json)) {
      incrementCount(roleFamilyDistribution, family);
    }
  }

  let latestSuccessAt: string | null = null;
  for (const s of sourceRows) {
    if (
      s.latest_success_at &&
      (!latestSuccessAt || s.latest_success_at > latestSuccessAt)
    ) {
      latestSuccessAt = s.latest_success_at;
    }
  }

  return {
    normalizerVersion: NORMALIZER_VERSION,
    activePostings:activePostingIds(conn).size,
    failedSources:[...new Set([...(conn.sqlite.prepare("select 1 from sqlite_master where name='beta_source_status'").get()
      ? (conn.sqlite.prepare("select company from beta_source_status where failed=1").all() as {company:string}[]).map(r=>r.company):[]),
      ...(conn.sqlite.prepare(`
      SELECT display_name FROM discovery_sources s WHERE
        (SELECT status FROM discovery_runs WHERE source_id=s.id ORDER BY retrieved_at DESC,id DESC LIMIT 1)
        IN ('partial','failed') ORDER BY display_name
    `).all() as {display_name:string}[]).map(r=>r.display_name)])],
    distinctPostings: latestPostingRows.length,
    sources: sourceRows.map((s) => ({
      companyKey: s.company_key,
      displayName: s.display_name,
      provider: s.provider,
      boardToken: s.board_token,
      officialDomain: s.official_domain,
      careersUrl: s.careers_url,
      mappingReviewedAt: s.mapping_reviewed_at,
      latestSuccessAt: s.latest_success_at,
      postingCount: Number(s.posting_count),
    })),
    latestSuccessAt,
    internshipCount,
    graduateCount,
    countryDistribution,
    employmentDistribution,
    roleFamilyDistribution,
    normalizationCoverage: {
      totalPostings: latestPostingRows.length,
      normalizedCount,
      pendingCount,
    },
  };
}

const DISCOVERY_SORT_SQL: Readonly<Record<DiscoveryJobSort, string>> = {
  published_desc:
    "COALESCE(sp.latest_published_at, sp.first_seen_at) DESC, sp.id ASC",
  published_asc:
    "COALESCE(sp.latest_published_at, sp.first_seen_at) ASC, sp.id ASC",
  first_seen_desc: "sp.first_seen_at DESC, sp.id ASC",
  first_seen_asc: "sp.first_seen_at ASC, sp.id ASC",
  last_changed_desc: "sp.last_content_changed_at DESC, sp.id ASC",
  title_asc: "COALESCE(np.clean_title, cv.title) COLLATE NOCASE ASC, sp.id ASC",
};

export interface DiscoveryJobListItem {
  readonly id: number;
  readonly companyKey: string;
  readonly companyName: string;
  readonly externalPostingId: string;
  readonly originalTitle: string;
  readonly normalizedTitle: string;
  readonly originalLocationText: string | null;
  readonly countries: readonly string[];
  readonly cities: readonly string[];
  readonly workMode: WorkMode;
  readonly employmentType: EmploymentType;
  readonly careerStage: CareerStage;
  readonly seniority: Seniority;
  readonly roleFamilies: readonly RoleFamily[];
  readonly publishedAt: string | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly lastContentChangedAt: string;
  readonly normalizationStatus: "normalized" | "pending";
}

export function listDiscoveryJobs(
  discoveryConn: DatabaseConnection | null,
  query: DiscoveryJobsQuery,
): { data: DiscoveryJobListItem[]; meta: PaginationMeta } {
  const conn = assertDiscoveryAvailable(discoveryConn);
  const page = query.page ?? DEFAULT_PAGE;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  const offset = (page - 1) * pageSize;

  const whereClauses: string[] = [];
  const params: Array<string | number> = [NORMALIZER_VERSION];

  if (query.search !== undefined) {
    const pattern = escapeLikePattern(query.search);
    whereClauses.push(
      "(ds.display_name LIKE ? ESCAPE '\\' OR cv.title LIKE ? ESCAPE '\\' OR COALESCE(np.clean_title, '') LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern);
  }
  if (query.companyKey !== undefined) {
    whereClauses.push("ds.company_key = ?");
    params.push(query.companyKey);
  }
  if (query.country !== undefined) {
    whereClauses.push(
      "np.id IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(np.countries_json) WHERE value = ?)",
    );
    params.push(query.country.toUpperCase());
  }
  if (query.employmentType !== undefined) {
    whereClauses.push(`np.id IS NOT NULL AND ${effectiveType} = ?`);
    params.push(query.employmentType);
  }
  if (query.careerStage !== undefined) {
    whereClauses.push("np.id IS NOT NULL AND np.career_stage = ?");
    params.push(query.careerStage);
  }
  if (query.workMode !== undefined) {
    whereClauses.push("np.id IS NOT NULL AND np.work_mode = ?");
    params.push(query.workMode);
  }
  if (query.roleFamily !== undefined) {
    whereClauses.push(
      "np.id IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(np.role_families_json) WHERE value = ?)",
    );
    params.push(query.roleFamily);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  const orderSql = DISCOVERY_SORT_SQL[query.sort ?? "published_desc"];

  const fromSql = `
    FROM source_postings sp
    INNER JOIN discovery_sources ds ON ds.id = sp.source_id
    INNER JOIN current_versions cv ON cv.source_posting_id = sp.id
    LEFT JOIN normalized_postings np
      ON np.posting_version_id = cv.version_id
     AND ${selectedVersion}
    ${whereSql}
  `;

  const totalRow = conn.sqlite
    .prepare(
      `
      ${LATEST_VERSION_AND_NORM_CTES}
      SELECT COUNT(*) AS total
      ${fromSql}
      `,
    )
    .get(...params) as { total: number };
  const total = Number(totalRow.total);

  const rows = conn.sqlite
    .prepare(
      `
      ${LATEST_VERSION_AND_NORM_CTES}
      SELECT
        sp.id,
        ds.company_key,
        ds.display_name,
        sp.external_posting_id,
        cv.title AS original_title,
        np.clean_title AS normalized_title,
        cv.location_text,
        np.countries_json,
        np.cities_json,
        np.work_mode,
        ${effectiveType} AS employment_type,
        np.career_stage,
        np.seniority,
        np.role_families_json,
        sp.latest_published_at,
        sp.first_seen_at,
        sp.last_seen_at,
        sp.last_content_changed_at,
        np.id AS normalized_id
      ${fromSql}
      ORDER BY ${orderSql}
      LIMIT ? OFFSET ?
      `,
    )
    .all(...params, pageSize, offset) as Array<{
    id: number;
    company_key: string;
    display_name: string;
    external_posting_id: string;
    original_title: string;
    normalized_title: string | null;
    location_text: string | null;
    countries_json: string | null;
    cities_json: string | null;
    work_mode: WorkMode | null;
    employment_type: EmploymentType | null;
    career_stage: CareerStage | null;
    seniority: Seniority | null;
    role_families_json: string | null;
    latest_published_at: string | null;
    first_seen_at: string;
    last_seen_at: string;
    last_content_changed_at: string;
    normalized_id: number | null;
  }>;

  return {
    data: rows.map((row) => ({
      id: row.id,
      companyKey: row.company_key,
      companyName: row.display_name,
      externalPostingId: row.external_posting_id,
      originalTitle: row.original_title,
      normalizedTitle: row.normalized_title ?? row.original_title,
      originalLocationText: row.location_text,
      countries: parseJsonStringArray(row.countries_json),
      cities: parseJsonStringArray(row.cities_json),
      workMode: row.work_mode ?? "unknown",
      employmentType: row.employment_type ?? "unknown",
      careerStage: row.career_stage ?? "unknown",
      seniority: row.seniority ?? "unknown",
      roleFamilies: parseJsonStringArray(row.role_families_json) as RoleFamily[],
      publishedAt: row.latest_published_at,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      lastContentChangedAt: row.last_content_changed_at,
      normalizationStatus: row.normalized_id !== null ? "normalized" : "pending",
    })),
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export interface DiscoveryJobDetail {
  readonly id: number;
  readonly externalPostingId: string;
  readonly internalJobId: string | null;
  readonly requisitionId: string | null;
  readonly latestVersion: number;
  readonly normalizationStatus: "normalized" | "pending";
  readonly company: {
    readonly companyKey: string;
    readonly displayName: string;
    readonly provider: DiscoveryProvider;
    readonly boardToken: string;
    readonly officialDomain: string;
    readonly careersUrl: string;
    readonly mappingProvenance: string;
    readonly mappingReviewedAt: string;
  };
  readonly originalTitle: string;
  readonly normalizedTitle: string;
  readonly cleanDescription: string | null;
  readonly detectedSections: readonly string[];
  readonly originalLocationText: string | null;
  readonly offices: readonly string[];
  readonly departments: readonly string[];
  readonly countries: readonly string[];
  readonly cities: readonly string[];
  readonly workMode: WorkMode;
  readonly locationResolutionStatus: LocationResolutionStatus;
  readonly employmentType: EmploymentType;
  readonly careerStage: CareerStage;
  readonly seniority: Seniority;
  readonly roleFamilies: readonly RoleFamily[];
  readonly roleFamilyEvidence: readonly RoleFamilyEvidence[];
  readonly publishedAt: string | null;
  readonly updatedAt: string | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly lastContentChangedAt: string;
  readonly retrievedAt: string;
  readonly postingUrl: string | null;
  readonly safeExternalUrl: string | null;
  readonly externalUrlBlockedReason: string | null;
  readonly warnings: readonly string[];
}

export function getDiscoveryJobDetail(
  discoveryConn: DatabaseConnection | null,
  postingId: number,
): DiscoveryJobDetail {
  const conn = assertDiscoveryAvailable(discoveryConn);

  const row = conn.sqlite
    .prepare(
      `
      ${LATEST_VERSION_AND_NORM_CTES}
      SELECT
        sp.id,
        sp.external_posting_id,
        sp.internal_job_id,
        sp.requisition_id,
        sp.first_seen_at,
        sp.last_seen_at,
        sp.latest_published_at,
        sp.latest_updated_at,
        sp.last_content_changed_at,
        ds.company_key,
        ds.display_name,
        ds.provider,
        ds.board_token,
        ds.official_domain,
        ds.careers_url,
        ds.mapping_provenance,
        ds.mapping_reviewed_at,
        cv.version AS latest_version,
        cv.captured_at AS retrieved_at,
        cv.posting_url,
        cv.title AS original_title,
        cv.location_text,
        cv.offices_json,
        cv.departments_json,
        np.id AS normalized_id,
        np.clean_title,
        np.clean_description,
        np.detected_sections_json,
        np.countries_json,
        np.cities_json,
        np.work_mode,
        np.location_resolution_status,
        ${effectiveType} AS employment_type,
        np.career_stage,
        np.seniority,
        np.role_families_json,
        np.evidence_json,
        np.warnings_json
      FROM source_postings sp
      INNER JOIN discovery_sources ds ON ds.id = sp.source_id
      INNER JOIN current_versions cv ON cv.source_posting_id = sp.id
      LEFT JOIN normalized_postings np
        ON np.posting_version_id = cv.version_id
       AND ${selectedVersion}
      WHERE sp.id = ?
      `,
    )
    .get(NORMALIZER_VERSION, postingId) as
    | {
        id: number;
        external_posting_id: string;
        internal_job_id: string | null;
        requisition_id: string | null;
        first_seen_at: string;
        last_seen_at: string;
        latest_published_at: string | null;
        latest_updated_at: string | null;
        last_content_changed_at: string;
        company_key: string;
        display_name: string;
        provider: DiscoveryProvider;
        board_token: string;
        official_domain: string;
        careers_url: string;
        mapping_provenance: string;
        mapping_reviewed_at: string;
        latest_version: number;
        retrieved_at: string;
        posting_url: string | null;
        original_title: string;
        location_text: string | null;
        offices_json: string;
        departments_json: string;
        normalized_id: number | null;
        clean_title: string | null;
        clean_description: string | null;
        detected_sections_json: string | null;
        countries_json: string | null;
        cities_json: string | null;
        work_mode: WorkMode | null;
        location_resolution_status: LocationResolutionStatus | null;
        employment_type: EmploymentType | null;
        career_stage: CareerStage | null;
        seniority: Seniority | null;
        role_families_json: string | null;
        evidence_json: string | null;
        warnings_json: string | null;
      }
    | undefined;

  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Discovered posting not found");
  }

  let roleFamilyEvidence: RoleFamilyEvidence[] = [];
  if (row.evidence_json) {
    const parsedEvidence: unknown = JSON.parse(row.evidence_json);
    if (
      typeof parsedEvidence === "object" &&
      parsedEvidence !== null &&
      "roleFamilies" in parsedEvidence &&
      Array.isArray((parsedEvidence as { roleFamilies?: unknown }).roleFamilies)
    ) {
      roleFamilyEvidence = (
        parsedEvidence as { roleFamilies: RoleFamilyEvidence[] }
      ).roleFamilies;
    }
  }

  const urlCheck = validateSafeDiscoveryListingUrl(row.posting_url, {
    provider: row.provider,
    boardToken: row.board_token,
    externalPostingId: row.external_posting_id,
  });

  return {
    id: row.id,
    externalPostingId: row.external_posting_id,
    internalJobId: row.internal_job_id,
    requisitionId: row.requisition_id,
    latestVersion: row.latest_version,
    normalizationStatus: row.normalized_id !== null ? "normalized" : "pending",
    company: {
      companyKey: row.company_key,
      displayName: row.display_name,
      provider: row.provider,
      boardToken: row.board_token,
      officialDomain: row.official_domain,
      careersUrl: row.careers_url,
      mappingProvenance: row.mapping_provenance,
      mappingReviewedAt: row.mapping_reviewed_at,
    },
    originalTitle: row.original_title,
    normalizedTitle: row.clean_title ?? row.original_title,
    cleanDescription: row.clean_description,
    detectedSections: parseJsonStringArray(row.detected_sections_json),
    originalLocationText: row.location_text,
    offices: parseJsonStringArray(row.offices_json),
    departments: parseJsonStringArray(row.departments_json),
    countries: parseJsonStringArray(row.countries_json),
    cities: parseJsonStringArray(row.cities_json),
    workMode: row.work_mode ?? "unknown",
    locationResolutionStatus: row.location_resolution_status ?? "unknown",
    employmentType: row.employment_type ?? "unknown",
    careerStage: row.career_stage ?? "unknown",
    seniority: row.seniority ?? "unknown",
    roleFamilies: parseJsonStringArray(row.role_families_json) as RoleFamily[],
    roleFamilyEvidence,
    publishedAt: row.latest_published_at,
    updatedAt: row.latest_updated_at,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    lastContentChangedAt: row.last_content_changed_at,
    retrievedAt: row.retrieved_at,
    postingUrl: row.posting_url,
    safeExternalUrl: urlCheck.safeUrl,
    externalUrlBlockedReason: urlCheck.reason,
    warnings: parseJsonStringArray(row.warnings_json),
  };
}
