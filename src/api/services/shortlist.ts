import type { DatabaseConnection } from "../../db/client.js";
import {
  getLatestSnapshot,
  parseSnapshotPayload,
  recordApplication,
} from "../../db/repositories/index.js";
import {
  APPLICATION_STATUSES,
  applicationEvents,
  applications,
  companies,
  opportunities,
} from "../../db/schema.js";
import type {
  ApplicationEventRow,
  ApplicationRow,
  ApplicationStatus,
  LifecycleStatus,
  VerificationStatus,
} from "../../db/schema.js";
import type { Job, Pay, Ppo, Risk, Source } from "../../schemas.js";
import type { Decision } from "../../triage.js";
import {
  ALLOWED_APPLICATION_TRANSITIONS,
  ApiError,
  canTransitionApplicationStatus,
  isSqliteConstraintError,
} from "../errors.js";
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  buildPaginationMeta,
} from "../schemas.js";
import type {
  ApplicationsQuery,
  CreateApplicationBody,
  CreateApplicationEventBody,
  OpportunitiesQuery,
  OpportunitySort,
  PaginationMeta,
} from "../schemas.js";
import { eq } from "drizzle-orm";

const CURRENT_SNAPSHOT_AND_EVAL_CTES = `
  WITH latest_snapshots AS (
    SELECT
      id AS snapshot_id,
      opportunity_id,
      version,
      payload_json,
      content_hash,
      captured_at,
      ROW_NUMBER() OVER (
        PARTITION BY opportunity_id
        ORDER BY version DESC
      ) AS rn
    FROM job_snapshots
  ),
  current_snapshots AS (
    SELECT * FROM latest_snapshots WHERE rn = 1
  ),
  latest_evaluations AS (
    SELECT
      id AS evaluation_id,
      snapshot_id,
      decision,
      reasons_json,
      questions_json,
      matches_json,
      gaps_json,
      policy_version,
      profile_version,
      evaluated_at,
      ROW_NUMBER() OVER (
        PARTITION BY snapshot_id
        ORDER BY evaluated_at DESC, id DESC
      ) AS rn
    FROM evaluations
  ),
  current_evaluations AS (
    SELECT * FROM latest_evaluations WHERE rn = 1
  )
`;

const EFFECTIVE_DECISION_EXPR = `
  CASE
    WHEN ce.decision = 'BLOCK' THEN 'BLOCK'
    WHEN a.id IS NOT NULL THEN 'ALREADY_APPLIED'
    WHEN ce.decision IS NULL THEN 'UNEVALUATED'
    ELSE ce.decision
  END
`;

function escapeLikePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function parseJsonArray(raw: string): string[] {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string")
    : [];
}

function parseJsonMatches(raw: string): Record<string, string[]> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (Array.isArray(value)) {
      out[key] = value.filter(
        (item): item is string => typeof item === "string",
      );
    }
  }
  return out;
}

export interface HealthData {
  readonly status: "ok";
  readonly database: "ok";
}

export function getHealth(conn: DatabaseConnection): HealthData {
  const row = conn.sqlite.prepare("SELECT 1 AS ok").get() as
    | { ok: number }
    | undefined;
  if (!row || row.ok !== 1) {
    throw new ApiError(500, "INTERNAL_ERROR", "Database health check failed");
  }
  return { status: "ok", database: "ok" };
}

export interface OverviewData {
  readonly totalCompanies: number;
  readonly totalOpportunities: number;
  readonly activeOpportunities: number;
  readonly shortlistedOpportunities: number;
  readonly reviewOpportunities: number;
  readonly blockedOpportunities: number;
  readonly skippedOpportunities: number;
  readonly duplicateOpportunities: number;
  readonly alreadyAppliedOpportunities: number;
  readonly unevaluatedOpportunities: number;
  readonly totalApplications: number;
  readonly applicationsByStatus: Readonly<Record<ApplicationStatus, number>>;
}

