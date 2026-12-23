export const NORMALIZER_VERSION = "normalizer-v5" as const;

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

export type RoleFamily =
  | "backend"
  | "frontend"
  | "fullstack"
  | "machine_learning"
  | "computer_vision"
  | "graphics"
  | "geospatial"
  | "robotics"
  | "systems"
  | "data_engineering"
  | "game_engineering"
  | "audio_engineering"
  | "other";

export interface NormalizedTitle {
  readonly originalTitle: string;
  readonly cleanTitle: string;
  readonly matchingTitle: string;
}

export interface DescriptionResult {
  readonly cleanDescription: string;
  readonly detectedSections: readonly string[];
  readonly warnings: readonly string[];
  readonly length: number;
}

export interface StructuredLocation {
  readonly originalLocationText: string | null;
  readonly offices: readonly string[];
  readonly countries: readonly string[];
  readonly cities: readonly string[];
  readonly workMode: WorkMode;
  readonly resolutionStatus: LocationResolutionStatus;
  readonly evidence: readonly string[];
  readonly warnings: readonly string[];
}

export interface EmploymentClassification {
  readonly employmentType: EmploymentType;
  readonly careerStage: CareerStage;
  readonly seniority: Seniority;
  readonly evidence: readonly string[];
  readonly reasons: readonly string[];
}

export interface RoleFamilyEvidence {
  readonly family: RoleFamily;
  readonly titleSignals: readonly string[];
  readonly departmentSignals: readonly string[];
  readonly descriptionSignals: readonly string[];
}

export interface RoleFamilyClassification {
  readonly families: readonly RoleFamily[];
  readonly titleFamilies: readonly RoleFamily[];
  readonly departmentFamilies: readonly RoleFamily[];
  readonly descriptionFamilies: readonly RoleFamily[];
  readonly evidence: readonly RoleFamilyEvidence[];
}

export interface NormalizedPostingInput {
  readonly postingVersionId: number;
  readonly companyKey: string;
  readonly displayName: string;
  readonly externalPostingId: string;
  readonly postingUrl: string | null;
  readonly title: string;
  readonly locationText: string | null;
  readonly offices: readonly string[];
  readonly departments: readonly string[];
  readonly ashby?: Readonly<Record<string, unknown>>;
  readonly descriptionHtml: string | null;
  readonly publishedAt: string | null;
  readonly updatedAt: string | null;
}

export interface NormalizedPostingResult {
  readonly postingVersionId: number;
  readonly normalizerVersion: string;
  readonly title: NormalizedTitle;
  readonly description: DescriptionResult;
  readonly location: StructuredLocation;
  readonly employment: EmploymentClassification;
  readonly roleFamilies: RoleFamilyClassification;
  readonly warnings: readonly string[];
}

export interface NormalizedSummaryExport {
  readonly sourceCompany: string;
  readonly externalPostingId: string;
  readonly originalTitle: string;
  readonly normalizedTitle: string;
  readonly originalLocation: string | null;
  readonly countries: readonly string[];
  readonly cities: readonly string[];
  readonly workMode: WorkMode;
  readonly employmentType: EmploymentType;
  readonly careerStage: CareerStage;
  readonly seniority: Seniority;
  readonly roleFamilySignals: readonly RoleFamily[];
  readonly publishedAt: string | null;
  readonly updatedAt: string | null;
  readonly postingUrl: string | null;
  readonly warnings: readonly string[];
}
