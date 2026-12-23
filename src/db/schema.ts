import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const VERIFICATION_STATUSES = [
  "unverified",
  "verified",
  "conflict",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const LIFECYCLE_STATUSES = ["active", "closed", "unknown"] as const;
export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number];

export const DECISION_VALUES = [
  "SHORTLIST",
  "REVIEW",
  "BLOCK",
  "DUPLICATE",
  "SKIP",
  "ALREADY_APPLIED",
] as const;

export const APPLICATION_STATUSES = [
  "submitted",
  "assessment",
  "interview",
  "rejected",
  "offer",
  "withdrawn",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_EVENT_TYPES = APPLICATION_STATUSES;
export type ApplicationEventType = ApplicationStatus;

export const companies = sqliteTable(
  "companies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    displayName: text("display_name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    officialDomain: text("official_domain"),
    verificationStatus: text("verification_status", {
      enum: VERIFICATION_STATUSES,
    })
      .notNull()
      .default("unverified"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("companies_normalized_name_uidx").on(table.normalizedName),
    check(
      "companies_display_name_nonempty",
      sql`length(trim(${table.displayName})) > 0`,
    ),
    check(
      "companies_normalized_name_nonempty",
      sql`length(trim(${table.normalizedName})) > 0`,
    ),
    check(
      "companies_verification_status_check",
      sql`${table.verificationStatus} IN ('unverified', 'verified', 'conflict')`,
    ),
  ],
);

export const opportunities = sqliteTable(
  "opportunities",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    requisition: text("requisition").notNull(),
    normalizedRequisition: text("normalized_requisition").notNull(),
    sourceUrl: text("source_url"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    lifecycleStatus: text("lifecycle_status", { enum: LIFECYCLE_STATUSES })
      .notNull()
      .default("unknown"),
  },
  (table) => [
    uniqueIndex("opportunities_company_req_uidx").on(
      table.companyId,
      table.normalizedRequisition,
    ),
    index("opportunities_company_idx").on(table.companyId),
    index("opportunities_lifecycle_idx").on(table.lifecycleStatus),
    check(
      "opportunities_requisition_nonempty",
      sql`length(trim(${table.requisition})) > 0`,
    ),
    check(
      "opportunities_norm_req_nonempty",
      sql`length(trim(${table.normalizedRequisition})) > 0`,
    ),
    check(
      "opportunities_lifecycle_status_check",
      sql`${table.lifecycleStatus} IN ('active', 'closed', 'unknown')`,
    ),
  ],
);

export const jobSnapshots = sqliteTable(
  "job_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    opportunityId: integer("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    payloadJson: text("payload_json").notNull(),
    contentHash: text("content_hash").notNull(),
    capturedAt: text("captured_at").notNull(),
  },
  (table) => [
    uniqueIndex("job_snapshots_opp_version_uidx").on(
      table.opportunityId,
      table.version,
    ),
    index("job_snapshots_content_hash_idx").on(table.contentHash),
    check("job_snapshots_version_positive", sql`${table.version} >= 1`),
    check(
      "job_snapshots_content_hash_nonempty",
      sql`length(${table.contentHash}) = 64`,
    ),
  ],
);

export const evaluations = sqliteTable(
  "evaluations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    snapshotId: integer("snapshot_id")
      .notNull()
      .references(() => jobSnapshots.id, { onDelete: "restrict" }),
    decision: text("decision", { enum: DECISION_VALUES }).notNull(),
    reasonsJson: text("reasons_json").notNull(),
    questionsJson: text("questions_json").notNull(),
    matchesJson: text("matches_json").notNull(),
    gapsJson: text("gaps_json").notNull(),
    policyVersion: text("policy_version").notNull(),
    profileVersion: text("profile_version"),
    evaluatedAt: text("evaluated_at").notNull(),
  },
  (table) => [
    index("evaluations_snapshot_idx").on(table.snapshotId),
    index("evaluations_decision_idx").on(table.decision),
    check(
      "evaluations_decision_check",
      sql`${table.decision} IN ('SHORTLIST', 'REVIEW', 'BLOCK', 'DUPLICATE', 'SKIP', 'ALREADY_APPLIED')`,
    ),
    check(
      "evaluations_policy_version_nonempty",
      sql`length(trim(${table.policyVersion})) > 0`,
    ),
  ],
);