export function getOverview(conn: DatabaseConnection): OverviewData {
  const totalCompaniesRow = conn.sqlite
    .prepare("SELECT COUNT(*) AS total FROM companies")
    .get() as { total: number };

  const oppSummary = conn.sqlite
    .prepare(
      `
      ${CURRENT_SNAPSHOT_AND_EVAL_CTES}
      SELECT
        COUNT(*) AS total_opportunities,
        SUM(CASE WHEN o.lifecycle_status = 'active' THEN 1 ELSE 0 END) AS active_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'SHORTLIST' AND o.lifecycle_status != 'closed' THEN 1 ELSE 0 END) AS shortlisted_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'REVIEW' THEN 1 ELSE 0 END) AS review_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'BLOCK' THEN 1 ELSE 0 END) AS blocked_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'SKIP' THEN 1 ELSE 0 END) AS skipped_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'DUPLICATE' THEN 1 ELSE 0 END) AS duplicate_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'ALREADY_APPLIED' THEN 1 ELSE 0 END) AS already_applied_opportunities,
        SUM(CASE WHEN (${EFFECTIVE_DECISION_EXPR}) = 'UNEVALUATED' THEN 1 ELSE 0 END) AS unevaluated_opportunities
      FROM opportunities o
      LEFT JOIN current_snapshots cs ON cs.opportunity_id = o.id
      LEFT JOIN current_evaluations ce ON ce.snapshot_id = cs.snapshot_id
      LEFT JOIN applications a ON a.opportunity_id = o.id
      `,
    )
    .get() as {
    total_opportunities: number;
    active_opportunities: number | null;
    shortlisted_opportunities: number | null;
    review_opportunities: number | null;
    blocked_opportunities: number | null;
    skipped_opportunities: number | null;
    duplicate_opportunities: number | null;
    already_applied_opportunities: number | null;
    unevaluated_opportunities: number | null;
  };

  const appStatusRows = conn.sqlite
    .prepare(
      "SELECT status, COUNT(*) AS total FROM applications GROUP BY status",
    )
    .all() as Array<{ status: ApplicationStatus; total: number }>;

  const applicationsByStatus: Record<ApplicationStatus, number> = {
    submitted: 0,
    assessment: 0,
    interview: 0,
    rejected: 0,
    offer: 0,
    withdrawn: 0,
  };
  let totalApplications = 0;
  for (const row of appStatusRows) {
    if (APPLICATION_STATUSES.includes(row.status)) {
      applicationsByStatus[row.status] = Number(row.total);
      totalApplications += Number(row.total);
    }
  }

  return {
    totalCompanies: Number(totalCompaniesRow.total),
    totalOpportunities: Number(oppSummary.total_opportunities),
    activeOpportunities: Number(oppSummary.active_opportunities ?? 0),
    shortlistedOpportunities: Number(oppSummary.shortlisted_opportunities ?? 0),
    reviewOpportunities: Number(oppSummary.review_opportunities ?? 0),
    blockedOpportunities: Number(oppSummary.blocked_opportunities ?? 0),
    skippedOpportunities: Number(oppSummary.skipped_opportunities ?? 0),
    duplicateOpportunities: Number(oppSummary.duplicate_opportunities ?? 0),
    alreadyAppliedOpportunities: Number(
      oppSummary.already_applied_opportunities ?? 0,
    ),
    unevaluatedOpportunities: Number(oppSummary.unevaluated_opportunities ?? 0),
    totalApplications,
    applicationsByStatus,
  };
}

