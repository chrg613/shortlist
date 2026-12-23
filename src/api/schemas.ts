import { z } from "zod";
import {
  APPLICATION_STATUSES,
  CAREER_STAGES,
  DECISION_VALUES,
  EMPLOYMENT_TYPES,
  LIFECYCLE_STATUSES,
  WORK_MODES,
} from "../db/schema.js";
import { PpoSchema } from "../schemas.js";

export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

const positiveIntParam = z
  .string()
  .regex(/^[1-9]\d*$/, "Must be a positive integer")
  .transform((value) => Number(value))
  .refine(
    (value) => Number.isSafeInteger(value) && value >= 1,
    "Must be a safe positive integer",
  );

const pageQueryField = z
  .string()
  .regex(/^[1-9]\d*$/, "Must be a positive integer")
  .transform((value) => Number(value))
  .refine((value) => Number.isSafeInteger(value) && value >= 1)
  .default(DEFAULT_PAGE);

const pageSizeQueryField = z
  .string()
  .regex(/^[1-9]\d*$/, "Must be a positive integer")
  .transform((value) => Number(value))
  .refine(
    (value) =>
      Number.isSafeInteger(value) && value >= 1 && value <= MAX_PAGE_SIZE,
    `Must be between 1 and ${MAX_PAGE_SIZE}`,
  )
  .default(DEFAULT_PAGE_SIZE);

const isoDateOrDatetimeRegex =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;

function isValidIsoDateOrDatetime(value: string): boolean {
  if (!isoDateOrDatetimeRegex.test(value)) {
    return false;
  }
  const datePart = value.slice(0, 10);
  const parts = datePart.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

const isoTimestampString = z
  .string()
  .refine(
    isValidIsoDateOrDatetime,
    "Must be a valid ISO-8601 date or timestamp",
  );

export const IdParamsSchema = z.strictObject({
  id: positiveIntParam,
});

export const PaginationQuerySchema = z.strictObject({
  page: pageQueryField.optional(),
  pageSize: pageSizeQueryField.optional(),
});

export const OpportunityDecisionFilterSchema = z.enum([
  ...DECISION_VALUES,
  "UNEVALUATED",
]);

export const OpportunitySortSchema = z.enum([
  "id_asc",
  "id_desc",
  "last_seen_desc",
  "last_seen_asc",
  "employer_asc",
  "title_asc",
  "decision_asc",
]);

export const CompaniesQuerySchema = z.strictObject({
  page: pageQueryField.optional(),
  pageSize: pageSizeQueryField.optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const OpportunitiesQuerySchema = z.strictObject({
  page: pageQueryField.optional(),
  pageSize: pageSizeQueryField.optional(),
  companyId: positiveIntParam.optional(),
  search: z.string().trim().min(1).max(120).optional(),
  market: z.string().trim().min(1).max(16).optional(),
  decision: OpportunityDecisionFilterSchema.optional(),
  lifecycleStatus: z.enum(LIFECYCLE_STATUSES).optional(),
  ppo: PpoSchema.optional(),
  sort: OpportunitySortSchema.optional(),
});

export const ApplicationsQuerySchema = z.strictObject({
  page: pageQueryField.optional(),
  pageSize: pageSizeQueryField.optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
});

export const CreateApplicationBodySchema = z.strictObject({
  opportunityId: z.number().int().positive(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  submittedAt: isoTimestampString.nullable().optional(),
  occurredAt: isoTimestampString.optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const CreateApplicationEventBodySchema = z.strictObject({
  status: z.enum(APPLICATION_STATUSES),
  occurredAt: isoTimestampString.optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export type OpportunityDecisionFilter = z.infer<
  typeof OpportunityDecisionFilterSchema
>;
export type OpportunitySort = z.infer<typeof OpportunitySortSchema>;
export const DiscoveryJobSortSchema = z.enum([
  "published_desc",
  "published_asc",
  "first_seen_desc",
  "first_seen_asc",
  "last_changed_desc",
  "title_asc",
]);

export const DiscoveryJobsQuerySchema = z.strictObject({
  page: pageQueryField.optional(),
  pageSize: pageSizeQueryField.optional(),
  search: z.string().trim().min(1).max(120).optional(),
  country: z.string().trim().min(2).max(16).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  careerStage: z.enum(CAREER_STAGES).optional(),
  roleFamily: z.string().trim().min(1).max(64).optional(),
  workMode: z.enum(WORK_MODES).optional(),
  companyKey: z.string().trim().min(1).max(64).optional(),
  sort: DiscoveryJobSortSchema.optional(),
});

export type DiscoveryJobSort = z.infer<typeof DiscoveryJobSortSchema>;
export type DiscoveryJobsQuery = z.infer<typeof DiscoveryJobsQuerySchema>;
export type CompaniesQuery = z.infer<typeof CompaniesQuerySchema>;
export type OpportunitiesQuery = z.infer<typeof OpportunitiesQuerySchema>;
export type ApplicationsQuery = z.infer<typeof ApplicationsQuerySchema>;
export type CreateApplicationBody = z.infer<typeof CreateApplicationBodySchema>;
export type CreateApplicationEventBody = z.infer<
  typeof CreateApplicationEventBodySchema
>;

export interface PaginationMeta {
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
}

export function buildPaginationMeta(
  page: number,
  pageSize: number,
  total: number,
): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}