export const applications = sqliteTable(
  "applications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    opportunityId: integer("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "restrict" }),
    status: text("status", { enum: APPLICATION_STATUSES }).notNull(),
    submittedAt: text("submitted_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("applications_opportunity_uidx").on(table.opportunityId),
    index("applications_status_idx").on(table.status),
    check(
      "applications_status_check",
      sql`${table.status} IN ('submitted', 'assessment', 'interview', 'rejected', 'offer', 'withdrawn')`,
    ),
  ],
);

export const applicationEvents = sqliteTable(
  "application_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    eventType: text("event_type", { enum: APPLICATION_EVENT_TYPES }).notNull(),
    occurredAt: text("occurred_at").notNull(),
    note: text("note"),
  },
  (table) => [
    index("application_events_app_time_idx").on(
      table.applicationId,
      table.occurredAt,
      table.id,
    ),
    check(
      "application_events_type_check",
      sql`${table.eventType} IN ('submitted', 'assessment', 'interview', 'rejected', 'offer', 'withdrawn')`,
    ),
  ],
);

export type CompanyRow = typeof companies.$inferSelect;
export type OpportunityRow = typeof opportunities.$inferSelect;
export type JobSnapshotRow = typeof jobSnapshots.$inferSelect;
export type EvaluationRow = typeof evaluations.$inferSelect;
export type ApplicationRow = typeof applications.$inferSelect;
export type ApplicationEventRow = typeof applicationEvents.$inferSelect;

// ---------------------------------------------------------------------------
// Sprint 3B.1 — Persistent Discovery Ingestion Tables (additive)
// ---------------------------------------------------------------------------

export const DISCOVERY_RUN_STATUSES = [
  "success",
  "partial",
  "failed",
] as const;
export type DiscoveryRunStatus = (typeof DISCOVERY_RUN_STATUSES)[number];

export const discoverySources = sqliteTable(
  "discovery_sources",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyKey: text("company_key").notNull(),
    displayName: text("display_name").notNull(),
    provider: text("provider").notNull(),
    boardToken: text("board_token").notNull(),
    officialDomain: text("official_domain").notNull(),
    careersUrl: text("careers_url").notNull(),
    mappingProvenance: text("mapping_provenance").notNull(),
    mappingReviewedAt: text("mapping_reviewed_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("discovery_sources_provider_token_uidx").on(
      table.provider,
      table.boardToken,
    ),
    uniqueIndex("discovery_sources_company_key_uidx").on(table.companyKey),
    check(
      "discovery_sources_company_key_nonempty",
      sql`length(trim(${table.companyKey})) > 0`,
    ),
    check(
      "discovery_sources_provider_nonempty",
      sql`length(trim(${table.provider})) > 0`,
    ),
    check(
      "discovery_sources_token_nonempty",
      sql`length(trim(${table.boardToken})) > 0`,
    ),
  ],
);

export const discoveryRuns = sqliteTable(
  "discovery_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => discoverySources.id, { onDelete: "restrict" }),
    retrievedAt: text("retrieved_at").notNull(),
    importedAt: text("imported_at").notNull(),
    captureFingerprint: text("capture_fingerprint").notNull(),
    status: text("status", { enum: DISCOVERY_RUN_STATUSES }).notNull(),
    totalReturned: integer("total_returned").notNull().default(0),
    validCount: integer("valid_count").notNull().default(0),
    rejectedCount: integer("rejected_count").notNull().default(0),
    durationMs: integer("duration_ms"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    errorStatusCode: integer("error_status_code"),
  },
  (table) => [
    uniqueIndex("discovery_runs_fingerprint_uidx").on(table.captureFingerprint),
    index("discovery_runs_source_retrieved_idx").on(
      table.sourceId,
      table.retrievedAt,
    ),
    check(
      "discovery_runs_status_check",
      sql`${table.status} IN ('success', 'partial', 'failed')`,
    ),
    check(
      "discovery_runs_counts_nonneg",
      sql`${table.totalReturned} >= 0 AND ${table.validCount} >= 0 AND ${table.rejectedCount} >= 0`,
    ),
    check(
      "discovery_runs_fingerprint_len",
      sql`length(${table.captureFingerprint}) = 64`,
    ),
  ],
);