export interface CompanySummary {
  readonly id: number;
  readonly displayName: string;
  readonly normalizedName: string;
  readonly officialDomain: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly opportunityCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function listCompanies(
  conn: DatabaseConnection,
  page: number = DEFAULT_PAGE,
  pageSize: number = DEFAULT_PAGE_SIZE,
  search?: string,
): { data: CompanySummary[]; meta: PaginationMeta } {
  const whereSql =
    search !== undefined
      ? "WHERE c.display_name LIKE ? ESCAPE '\\' OR COALESCE(c.official_domain, '') LIKE ? ESCAPE '\\'"
      : "";
  const searchParams: string[] =
    search !== undefined
      ? [escapeLikePattern(search), escapeLikePattern(search)]
      : [];

  const totalRow = conn.sqlite
    .prepare(`SELECT COUNT(*) AS total FROM companies c ${whereSql}`)
    .get(...searchParams) as { total: number };
  const total = Number(totalRow.total);
  const offset = (page - 1) * pageSize;

  const rows = conn.sqlite
    .prepare(
      `
      SELECT
        c.id,
        c.display_name,
        c.normalized_name,
        c.official_domain,
        c.verification_status,
        c.created_at,
        c.updated_at,
        COUNT(o.id) AS opportunity_count
      FROM companies c
      LEFT JOIN opportunities o ON o.company_id = c.id
      ${whereSql}
      GROUP BY c.id
      ORDER BY c.display_name COLLATE NOCASE ASC, c.id ASC
      LIMIT ? OFFSET ?
      `,
    )
    .all(...searchParams, pageSize, offset) as Array<{
    id: number;
    display_name: string;
    normalized_name: string;
    official_domain: string | null;
    verification_status: VerificationStatus;
    created_at: string;
    updated_at: string;
    opportunity_count: number;
  }>;

  return {
    data: rows.map((row) => ({
      id: row.id,
      displayName: row.display_name,
      normalizedName: row.normalized_name,
      officialDomain: row.official_domain,
      verificationStatus: row.verification_status,
      opportunityCount: Number(row.opportunity_count),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

const OPPORTUNITY_SORT_SQL: Readonly<Record<OpportunitySort, string>> = {
  id_asc: "o.id ASC",
  id_desc: "o.id DESC",
  last_seen_desc: "o.last_seen_at DESC, o.id ASC",
  last_seen_asc: "o.last_seen_at ASC, o.id ASC",
  employer_asc: "c.display_name COLLATE NOCASE ASC, o.id ASC",
  title_asc:
    "COALESCE(json_extract(cs.payload_json, '$.title'), '') COLLATE NOCASE ASC, o.id ASC",
  decision_asc: `
    CASE (${EFFECTIVE_DECISION_EXPR})
      WHEN 'SHORTLIST' THEN 1
      WHEN 'REVIEW' THEN 2
      WHEN 'ALREADY_APPLIED' THEN 3
      WHEN 'UNEVALUATED' THEN 4
      WHEN 'SKIP' THEN 5
      WHEN 'DUPLICATE' THEN 6
      WHEN 'BLOCK' THEN 7
      ELSE 8
    END ASC,
    o.id ASC
  `,
};

export interface EvaluationSummary {
  readonly id: number;
  readonly snapshotId: number;
  readonly decision: Decision;
  readonly reasons: readonly string[];
  readonly questions: readonly string[];
  readonly matches: Readonly<Record<string, readonly string[]>>;
  readonly gaps: readonly string[];
  readonly policyVersion: string;
  readonly profileVersion: string | null;
  readonly evaluatedAt: string;
}

export interface OpportunityListItem {
  readonly id: number;
  readonly companyId: number;
  readonly employer: string;
  readonly requisition: string;
  readonly sourceUrl: string | null;
  readonly lifecycleStatus: LifecycleStatus;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly title: string | null;
  readonly market: string | null;
  readonly year: number | null;
  readonly source: Source | null;
  readonly risk: Risk | null;
  readonly ppo: Ppo | null;
  readonly pay: Pay | null;
  readonly amountInr: number | null;
  readonly latestSnapshotVersion: number | null;
  readonly decision: Decision | null;
  readonly effectiveDecision: Decision | "UNEVALUATED";
  readonly reasons: readonly string[];
  readonly questions: readonly string[];
  readonly applicationId: number | null;
  readonly applicationStatus: ApplicationStatus | null;
}

export function listOpportunities(
  conn: DatabaseConnection,
  query: OpportunitiesQuery,
): { data: OpportunityListItem[]; meta: PaginationMeta } {
  const page = query.page ?? DEFAULT_PAGE;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  const offset = (page - 1) * pageSize;

  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (query.companyId !== undefined) {
    whereClauses.push("o.company_id = ?");
    params.push(query.companyId);
  }
  if (query.search !== undefined) {
    const pattern = escapeLikePattern(query.search);
    whereClauses.push(
      "(c.display_name LIKE ? ESCAPE '\\' OR COALESCE(json_extract(cs.payload_json, '$.title'), '') LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern);
  }
  if (query.market !== undefined) {
    whereClauses.push(
      "UPPER(COALESCE(json_extract(cs.payload_json, '$.market'), '')) = ?",
    );
    params.push(query.market.toUpperCase());
  }
  if (query.decision !== undefined) {
    whereClauses.push(`(${EFFECTIVE_DECISION_EXPR}) = ?`);
    params.push(query.decision);
    if (query.decision === "SHORTLIST") {
      // Explicitly closed roles must never appear as actionable recommendations.
      whereClauses.push("o.lifecycle_status != 'closed'");
    }
  }
  if (query.lifecycleStatus !== undefined) {
    whereClauses.push("o.lifecycle_status = ?");
    params.push(query.lifecycleStatus);
  }
  if (query.ppo !== undefined) {
    whereClauses.push("json_extract(cs.payload_json, '$.ppo') = ?");
    params.push(query.ppo);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  const orderSql = OPPORTUNITY_SORT_SQL[query.sort ?? "decision_asc"];

  const fromSql = `
    FROM opportunities o
    INNER JOIN companies c ON c.id = o.company_id
    LEFT JOIN current_snapshots cs ON cs.opportunity_id = o.id
    LEFT JOIN current_evaluations ce ON ce.snapshot_id = cs.snapshot_id
    LEFT JOIN applications a ON a.opportunity_id = o.id
    ${whereSql}
  `;

  const totalRow = conn.sqlite
    .prepare(
      `
      ${CURRENT_SNAPSHOT_AND_EVAL_CTES}
      SELECT COUNT(*) AS total
      ${fromSql}
      `,
    )
    .get(...params) as { total: number };
  const total = Number(totalRow.total);

  const rows = conn.sqlite
    .prepare(
      `
      ${CURRENT_SNAPSHOT_AND_EVAL_CTES}
      SELECT
        o.id,
        o.company_id,
        c.display_name AS employer,
        o.requisition,
        o.source_url,
        o.lifecycle_status,
        o.first_seen_at,
        o.last_seen_at,
        json_extract(cs.payload_json, '$.title') AS title,
        json_extract(cs.payload_json, '$.market') AS market,
        json_extract(cs.payload_json, '$.year') AS year,
        json_extract(cs.payload_json, '$.source') AS source,
        json_extract(cs.payload_json, '$.risk') AS risk,
        json_extract(cs.payload_json, '$.ppo') AS ppo,
        json_extract(cs.payload_json, '$.pay') AS pay,
        json_extract(cs.payload_json, '$.amount_inr') AS amount_inr,
        cs.version AS latest_snapshot_version,
        ce.decision AS decision,
        (${EFFECTIVE_DECISION_EXPR}) AS effective_decision,
        ce.reasons_json AS reasons_json,
        ce.questions_json AS questions_json,
        a.id AS application_id,
        a.status AS application_status
      ${fromSql}
      ORDER BY ${orderSql}
      LIMIT ? OFFSET ?
      `,
    )
    .all(...params, pageSize, offset) as Array<{
    id: number;
    company_id: number;
    employer: string;
    requisition: string;
    source_url: string | null;
    lifecycle_status: LifecycleStatus;
    first_seen_at: string;
    last_seen_at: string;
    title: string | null;
    market: string | null;
    year: number | null;
    source: Source | null;
    risk: Risk | null;
    ppo: Ppo | null;
    pay: Pay | null;
    amount_inr: number | null;
    latest_snapshot_version: number | null;
    decision: Decision | null;
    effective_decision: Decision | "UNEVALUATED";
    reasons_json: string | null;
    questions_json: string | null;
    application_id: number | null;
    application_status: ApplicationStatus | null;
  }>;

  return {
    data: rows.map((row) => ({
      id: row.id,
      companyId: row.company_id,
      employer: row.employer,
      requisition: row.requisition,
      sourceUrl: row.source_url,
      lifecycleStatus: row.lifecycle_status,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      title: row.title,
      market: row.market,
      year: row.year,
      source: row.source,
      risk: row.risk,
      ppo: row.ppo,
      pay: row.pay,
      amountInr: row.amount_inr,
      latestSnapshotVersion: row.latest_snapshot_version,
      decision: row.decision,
      effectiveDecision: row.effective_decision,
      reasons: row.reasons_json ? parseJsonArray(row.reasons_json) : [],
      questions: row.questions_json ? parseJsonArray(row.questions_json) : [],
      applicationId: row.application_id,
      applicationStatus: row.application_status,
    })),
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export interface SnapshotDetail {
  readonly id: number;
  readonly opportunityId: number;
  readonly version: number;
  readonly contentHash: string;
  readonly capturedAt: string;
  readonly payload: Job;
}

export interface OpportunityDetail {
  readonly company: {
    readonly id: number;
    readonly displayName: string;
    readonly normalizedName: string;
    readonly officialDomain: string | null;
    readonly verificationStatus: VerificationStatus;
  };
  readonly opportunity: {
    readonly id: number;
    readonly companyId: number;
    readonly requisition: string;
    readonly sourceUrl: string | null;
    readonly firstSeenAt: string;
    readonly lastSeenAt: string;
    readonly lifecycleStatus: LifecycleStatus;
  };
  readonly latestSnapshot: SnapshotDetail | null;
  readonly latestEvaluation: EvaluationSummary | null;
  readonly effectiveDecision: Decision | "UNEVALUATED";
  readonly application: {
    readonly id: number;
    readonly status: ApplicationStatus;
    readonly submittedAt: string | null;
    readonly updatedAt: string;
  } | null;
}

function getOpportunityRowOrThrow(conn: DatabaseConnection, id: number) {
  const row = conn.db
    .select()
    .from(opportunities)
    .where(eq(opportunities.id, id))
    .get();
  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Opportunity not found");
  }
  return row;
}

export function getOpportunityDetail(
  conn: DatabaseConnection,
  opportunityId: number,
): OpportunityDetail {
  const opportunity = getOpportunityRowOrThrow(conn, opportunityId);
  const company = conn.db
    .select()
    .from(companies)
    .where(eq(companies.id, opportunity.companyId))
    .get();
  if (!company) {
    throw new ApiError(500, "INTERNAL_ERROR", "Linked company not found");
  }

  const latestSnap = getLatestSnapshot(conn.db, opportunity.id);
  const latestSnapshot: SnapshotDetail | null = latestSnap
    ? {
        id: latestSnap.id,
        opportunityId: latestSnap.opportunityId,
        version: latestSnap.version,
        contentHash: latestSnap.contentHash,
        capturedAt: latestSnap.capturedAt,
        payload: parseSnapshotPayload(latestSnap),
      }
    : null;

  let latestEvaluation: EvaluationSummary | null = null;
  if (latestSnap) {
    const evalRow = conn.sqlite
      .prepare(
        `
        SELECT
          id, snapshot_id, decision, reasons_json, questions_json,
          matches_json, gaps_json, policy_version, profile_version, evaluated_at
        FROM evaluations
        WHERE snapshot_id = ?
        ORDER BY evaluated_at DESC, id DESC
        LIMIT 1
        `,
      )
      .get(latestSnap.id) as
      | {
          id: number;
          snapshot_id: number;
          decision: Decision;
          reasons_json: string;
          questions_json: string;
          matches_json: string;
          gaps_json: string;
          policy_version: string;
          profile_version: string | null;
          evaluated_at: string;
        }
      | undefined;
    if (evalRow) {
      latestEvaluation = {
        id: evalRow.id,
        snapshotId: evalRow.snapshot_id,
        decision: evalRow.decision,
        reasons: parseJsonArray(evalRow.reasons_json),
        questions: parseJsonArray(evalRow.questions_json),
        matches: parseJsonMatches(evalRow.matches_json),
        gaps: parseJsonArray(evalRow.gaps_json),
        policyVersion: evalRow.policy_version,
        profileVersion: evalRow.profile_version,
        evaluatedAt: evalRow.evaluated_at,
      };
    }
  }

  const appRow = conn.db
    .select()
    .from(applications)
    .where(eq(applications.opportunityId, opportunity.id))
    .get();

  let effectiveDecision: Decision | "UNEVALUATED";
  if (latestEvaluation?.decision === "BLOCK") {
    effectiveDecision = "BLOCK";
  } else if (appRow) {
    effectiveDecision = "ALREADY_APPLIED";
  } else if (!latestEvaluation) {
    effectiveDecision = "UNEVALUATED";
  } else {
    effectiveDecision = latestEvaluation.decision;
  }

  return {
    company: {
      id: company.id,
      displayName: company.displayName,
      normalizedName: company.normalizedName,
      officialDomain: company.officialDomain,
      verificationStatus: company.verificationStatus,
    },
    opportunity: {
      id: opportunity.id,
      companyId: opportunity.companyId,
      requisition: opportunity.requisition,
      sourceUrl: opportunity.sourceUrl,
      firstSeenAt: opportunity.firstSeenAt,
      lastSeenAt: opportunity.lastSeenAt,
      lifecycleStatus: opportunity.lifecycleStatus,
    },
    latestSnapshot,
    latestEvaluation,
    effectiveDecision,
    application: appRow
      ? {
          id: appRow.id,
          status: appRow.status,
          submittedAt: appRow.submittedAt,
          updatedAt: appRow.updatedAt,
        }
      : null,
  };
}

export function listOpportunitySnapshots(
  conn: DatabaseConnection,
  opportunityId: number,
): SnapshotDetail[] {
  getOpportunityRowOrThrow(conn, opportunityId);

  const rows = conn.sqlite
    .prepare(
      `
      SELECT id, opportunity_id, version, payload_json, content_hash, captured_at
      FROM job_snapshots
      WHERE opportunity_id = ?
      ORDER BY version DESC
      `,
    )
    .all(opportunityId) as Array<{
    id: number;
    opportunity_id: number;
    version: number;
    payload_json: string;
    content_hash: string;
    captured_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    opportunityId: row.opportunity_id,
    version: row.version,
    contentHash: row.content_hash,
    capturedAt: row.captured_at,
    payload: parseSnapshotPayload({
      id: row.id,
      opportunityId: row.opportunity_id,
      version: row.version,
      payloadJson: row.payload_json,
      contentHash: row.content_hash,
      capturedAt: row.captured_at,
    }),
  }));
}

export interface OpportunityEvaluationHistoryItem extends EvaluationSummary {
  readonly snapshotVersion: number;
  readonly snapshotContentHash: string;
  readonly isCurrentSnapshot: boolean;
}

export function listOpportunityEvaluations(
  conn: DatabaseConnection,
  opportunityId: number,
): OpportunityEvaluationHistoryItem[] {
  getOpportunityRowOrThrow(conn, opportunityId);
  const latestSnap = getLatestSnapshot(conn.db, opportunityId);

  const rows = conn.sqlite
    .prepare(
      `
      SELECT
        e.id,
        e.snapshot_id,
        e.decision,
        e.reasons_json,
        e.questions_json,
        e.matches_json,
        e.gaps_json,
        e.policy_version,
        e.profile_version,
        e.evaluated_at,
        s.version AS snapshot_version,
        s.content_hash AS snapshot_content_hash
      FROM evaluations e
      INNER JOIN job_snapshots s ON s.id = e.snapshot_id
      WHERE s.opportunity_id = ?
      ORDER BY e.evaluated_at DESC, e.id DESC
      `,
    )
    .all(opportunityId) as Array<{
    id: number;
    snapshot_id: number;
    decision: Decision;
    reasons_json: string;
    questions_json: string;
    matches_json: string;
    gaps_json: string;
    policy_version: string;
    profile_version: string | null;
    evaluated_at: string;
    snapshot_version: number;
    snapshot_content_hash: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    snapshotId: row.snapshot_id,
    snapshotVersion: row.snapshot_version,
    snapshotContentHash: row.snapshot_content_hash,
    isCurrentSnapshot:
      latestSnap !== null && row.snapshot_id === latestSnap.id,
    decision: row.decision,
    reasons: parseJsonArray(row.reasons_json),
    questions: parseJsonArray(row.questions_json),
    matches: parseJsonMatches(row.matches_json),
    gaps: parseJsonArray(row.gaps_json),
    policyVersion: row.policy_version,
    profileVersion: row.profile_version,
    evaluatedAt: row.evaluated_at,
  }));
}

export interface ApplicationListItem {
  readonly id: number;
  readonly opportunityId: number;
  readonly employer: string;
  readonly requisition: string;
  readonly jobTitle: string | null;
  readonly status: ApplicationStatus;
  readonly submittedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function listApplications(
  conn: DatabaseConnection,
  query: ApplicationsQuery,
): { data: ApplicationListItem[]; meta: PaginationMeta } {
  const page = query.page ?? DEFAULT_PAGE;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  const offset = (page - 1) * pageSize;

  const whereSql = query.status !== undefined ? "WHERE a.status = ?" : "";
  const params: Array<string | number> =
    query.status !== undefined ? [query.status] : [];

  const totalRow = conn.sqlite
    .prepare(`SELECT COUNT(*) AS total FROM applications a ${whereSql}`)
    .get(...params) as { total: number };
  const total = Number(totalRow.total);

  const rows = conn.sqlite
    .prepare(
      `
      WITH latest_snapshots AS (
        SELECT
          opportunity_id,
          payload_json,
          ROW_NUMBER() OVER (
            PARTITION BY opportunity_id
            ORDER BY version DESC
          ) AS rn
        FROM job_snapshots
      ),
      current_snapshots AS (
        SELECT opportunity_id, payload_json
        FROM latest_snapshots
        WHERE rn = 1
      )
      SELECT
        a.id,
        a.opportunity_id,
        c.display_name AS employer,
        o.requisition,
        json_extract(cs.payload_json, '$.title') AS job_title,
        a.status,
        a.submitted_at,
        a.created_at,
        a.updated_at
      FROM applications a
      INNER JOIN opportunities o ON o.id = a.opportunity_id
      INNER JOIN companies c ON c.id = o.company_id
      LEFT JOIN current_snapshots cs ON cs.opportunity_id = o.id
      ${whereSql}
      ORDER BY COALESCE(a.submitted_at, a.created_at) DESC, a.id DESC
      LIMIT ? OFFSET ?
      `,
    )
    .all(...params, pageSize, offset) as Array<{
    id: number;
    opportunity_id: number;
    employer: string;
    requisition: string;
    job_title: string | null;
    status: ApplicationStatus;
    submitted_at: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return {
    data: rows.map((row) => ({
      id: row.id,
      opportunityId: row.opportunity_id,
      employer: row.employer,
      requisition: row.requisition,
      jobTitle: row.job_title,
      status: row.status,
      submittedAt: row.submitted_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export interface ApplicationDetail extends ApplicationListItem {
  readonly allowedNextStatuses: readonly ApplicationStatus[];
  readonly events: readonly ApplicationEventRow[];
}

export function getApplicationDetail(
  conn: DatabaseConnection,
  applicationId: number,
): ApplicationDetail {
  const row = conn.sqlite
    .prepare(
      `
      WITH latest_snapshots AS (
        SELECT
          opportunity_id,
          payload_json,
          ROW_NUMBER() OVER (
            PARTITION BY opportunity_id
            ORDER BY version DESC
          ) AS rn
        FROM job_snapshots
      ),
      current_snapshots AS (
        SELECT opportunity_id, payload_json
        FROM latest_snapshots
        WHERE rn = 1
      )
      SELECT
        a.id,
        a.opportunity_id,
        c.display_name AS employer,
        o.requisition,
        json_extract(cs.payload_json, '$.title') AS job_title,
        a.status,
        a.submitted_at,
        a.created_at,
        a.updated_at
      FROM applications a
      INNER JOIN opportunities o ON o.id = a.opportunity_id
      INNER JOIN companies c ON c.id = o.company_id
      LEFT JOIN current_snapshots cs ON cs.opportunity_id = o.id
      WHERE a.id = ?
      `,
    )
    .get(applicationId) as
    | {
        id: number;
        opportunity_id: number;
        employer: string;
        requisition: string;
        job_title: string | null;
        status: ApplicationStatus;
        submitted_at: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Application not found");
  }

  const events = conn.sqlite
    .prepare(
      `
      SELECT id, application_id AS applicationId, event_type AS eventType, occurred_at AS occurredAt, note
      FROM application_events
      WHERE application_id = ?
      ORDER BY occurred_at ASC, id ASC
      `,
    )
    .all(row.id) as ApplicationEventRow[];

  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    employer: row.employer,
    requisition: row.requisition,
    jobTitle: row.job_title,
    status: row.status,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    allowedNextStatuses: ALLOWED_APPLICATION_TRANSITIONS[row.status],
    events,
  };
}

export function createApplicationRecord(
  conn: DatabaseConnection,
  body: CreateApplicationBody,
): ApplicationDetail {
  getOpportunityRowOrThrow(conn, body.opportunityId);

  const existing = conn.db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.opportunityId, body.opportunityId))
    .get();
  if (existing) {
    throw new ApiError(
      409,
      "DUPLICATE_APPLICATION",
      "An application record already exists for this opportunity",
    );
  }

  try {
    const result = recordApplication(conn.db, {
      opportunityId: body.opportunityId,
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.submittedAt !== undefined
        ? { submittedAt: body.submittedAt }
        : {}),
      ...(body.occurredAt !== undefined ? { occurredAt: body.occurredAt } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
    });
    return getApplicationDetail(conn, result.application.id);
  } catch (err: unknown) {
    const constraint = isSqliteConstraintError(err);
    if (constraint === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new ApiError(
        409,
        "DUPLICATE_APPLICATION",
        "An application record already exists for this opportunity",
      );
    }
    throw err;
  }
}

export function createApplicationEvent(
  conn: DatabaseConnection,
  applicationId: number,
  body: CreateApplicationEventBody,
): { application: ApplicationRow; event: ApplicationEventRow } {
  const occurredAt = body.occurredAt ?? new Date().toISOString();

  return conn.db.transaction((tx) => {
    const existing = tx
      .select()
      .from(applications)
      .where(eq(applications.id, applicationId))
      .get();
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Application not found");
    }

    if (!canTransitionApplicationStatus(existing.status, body.status)) {
      throw new ApiError(
        409,
        "INVALID_STATUS_TRANSITION",
        `Cannot transition application status from ${existing.status} to ${body.status}`,
      );
    }

    const event = tx
      .insert(applicationEvents)
      .values({
        applicationId: existing.id,
        eventType: body.status,
        occurredAt,
        note: body.note ?? null,
      })
      .returning()
      .get();

    const application = tx
      .update(applications)
      .set({
        status: body.status,
        updatedAt: occurredAt,
        submittedAt:
          existing.submittedAt !== null
            ? existing.submittedAt
            : body.status === "submitted"
              ? occurredAt
              : null,
      })
      .where(eq(applications.id, existing.id))
      .returning()
      .get();

    return { application, event };
  });
}
