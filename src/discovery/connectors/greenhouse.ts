import { z } from "zod";
import { BoardTokenSchema } from "../registry.js";
import type {
  DiscoveredOpportunity,
  DiscoveryError,
  DiscoverySourceDescriptor,
  RejectedRecord,
} from "../types.js";

import { BoardConnector } from "./board.js";
export * from "./board.js";
export type { ConnectorOptions as GreenhouseConnectorOptions } from "./board.js";

export const GREENHOUSE_API_ORIGIN = "https://boards-api.greenhouse.io";
const stringOrIntId = z
  .union([z.number().int().nonnegative(), z.string().min(1)])
  .transform((value) => String(value));

const nullableStringOrIntId = z
  .union([z.number().int().nonnegative(), z.string().min(1), z.null()])
  .optional()
  .transform((value) => (value === undefined || value === null ? null : String(value)));

const nullableString = z
  .string()
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined || value === null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? value : null;
  });

const namedEntitySchema = z.object({
  id: stringOrIntId.optional(),
  name: z.string(),
});

const GreenhouseJobSchema = z.object({
  id: stringOrIntId,
  internal_job_id: nullableStringOrIntId,
  requisition_id: nullableString,
  title: z
    .string()
    .refine((value) => value.trim().length > 0, "Title must be nonempty"),
  location: z
    .object({
      name: nullableString,
    })
    .nullable()
    .optional(),
  absolute_url: nullableString,
  content: nullableString,
  departments: z.array(namedEntitySchema).nullable().optional(),
  offices: z.array(namedEntitySchema).nullable().optional(),
  first_published: nullableString,
  updated_at: nullableString,
  metadata: z.unknown().optional(),
  data_compliance: z.unknown().optional(),
  education: z.unknown().optional(),
});

const GreenhouseEnvelopeSchema = z.object({
  jobs: z.array(z.unknown()),
  meta: z.unknown().optional(),
});

function extractNames(
  items: readonly { name: string }[] | null | undefined,
): string[] {
  if (!items) return [];
  const names: string[] = [];
  for (const item of items) {
    const trimmed = item.name.trim();
    if (trimmed.length > 0) {
      names.push(item.name);
    }
  }
  return names;
}

function isValidHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildGreenhouseJobsUrl(boardToken: string): string {
  const tokenRes = BoardTokenSchema.safeParse(boardToken);
  if (!tokenRes.success) {
    throw new Error("Invalid Greenhouse board token");
  }
  return `${GREENHOUSE_API_ORIGIN}/v1/boards/${encodeURIComponent(tokenRes.data)}/jobs?content=true`;
}

export function parseGreenhouseJobsResponse(
  rawBody: string,
  source: DiscoverySourceDescriptor,
  retrievedAt: string,
):
  | {
      readonly ok: true;
      readonly totalReturned: number;
      readonly opportunities: readonly DiscoveredOpportunity[];
      readonly rejectedRecords: readonly RejectedRecord[];
    }
  | { readonly ok: false; readonly error: DiscoveryError } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      error: {
        code: "MALFORMED_RESPONSE",
        message: "Response body is not valid JSON",
        statusCode: 200,
        retryable: false,
      },
    };
  }

  const envelope = GreenhouseEnvelopeSchema.safeParse(parsedJson);
  if (!envelope.success) {
    return {
      ok: false,
      error: {
        code: "MALFORMED_RESPONSE",
        message: "Greenhouse response missing valid jobs array",
        statusCode: 200,
        retryable: false,
      },
    };
  }

  const opportunities: DiscoveredOpportunity[] = [];
  const rejectedRecords: RejectedRecord[] = [];

  for (let i = 0; i < envelope.data.jobs.length; i += 1) {
    const rawJob = envelope.data.jobs[i];
    const parsedJob = GreenhouseJobSchema.safeParse(rawJob);
    if (!parsedJob.success) {
      rejectedRecords.push({
        index: i,
        reasons: parsedJob.error.issues.map(
          (issue) =>
            `${issue.path.map(String).join(".") || "job"}: ${issue.code}`,
        ),
      });
      continue;
    }

    const job = parsedJob.data;
    const metadata: Record<string, unknown> = {};
    if (job.metadata !== undefined && job.metadata !== null) {
      metadata.greenhouseMetadata = job.metadata;
    }
    if (job.data_compliance !== undefined && job.data_compliance !== null) {
      metadata.dataCompliance = job.data_compliance;
    }
    if (job.education !== undefined && job.education !== null) {
      metadata.education = job.education;
    }

    opportunities.push({
      provider: "greenhouse",
      companyKey: source.companyKey,
      boardToken: source.boardToken,
      externalPostingId: job.id,
      internalJobId: job.internal_job_id,
      requisitionId: job.requisition_id,
      title: job.title,
      locationText: job.location?.name ?? null,
      postingUrl: isValidHttpUrl(job.absolute_url),
      descriptionHtml: job.content,
      departments: extractNames(job.departments),
      offices: extractNames(job.offices),
      // Never substitute updated_at for publication date.
      publishedAt: job.first_published,
      updatedAt: job.updated_at,
      retrievedAt,
      metadata,
    });
  }

  return {
    ok: true,
    totalReturned: envelope.data.jobs.length,
    opportunities,
    rejectedRecords,
  };
}

export class GreenhouseConnector extends BoardConnector {
  readonly provider = "greenhouse";
  protected buildUrl = buildGreenhouseJobsUrl;
  protected parse = parseGreenhouseJobsResponse;
}