export const sourcePostings = sqliteTable(
  "source_postings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => discoverySources.id, { onDelete: "restrict" }),
    externalPostingId: text("external_posting_id").notNull(),
    internalJobId: text("internal_job_id"),
    requisitionId: text("requisition_id"),
    postingUrl: text("posting_url"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    latestPublishedAt: text("latest_published_at"),
    latestUpdatedAt: text("latest_updated_at"),
    lastContentChangedAt: text("last_content_changed_at").notNull(),
  },
  (table) => [
    uniqueIndex("source_postings_source_external_uidx").on(
      table.sourceId,
      table.externalPostingId,
    ),
    index("source_postings_source_internal_idx").on(
      table.sourceId,
      table.internalJobId,
    ),
    index("source_postings_source_req_idx").on(
      table.sourceId,
      table.requisitionId,
    ),
    check(
      "source_postings_external_id_nonempty",
      sql`length(trim(${table.externalPostingId})) > 0`,
    ),
  ],
);

export const postingVersions = sqliteTable(
  "posting_versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourcePostingId: integer("source_posting_id")
      .notNull()
      .references(() => sourcePostings.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    contentHash: text("content_hash").notNull(),
    capturedAt: text("captured_at").notNull(),
    externalPostingId: text("external_posting_id").notNull(),
    internalJobId: text("internal_job_id"),
    requisitionId: text("requisition_id"),
    postingUrl: text("posting_url"),
    title: text("title").notNull(),
    locationText: text("location_text"),
    descriptionHtml: text("description_html"),
    departmentsJson: text("departments_json").notNull(),
    officesJson: text("offices_json").notNull(),
    metadataJson: text("metadata_json").notNull(),
    rawPayloadJson: text("raw_payload_json").notNull(),
  },
  (table) => [
    uniqueIndex("posting_versions_posting_version_uidx").on(
      table.sourcePostingId,
      table.version,
    ),
    // Supports composite FK from posting_observations ensuring version belongs to posting.
    uniqueIndex("posting_versions_id_posting_uidx").on(
      table.id,
      table.sourcePostingId,
    ),
    index("posting_versions_content_hash_idx").on(table.contentHash),
    check("posting_versions_version_positive", sql`${table.version} >= 1`),
    check(
      "posting_versions_content_hash_len",
      sql`length(${table.contentHash}) = 64`,
    ),
    check(
      "posting_versions_title_nonempty",
      sql`length(trim(${table.title})) > 0`,
    ),
  ],
);

export const postingObservations = sqliteTable(
  "posting_observations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    discoveryRunId: integer("discovery_run_id")
      .notNull()
      .references(() => discoveryRuns.id, { onDelete: "restrict" }),
    sourcePostingId: integer("source_posting_id")
      .notNull()
      .references(() => sourcePostings.id, { onDelete: "restrict" }),
    postingVersionId: integer("posting_version_id").notNull(),
  },
  (table) => [
    uniqueIndex("posting_observations_run_posting_uidx").on(
      table.discoveryRunId,
      table.sourcePostingId,
    ),
    index("posting_observations_version_idx").on(table.postingVersionId),
    foreignKey({
      name: "posting_observations_version_posting_fk",
      columns: [table.postingVersionId, table.sourcePostingId],
      foreignColumns: [postingVersions.id, postingVersions.sourcePostingId],
    }).onDelete("restrict"),
  ],
);

export type DiscoverySourceRow = typeof discoverySources.$inferSelect;
export type DiscoveryRunRow = typeof discoveryRuns.$inferSelect;
export type SourcePostingRow = typeof sourcePostings.$inferSelect;
export type PostingVersionRow = typeof postingVersions.$inferSelect;
export type PostingObservationRow = typeof postingObservations.$inferSelect;

