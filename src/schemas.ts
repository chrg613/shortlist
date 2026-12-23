import { z } from "zod";

const nonEmptyString = z
  .string()
  .refine((value) => value.trim().length > 0, "Must be a nonempty string");

const nonNegativeInt = z.number().int().min(0);

const yearInt = z.number().int().min(1900).max(2200);

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!isoDateRegex.test(value)) {
    return false;
  }
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const isoDateString = z
  .string()
  .refine(isValidIsoDate, "Must be a valid ISO date (YYYY-MM-DD)");

export const EvidenceSchema = z.strictObject({
  id: nonEmptyString,
  label: nonEmptyString,
  tags: z.array(nonEmptyString),
});

export const ProfileSchema = z
  .strictObject({
    target_year: yearInt,
    graduation_year: yearInt,
    markets: z.array(nonEmptyString).min(1),
    target_india_ctc_inr: nonNegativeInt.nullable(),
    minimum_monthly_stipend_inr: nonNegativeInt.nullable(),
    facts: z.record(nonEmptyString, z.boolean().nullable()),
    evidence: z.array(EvidenceSchema),
  })
  .superRefine((profile, ctx) => {
    const seenIds = new Set<string>();
    for (let i = 0; i < profile.evidence.length; i += 1) {
      const item = profile.evidence[i];
      if (!item) continue;
      const key = item.id.trim();
      if (seenIds.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["evidence", i, "id"],
          message: "Duplicate evidence ID",
        });
      } else {
        seenIds.add(key);
      }
    }
  });

export const SourceSchema = z.enum(["official", "unverified", "conflict"]);
export const RiskSchema = z.enum(["none", "fee", "sensitive_request"]);
export const PpoSchema = z.enum(["explicit", "unknown", "no"]);
export const PaySchema = z.enum(["unknown", "unpaid", "monthly_inr"]);

export const JobSchema = z
  .strictObject({
    id: nonEmptyString,
    employer: nonEmptyString,
    requisition: nonEmptyString,
    market: nonEmptyString,
    title: nonEmptyString,
    year: yearInt.nullable(),
    source: SourceSchema,
    risk: RiskSchema,
    ppo: PpoSchema,
    pay: PaySchema,
    amount_inr: nonNegativeInt.nullable(),
    grad_years: z.array(yearInt).nullable(),
    requires: z.array(nonEmptyString),
    skills: z.array(nonEmptyString),
  })
  .superRefine((job, ctx) => {
    if (job.pay === "monthly_inr" && job.amount_inr === null) {
      ctx.addIssue({
        code: "custom",
        path: ["amount_inr"],
        message: "Required when pay is monthly_inr",
      });
    } else if (job.pay !== "monthly_inr" && job.amount_inr !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["amount_inr"],
        message: "Must be null unless pay is monthly_inr",
      });
    }
  });

export const JobsSchema = z.array(JobSchema).superRefine((jobs, ctx) => {
  const seenIds = new Set<string>();
  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    if (!job) continue;
    const key = job.id.trim();
    if (seenIds.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: [i, "id"],
        message: "Duplicate job ID",
      });
    } else {
      seenIds.add(key);
    }
  }
});

// History allows extra unknown fields and strips them (default z.object behavior).
export const HistoryEntrySchema = z.object({
  employer: nonEmptyString,
  requisition: nonEmptyString,
  status: z.literal("submitted"),
  submitted_on: isoDateString.nullable(),
  outcome: z.null(),
});

export const HistorySchema = z.array(HistoryEntrySchema);

export type Evidence = z.infer<typeof EvidenceSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Risk = z.infer<typeof RiskSchema>;
export type Ppo = z.infer<typeof PpoSchema>;
export type Pay = z.infer<typeof PaySchema>;
export type Job = z.infer<typeof JobSchema>;
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

export interface ValidationFailure {
  readonly ok: false;
  readonly errors: readonly string[];
}

export interface ValidationSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

function formatPath(label: string, path: readonly PropertyKey[]): string {
  let out = label;
  for (const segment of path) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else {
      out += `.${String(segment)}`;
    }
  }
  return out;
}

function sanitizeMessage(issue: z.core.$ZodIssue): string {
  // Never echo raw values from the input record (especially history or profile).
  switch (issue.code) {
    case "invalid_type":
      return `Expected ${issue.expected}`;
    case "invalid_value":
      return "Invalid enum or literal value";
    case "unrecognized_keys":
      return "Unrecognized key(s)";
    case "too_small":
      return `Value too small (minimum ${String(issue.minimum)})`;
    case "too_big":
      return `Value too big (maximum ${String(issue.maximum)})`;
    case "custom":
      return issue.message;
    default:
      return "Invalid value";
  }
}

export function validateWithSchema<T>(
  schema: z.ZodType<T>,
  input: unknown,
  label: string,
): ValidationResult<T> {
  const result = schema.safeParse(input);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  const errors = result.error.issues.map(
    (issue) => `${formatPath(label, issue.path)}: ${sanitizeMessage(issue)}`,
  );
  return { ok: false, errors };
}
