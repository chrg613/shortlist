export type Decision =
  | "SHORTLIST"
  | "REVIEW"
  | "BLOCK"
  | "DUPLICATE"
  | "SKIP"
  | "ALREADY_APPLIED";

export type EffectiveDecision = Decision | "UNEVALUATED";

export type LifecycleStatus = "active" | "closed" | "unknown";

export type VerificationStatus = "unverified" | "verified" | "conflict";

export type PayType = "unknown" | "unpaid" | "monthly_inr";

export type SourceType = "official" | "unverified" | "conflict";

export type RiskType = "none" | "fee" | "sensitive_request";

export type PpoType = "explicit" | "unknown" | "no";

export type ApplicationStatus =
  | "submitted"
  | "assessment"
  | "interview"
  | "rejected"
  | "offer"
  | "withdrawn";

export type OpportunitySort =
  | "decision_asc"
  | "id_asc"
  | "id_desc"
  | "last_seen_desc"
  | "last_seen_asc"
  | "employer_asc"
  | "title_asc";

export interface PaginationMeta {
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface DataEnvelope<T> {
  readonly data: T;
}

export interface PaginatedEnvelope<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
}

export interface HealthData {
  readonly status: "ok";
  readonly database: "ok";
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
  readonly source: SourceType | null;
  readonly risk: RiskType | null;
  readonly ppo: PpoType | null;
  readonly pay: PayType | null;
  readonly amountInr: number | null;
  readonly latestSnapshotVersion: number | null;
  readonly decision: Decision | null;
  readonly effectiveDecision: EffectiveDecision;
  readonly reasons: readonly string[];
  readonly questions: readonly string[];
  readonly applicationId: number | null;
  readonly applicationStatus: ApplicationStatus | null;
}

export interface JobPayload {
  readonly id: string;
  readonly employer: string;
  readonly requisition: string;
  readonly market: string;
  readonly title: string;
  readonly year: number | null;
  readonly source: SourceType;
  readonly risk: RiskType;
  readonly ppo: PpoType;
  readonly pay: PayType;
  readonly amount_inr: number | null;
  readonly grad_years: readonly number[] | null;
  readonly requires: readonly string[];
  readonly skills: readonly string[];
}

export interface SnapshotDetail {
  readonly id: number;
  readonly opportunityId: number;
  readonly version: number;
  readonly contentHash: string;
  readonly capturedAt: string;
  readonly payload: JobPayload;
}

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

export interface OpportunityEvaluationHistoryItem extends EvaluationSummary {
  readonly snapshotVersion: number;
  readonly snapshotContentHash: string;
  readonly isCurrentSnapshot: boolean;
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
  readonly effectiveDecision: EffectiveDecision;
  readonly application: {
    readonly id: number;
    readonly status: ApplicationStatus;
    readonly submittedAt: string | null;
    readonly updatedAt: string;
  } | null;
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

export interface CompanyQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly search?: string;
}

export interface ApplicationEvent {
  readonly id: number;
  readonly applicationId: number;
  readonly eventType: ApplicationStatus;
  readonly occurredAt: string;
  readonly note: string | null;
}

export interface ApplicationDetail extends ApplicationListItem {
  readonly allowedNextStatuses: readonly ApplicationStatus[];
  readonly events: readonly ApplicationEvent[];
}

export interface CreateApplicationBody {
  readonly opportunityId: number;
  readonly status?: ApplicationStatus;
  readonly submittedAt?: string | null;
  readonly occurredAt?: string;
  readonly note?: string | null;
}

export interface CreateApplicationEventBody {
  readonly status: ApplicationStatus;
  readonly occurredAt?: string;
  readonly note?: string | null;
}

export interface CreateApplicationEventResponse {
  readonly application: {
    readonly id: number;
    readonly opportunityId: number;
    readonly status: ApplicationStatus;
    readonly submittedAt: string | null;
    readonly createdAt: string;
    readonly updatedAt: string;
  };
  readonly event: ApplicationEvent;
}

export interface OpportunityQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly companyId?: number;
  readonly search?: string;
  readonly market?: string;
  readonly decision?: EffectiveDecision;
  readonly lifecycleStatus?: LifecycleStatus;
  readonly ppo?: PpoType;
  readonly sort?: OpportunitySort;
}

export interface ApplicationQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly status?: ApplicationStatus;
}

export type WorkMode = "onsite" | "hybrid" | "remote" | "unknown";

export type LocationResolutionStatus =
  | "resolved"
  | "partial"
  | "ambiguous"
  | "unknown";

export type EmploymentType =
  | "internship"
  | "full_time"
  | "part_time"
  | "contract"
  | "temporary"
  | "unknown";

export type CareerStage = "student" | "graduate" | "experienced" | "unknown";

export type Seniority =
  | "entry"
  | "mid"
  | "senior"
  | "staff"
  | "principal"
  | "lead"
  | "unknown";

export type DiscoveryJobSort =
  | "published_desc"
  | "published_asc"
  | "first_seen_desc"
  | "first_seen_asc"
  | "last_changed_desc"
  | "title_asc";

export interface DiscoveryOverviewSource {
  readonly companyKey: string;
  readonly displayName: string;
  readonly provider: "greenhouse" | "ashby";
  readonly boardToken: string;
  readonly officialDomain: string;
  readonly careersUrl: string;
  readonly mappingReviewedAt: string;
  readonly latestSuccessAt: string | null;
  readonly postingCount: number;
}

export interface DiscoveryOverviewData {
  readonly normalizerVersion: string;
  readonly failedSources:string[];
  readonly activePostings:number;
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
  readonly roleFamilies: readonly string[];
  readonly publishedAt: string | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly lastContentChangedAt: string;
  readonly normalizationStatus: "normalized" | "pending";
}

export interface RoleFamilyEvidenceItem {
  readonly family: string;
  readonly titleSignals: readonly string[];
  readonly departmentSignals: readonly string[];
  readonly descriptionSignals: readonly string[];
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
    readonly provider: "greenhouse" | "ashby";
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
  readonly roleFamilies: readonly string[];
  readonly roleFamilyEvidence: readonly RoleFamilyEvidenceItem[];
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

export interface DiscoveryJobsQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly search?: string;
  readonly country?: string;
  readonly employmentType?: EmploymentType;
  readonly careerStage?: CareerStage;
  readonly roleFamily?: string;
  readonly workMode?: WorkMode;
  readonly companyKey?: string;
  readonly sort?: DiscoveryJobSort;
}