// ---------------------------------------------------------------------------
// Sprint 3B.2 — Normalized Discovery Postings (additive)
// ---------------------------------------------------------------------------

export const WORK_MODES = ["onsite", "hybrid", "remote", "unknown"] as const;
export const LOCATION_RESOLUTION_STATUSES = [
  "resolved",
  "partial",
  "ambiguous",
  "unknown",
] as const;
export const EMPLOYMENT_TYPES = [
  "internship",
  "full_time",
  "part_time",
  "contract",
  "temporary",
  "unknown",
] as const;
export const CAREER_STAGES = [
  "student",
  "graduate",
  "experienced",
  "unknown",
] as const;
export const SENIORITIES = [
  "entry",
  "mid",
  "senior",
  "staff",
  "principal",
  "lead",
  "unknown",
] as const;

export const normalizedPostings = sqliteTable(
  "normalized_postings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postingVersionId: integer("posting_version_id")
      .notNull()
      .references(() => postingVersions.id, { onDelete: "restrict" }),
    normalizerVersion: text("normalizer_version").notNull(),
    cleanTitle: text("clean_title").notNull(),
    matchingTitle: text("matching_title").notNull(),
    cleanDescription: text("clean_description").notNull(),
    detectedSectionsJson: text("detected_sections_json").notNull(),
    descriptionLength: integer("description_length").notNull(),
    locationJson: text("location_json").notNull(),
    countriesJson: text("countries_json").notNull(),
    citiesJson: text("cities_json").notNull(),
    workMode: text("work_mode", { enum: WORK_MODES }).notNull(),
    locationResolutionStatus: text("location_resolution_status", {
      enum: LOCATION_RESOLUTION_STATUSES,
    }).notNull(),
    employmentType: text("employment_type", {
      enum: EMPLOYMENT_TYPES,
    }).notNull(),
    careerStage: text("career_stage", { enum: CAREER_STAGES }).notNull(),
    seniority: text("seniority", { enum: SENIORITIES }).notNull(),
    roleFamiliesJson: text("role_families_json").notNull(),
    evidenceJson: text("evidence_json").notNull(),
    warningsJson: text("warnings_json").notNull(),
    normalizedAt: text("normalized_at").notNull(),
  },
  (table) => [
    uniqueIndex("normalized_postings_version_normalizer_uidx").on(
      table.postingVersionId,
      table.normalizerVersion,
    ),
    index("normalized_postings_normalizer_idx").on(table.normalizerVersion),
    index("normalized_postings_employment_idx").on(table.employmentType),
    index("normalized_postings_stage_idx").on(table.careerStage),
    index("normalized_postings_work_mode_idx").on(table.workMode),
    check(
      "normalized_postings_normalizer_nonempty",
      sql`length(trim(${table.normalizerVersion})) > 0`,
    ),
    check(
      "normalized_postings_desc_len_nonneg",
      sql`${table.descriptionLength} >= 0`,
    ),
    check(
      "normalized_postings_work_mode_check",
      sql`${table.workMode} IN ('onsite', 'hybrid', 'remote', 'unknown')`,
    ),
    check(
      "normalized_postings_loc_status_check",
      sql`${table.locationResolutionStatus} IN ('resolved', 'partial', 'ambiguous', 'unknown')`,
    ),
    check(
      "normalized_postings_emp_type_check",
      sql`${table.employmentType} IN ('internship', 'full_time', 'part_time', 'contract', 'temporary', 'unknown')`,
    ),
    check(
      "normalized_postings_stage_check",
      sql`${table.careerStage} IN ('student', 'graduate', 'experienced', 'unknown')`,
    ),
    check(
      "normalized_postings_seniority_check",
      sql`${table.seniority} IN ('entry', 'mid', 'senior', 'staff', 'principal', 'lead', 'unknown')`,
    ),
  ],
);

export type NormalizedPostingRow = typeof normalizedPostings.$inferSelect;
