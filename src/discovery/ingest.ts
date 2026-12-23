import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ShortlistDatabase } from "../db/client.js";
import { canonicalJsonStringify } from "../db/hash.js";
import {
  discoveryRuns,
  discoverySources,
  postingObservations,
  postingVersions,
  sourcePostings,
} from "../db/schema.js";
import type {
  DiscoveryRunStatus,
  DiscoverySourceRow,
  PostingVersionRow,
} from "../db/schema.js";
import { validateWithSchema } from "../schemas.js";
import { isInternshipLikeTitle } from "./classify.js";
import { BoardTokenSchema, SourceProviderSchema } from "./registry.js";
import type { SourceEntry } from "./registry.js";

const ISO_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function isValidIsoTimestamp(value: string): boolean {
  return ISO_DATETIME_REGEX.test(value) && !Number.isNaN(Date.parse(value));
}

const isoTimestampSchema = z
  .string()
  .refine(isValidIsoTimestamp, "Must be a valid ISO-8601 timestamp");

const nonEmptyString = z
  .string()
  .refine((value) => value.trim().length > 0, "Must be a nonempty string");

export const DiscoveredOpportunitySchema = z.object({
  provider: SourceProviderSchema,
  companyKey: nonEmptyString,
  boardToken: BoardTokenSchema,
  externalPostingId: nonEmptyString,
  internalJobId: z.string().min(1).nullable(),
  requisitionId: z.string().min(1).nullable(),
  title: nonEmptyString,
  locationText: z.string().nullable(),
  postingUrl: z.string().nullable(),
  descriptionHtml: z.string().nullable(),
  departments: z.array(z.string()),
  offices: z.array(z.string()),
  publishedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  retrievedAt: isoTimestampSchema,
  metadata: z.record(z.string(), z.unknown()),
});

export const RejectedRecordSchema = z.object({
  index: z.number().int().min(0),
  reasons: z.array(z.string()),
});

export const DiscoverySuccessCaptureSchema = z
  .object({
    ok: z.literal(true),
    provider: SourceProviderSchema,
    companyKey: nonEmptyString,
    displayName: nonEmptyString,
    boardToken: BoardTokenSchema,
    retrievedAt: isoTimestampSchema,
    durationMs: z.number().int().min(0).optional(),
    totalReturned: z.number().int().min(0),
    validCount: z.number().int().min(0),
    rejectedCount: z.number().int().min(0),
    rejectedRecords: z.array(RejectedRecordSchema).default([]),
    opportunities: z.array(DiscoveredOpportunitySchema),
  })
  .superRefine((capture, ctx) => {
    if (capture.validCount !== capture.opportunities.length) {
      ctx.addIssue({
        code: "custom",
        path: ["validCount"],
        message: "validCount must equal opportunities.length",
      });
    }
    if (capture.rejectedCount !== capture.rejectedRecords.length) {
      ctx.addIssue({
        code: "custom",
        path: ["rejectedCount"],
        message: "rejectedCount must equal rejectedRecords.length",
      });
    }
    if (capture.totalReturned !== capture.validCount + capture.rejectedCount) {
      ctx.addIssue({
        code: "custom",
        path: ["totalReturned"],
        message: "totalReturned must equal validCount + rejectedCount",
      });
    }

    const seenExternalIds = new Set<string>();
    for (let i = 0; i < capture.opportunities.length; i += 1) {
      const opp = capture.opportunities[i];
      if (!opp) continue;

      if (opp.provider !== capture.provider) {
        ctx.addIssue({
          code: "custom",
          path: ["opportunities", i, "provider"],
          message: "Posting provider does not match capture provider",
        });
      }
      if (opp.companyKey !== capture.companyKey) {
        ctx.addIssue({
          code: "custom",
          path: ["opportunities", i, "companyKey"],
          message: "Posting companyKey does not match capture companyKey",
        });
      }
      if (opp.boardToken !== capture.boardToken) {
        ctx.addIssue({
          code: "custom",
          path: ["opportunities", i, "boardToken"],
          message: "Posting boardToken does not match capture boardToken",
        });
      }

      if (seenExternalIds.has(opp.externalPostingId)) {
        ctx.addIssue({
          code: "custom",
          path: ["opportunities", i, "externalPostingId"],
          message: "Duplicate externalPostingId within capture",
        });
      } else {
        seenExternalIds.add(opp.externalPostingId);
      }
    }
  });

export const DiscoveryFailureCaptureSchema = z.object({
  ok: z.literal(false),
  provider: SourceProviderSchema,
  companyKey: nonEmptyString,
  displayName: nonEmptyString,
  boardToken: BoardTokenSchema,
  retrievedAt: isoTimestampSchema,
  durationMs: z.number().int().min(0).optional(),
  error: z.object({
    code: nonEmptyString,
    message: nonEmptyString,
    statusCode: z.number().int().nullable(),
    retryable: z.boolean(),
  }),
});

export const DiscoveryCaptureSchema = z.union([
  DiscoverySuccessCaptureSchema,
  DiscoveryFailureCaptureSchema,
]);

export type DiscoveredOpportunityInput = z.infer<
  typeof DiscoveredOpportunitySchema
>;
export type DiscoveryCaptureInput = z.infer<typeof DiscoveryCaptureSchema>;

function sha256Hex(canonical: string): string {
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Deterministic hash of meaningful posting content only.
 * Excludes transient fields (retrievedAt, publishedAt, updatedAt, durationMs, capture metadata).
 */
export function computePostingContentHash(
  opp: DiscoveredOpportunityInput,
): string {
  const meaningful = {
    externalPostingId: opp.externalPostingId,
    internalJobId: opp.internalJobId,
    requisitionId: opp.requisitionId,
    postingUrl: opp.postingUrl,
    title: opp.title,
    locationText: opp.locationText,
    descriptionHtml: opp.descriptionHtml,
    departments: opp.departments,
    offices: opp.offices,
    metadata: opp.metadata,
  };
  return sha256Hex(canonicalJsonStringify(meaningful));
}

/**
 * Deterministic fingerprint for a single discovery capture.
 * Excludes request duration so exact replays deduplicate while new captures
 * at a later retrievedAt remain distinct discovery runs.
 */
export function computeCaptureFingerprint(
  capture: DiscoveryCaptureInput,
): string {
  if (!capture.ok) {
    return sha256Hex(
      canonicalJsonStringify({
        ok: false,
        provider: capture.provider,
        companyKey: capture.companyKey,
        boardToken: capture.boardToken,
        retrievedAt: capture.retrievedAt,
        error: {
          code: capture.error.code,
          statusCode: capture.error.statusCode,
          message: capture.error.message,
        },
      }),
    );
  }

  const sortedItems = [...capture.opportunities]
    .sort((a, b) =>
      a.externalPostingId < b.externalPostingId
        ? -1
        : a.externalPostingId > b.externalPostingId
          ? 1
          : 0,
    )
    .map((opp) => ({
      externalPostingId: opp.externalPostingId,
      contentHash: computePostingContentHash(opp),
      publishedAt: opp.publishedAt,
      updatedAt: opp.updatedAt,
    }));

  return sha256Hex(
    canonicalJsonStringify({
      ok: true,
      provider: capture.provider,
      companyKey: capture.companyKey,
      boardToken: capture.boardToken,
      retrievedAt: capture.retrievedAt,
      totalReturned: capture.totalReturned,
      validCount: capture.validCount,
      rejectedCount: capture.rejectedCount,
      items: sortedItems,
    }),
  );
}

export interface ImportCaptureOptions {
  readonly registry: readonly SourceEntry[];
  readonly dryRun?: boolean;
  readonly importedAt?: string;
}

export interface ImportCaptureStats {
  readonly companyKey: string;
  readonly provider: string;
  readonly boardToken: string;
  readonly status: DiscoveryRunStatus | "duplicate" | "rejected";
  readonly duplicateCapture: boolean;
  readonly dryRun: boolean;
  readonly newSource: boolean;
  readonly newRun: boolean;
  readonly newPostings: number;
  readonly updatedPostings: number;
  readonly unchangedPostings: number;
  readonly newVersions: number;
  readonly observations: number;
}

function validateAgainstRegistry(
  capture: DiscoveryCaptureInput,
  registry: readonly SourceEntry[],
): SourceEntry {
  const entry = registry.find((s) => s.companyKey === capture.companyKey);
  if (!entry) {
    throw new Error(`Unknown registry source: ${capture.companyKey}`);
  }
  if (entry.provider !== capture.provider) {
    throw new Error(
      `Source provider mismatch for ${capture.companyKey}`,
    );
  }
  if (entry.boardToken !== capture.boardToken) {
    throw new Error(
      `Source boardToken mismatch for ${capture.companyKey}`,
    );
  }
  return entry;
}

function getLatestVersionForPosting(
  db: ShortlistDatabase,
  sourcePostingId: number,
): PostingVersionRow | null {
  const row = db
    .select()
    .from(postingVersions)
    .where(eq(postingVersions.sourcePostingId, sourcePostingId))
    .orderBy(desc(postingVersions.version))
    .limit(1)
    .get();
  return row ?? null;
}

export function validateDiscoveryCapture(input: unknown): DiscoveryCaptureInput {
  const res = validateWithSchema(DiscoveryCaptureSchema, input, "capture");
  if (!res.ok) {
    throw new Error(`Invalid discovery capture: ${res.errors.join("; ")}`);
  }
  return res.value;
}

export function importDiscoveryCapture(
  db: ShortlistDatabase,
  rawCapture: unknown,
  options: ImportCaptureOptions,
): ImportCaptureStats {
  const capture = validateDiscoveryCapture(rawCapture);
  const registryEntry = validateAgainstRegistry(capture, options.registry);
  const fingerprint = computeCaptureFingerprint(capture);
  const importedAt = options.importedAt ?? new Date().toISOString();
  const dryRun = options.dryRun ?? false;

  const existingRun = db
    .select({ id: discoveryRuns.id })
    .from(discoveryRuns)
    .where(eq(discoveryRuns.captureFingerprint, fingerprint))
    .get();

  if (existingRun) {
    return {
      companyKey: capture.companyKey,
      provider: capture.provider,
      boardToken: capture.boardToken,
      status: "duplicate",
      duplicateCapture: true,
      dryRun,
      newSource: false,
      newRun: false,
      newPostings: 0,
      updatedPostings: 0,
      unchangedPostings: 0,
      newVersions: 0,
      observations: 0,
    };
  }

  const existingSource = db
    .select()
    .from(discoverySources)
    .where(
      and(
        eq(discoverySources.provider, registryEntry.provider),
        eq(discoverySources.boardToken, registryEntry.boardToken),
      ),
    )
    .get();

  if (existingSource) {
    const latestRun = db
      .select({ retrievedAt: discoveryRuns.retrievedAt })
      .from(discoveryRuns)
      .where(eq(discoveryRuns.sourceId, existingSource.id))
      .orderBy(desc(discoveryRuns.retrievedAt))
      .limit(1)
      .get();

    if (
      latestRun &&
      Date.parse(capture.retrievedAt) < Date.parse(latestRun.retrievedAt)
    ) {
      throw new Error(
        `Out-of-order capture rejected for ${capture.companyKey}: retrievedAt (${capture.retrievedAt}) is older than latest imported (${latestRun.retrievedAt})`,
      );
    }
  }

  const runStatus: DiscoveryRunStatus = !capture.ok
    ? "failed"
    : capture.rejectedCount > 0
      ? "partial"
      : "success";

  if (dryRun) {
    let newPostings = 0;
    let updatedPostings = 0;
    let unchangedPostings = 0;
    let newVersions = 0;
    let observations = 0;

    if (capture.ok) {
      for (const opp of capture.opportunities) {
        observations += 1;
        if (!existingSource) {
          newPostings += 1;
          newVersions += 1;
          continue;
        }
        const existingPosting = db
          .select()
          .from(sourcePostings)
          .where(
            and(
              eq(sourcePostings.sourceId, existingSource.id),
              eq(sourcePostings.externalPostingId, opp.externalPostingId),
            ),
          )
          .get();

        if (!existingPosting) {
          newPostings += 1;
          newVersions += 1;
          continue;
        }

        const latestVersion = getLatestVersionForPosting(db, existingPosting.id);
        const contentHash = computePostingContentHash(opp);
        if (!latestVersion || latestVersion.contentHash !== contentHash) {
          updatedPostings += 1;
          newVersions += 1;
        } else {
          unchangedPostings += 1;
        }
      }
    }

    return {
      companyKey: capture.companyKey,
      provider: capture.provider,
      boardToken: capture.boardToken,
      status: runStatus,
      duplicateCapture: false,
      dryRun: true,
      newSource: !existingSource,
      newRun: true,
      newPostings,
      updatedPostings,
      unchangedPostings,
      newVersions,
      observations,
    };
  }

  return db.transaction((tx) => {
    const executor = tx as unknown as ShortlistDatabase;
    let sourceRow: DiscoverySourceRow;
    let newSource = false;

    const currentSource = executor
      .select()
      .from(discoverySources)
      .where(
        and(
          eq(discoverySources.provider, registryEntry.provider),
          eq(discoverySources.boardToken, registryEntry.boardToken),
        ),
      )
      .get();

    if (currentSource) {
      sourceRow = currentSource;
    } else {
      sourceRow = executor
        .insert(discoverySources)
        .values({
          companyKey: registryEntry.companyKey,
          displayName: registryEntry.displayName,
          provider: registryEntry.provider,
          boardToken: registryEntry.boardToken,
          officialDomain: registryEntry.officialDomain,
          careersUrl: registryEntry.careersUrl,
          mappingProvenance: registryEntry.mappingProvenance,
          mappingReviewedAt: registryEntry.mappingReviewedAt,
          createdAt: importedAt,
          updatedAt: importedAt,
        })
        .returning()
        .get();
      newSource = true;
    }

    const runRow = executor
      .insert(discoveryRuns)
      .values({
        sourceId: sourceRow.id,
        retrievedAt: capture.retrievedAt,
        importedAt,
        captureFingerprint: fingerprint,
        status: runStatus,
        totalReturned: capture.ok ? capture.totalReturned : 0,
        validCount: capture.ok ? capture.validCount : 0,
        rejectedCount: capture.ok ? capture.rejectedCount : 0,
        durationMs: capture.durationMs ?? null,
        errorCode: capture.ok ? null : capture.error.code,
        errorMessage: capture.ok ? null : capture.error.message,
        errorStatusCode: capture.ok ? null : capture.error.statusCode,
      })
      .returning()
      .get();

    if (!capture.ok) {
      return {
        companyKey: capture.companyKey,
        provider: capture.provider,
        boardToken: capture.boardToken,
        status: "failed" as const,
        duplicateCapture: false,
        dryRun: false,
        newSource,
        newRun: true,
        newPostings: 0,
        updatedPostings: 0,
        unchangedPostings: 0,
        newVersions: 0,
        observations: 0,
      };
    }

    let newPostings = 0;
    let updatedPostings = 0;
    let unchangedPostings = 0;
    let newVersions = 0;
    let observations = 0;

    for (const opp of capture.opportunities) {
      const contentHash = computePostingContentHash(opp);
      const rawPayloadJson = canonicalJsonStringify(opp);
      const departmentsJson = canonicalJsonStringify(opp.departments);
      const officesJson = canonicalJsonStringify(opp.offices);
      const metadataJson = canonicalJsonStringify(opp.metadata);

      const existingPosting = executor
        .select()
        .from(sourcePostings)
        .where(
          and(
            eq(sourcePostings.sourceId, sourceRow.id),
            eq(sourcePostings.externalPostingId, opp.externalPostingId),
          ),
        )
        .get();

      let postingId: number;
      let versionRow: PostingVersionRow;

      if (!existingPosting) {
        const insertedPosting = executor
          .insert(sourcePostings)
          .values({
            sourceId: sourceRow.id,
            externalPostingId: opp.externalPostingId,
            internalJobId: opp.internalJobId,
            requisitionId: opp.requisitionId,
            postingUrl: opp.postingUrl,
            firstSeenAt: capture.retrievedAt,
            lastSeenAt: capture.retrievedAt,
            latestPublishedAt: opp.publishedAt,
            latestUpdatedAt: opp.updatedAt,
            lastContentChangedAt: capture.retrievedAt,
          })
          .returning()
          .get();

        postingId = insertedPosting.id;
        versionRow = executor
          .insert(postingVersions)
          .values({
            sourcePostingId: postingId,
            version: 1,
            contentHash,
            capturedAt: capture.retrievedAt,
            externalPostingId: opp.externalPostingId,
            internalJobId: opp.internalJobId,
            requisitionId: opp.requisitionId,
            postingUrl: opp.postingUrl,
            title: opp.title,
            locationText: opp.locationText,
            descriptionHtml: opp.descriptionHtml,
            departmentsJson,
            officesJson,
            metadataJson,
            rawPayloadJson,
          })
          .returning()
          .get();

        newPostings += 1;
        newVersions += 1;
      } else {
        postingId = existingPosting.id;
        const latestVersion = getLatestVersionForPosting(executor, postingId);

        if (!latestVersion || latestVersion.contentHash !== contentHash) {
          const nextVersion = latestVersion ? latestVersion.version + 1 : 1;
          versionRow = executor
            .insert(postingVersions)
            .values({
              sourcePostingId: postingId,
              version: nextVersion,
              contentHash,
              capturedAt: capture.retrievedAt,
              externalPostingId: opp.externalPostingId,
              internalJobId: opp.internalJobId,
              requisitionId: opp.requisitionId,
              postingUrl: opp.postingUrl,
              title: opp.title,
              locationText: opp.locationText,
              descriptionHtml: opp.descriptionHtml,
              departmentsJson,
              officesJson,
              metadataJson,
              rawPayloadJson,
            })
            .returning()
            .get();

          executor
            .update(sourcePostings)
            .set({
              internalJobId: opp.internalJobId,
              requisitionId: opp.requisitionId,
              postingUrl: opp.postingUrl,
              lastSeenAt: capture.retrievedAt,
              latestPublishedAt: opp.publishedAt ?? existingPosting.latestPublishedAt,
              latestUpdatedAt: opp.updatedAt ?? existingPosting.latestUpdatedAt,
              lastContentChangedAt: capture.retrievedAt,
            })
            .where(eq(sourcePostings.id, postingId))
            .run();

          updatedPostings += 1;
          newVersions += 1;
        } else {
          versionRow = latestVersion;
          executor
            .update(sourcePostings)
            .set({
              lastSeenAt: capture.retrievedAt,
              latestPublishedAt: opp.publishedAt ?? existingPosting.latestPublishedAt,
              latestUpdatedAt: opp.updatedAt ?? existingPosting.latestUpdatedAt,
            })
            .where(eq(sourcePostings.id, postingId))
            .run();

          unchangedPostings += 1;
        }
      }

      executor
        .insert(postingObservations)
        .values({
          discoveryRunId: runRow.id,
          sourcePostingId: postingId,
          postingVersionId: versionRow.id,
        })
        .run();
      observations += 1;
    }

    return {
      companyKey: capture.companyKey,
      provider: capture.provider,
      boardToken: capture.boardToken,
      status: runStatus,
      duplicateCapture: false,
      dryRun: false,
      newSource,
      newRun: true,
      newPostings,
      updatedPostings,
      unchangedPostings,
      newVersions,
      observations,
    };
  });
}

export interface DiscoverySourceStats {
  readonly companyKey: string;
  readonly displayName: string;
  readonly provider: string;
  readonly boardToken: string;
  readonly runsSuccess: number;
  readonly runsPartial: number;
  readonly runsFailed: number;
  readonly distinctPostings: number;
  readonly totalVersions: number;
  readonly totalObservations: number;
  readonly missingRequisitionIds: number;
  readonly distinctInternalJobIds: number;
  readonly internshipLikeTitles: number;
}

export interface DiscoveryStatsSummary {
  readonly totalSources: number;
  readonly runsSuccess: number;
  readonly runsPartial: number;
  readonly runsFailed: number;
  readonly totalPostings: number;
  readonly totalVersions: number;
  readonly totalObservations: number;
  readonly missingRequisitionIds: number;
  readonly distinctSourceScopedInternalIds: number;
  readonly internshipLikeTitles: number;
  readonly bySource: readonly DiscoverySourceStats[];
}

export function getDiscoveryStats(
  db: ShortlistDatabase,
): DiscoveryStatsSummary {
  const sources = db.select().from(discoverySources).all();
  const runs = db.select().from(discoveryRuns).all();
  const postings = db.select().from(sourcePostings).all();
  const versions = db.select().from(postingVersions).all();
  const observations = db.select().from(postingObservations).all();

  const postingToSource = new Map<number, number>();
  const runToSource = new Map<number, number>();
  for (const p of postings) postingToSource.set(p.id, p.sourceId);
  for (const r of runs) runToSource.set(r.id, r.sourceId);

  const latestVersionByPosting = new Map<number, PostingVersionRow>();
  for (const v of versions) {
    const existing = latestVersionByPosting.get(v.sourcePostingId);
    if (!existing || v.version > existing.version) {
      latestVersionByPosting.set(v.sourcePostingId, v);
    }
  }

  const bySource: DiscoverySourceStats[] = [];
  let totalRunsSuccess = 0;
  let totalRunsPartial = 0;
  let totalRunsFailed = 0;
  let totalMissingReq = 0;
  let totalDistinctInternal = 0;
  let totalInternshipLike = 0;

  for (const s of sources) {
    const sRuns = runs.filter((r) => r.sourceId === s.id);
    const runsSuccess = sRuns.filter((r) => r.status === "success").length;
    const runsPartial = sRuns.filter((r) => r.status === "partial").length;
    const runsFailed = sRuns.filter((r) => r.status === "failed").length;

    const sPostings = postings.filter((p) => p.sourceId === s.id);
    const sVersions = versions.filter(
      (v) => postingToSource.get(v.sourcePostingId) === s.id,
    );
    const sObs = observations.filter(
      (o) => runToSource.get(o.discoveryRunId) === s.id,
    );
    const missingRequisitionIds = sPostings.filter(
      (p) => p.requisitionId === null,
    ).length;
    const internalIds = new Set<string>();
    let internshipLikeTitles = 0;

    for (const p of sPostings) {
      if (p.internalJobId !== null) {
        internalIds.add(p.internalJobId);
      }
      const latest = latestVersionByPosting.get(p.id);
      if (latest && isInternshipLikeTitle(latest.title)) {
        internshipLikeTitles += 1;
      }
    }

    totalRunsSuccess += runsSuccess;
    totalRunsPartial += runsPartial;
    totalRunsFailed += runsFailed;
    totalMissingReq += missingRequisitionIds;
    totalDistinctInternal += internalIds.size;
    totalInternshipLike += internshipLikeTitles;

    bySource.push({
      companyKey: s.companyKey,
      displayName: s.displayName,
      provider: s.provider,
      boardToken: s.boardToken,
      runsSuccess,
      runsPartial,
      runsFailed,
      distinctPostings: sPostings.length,
      totalVersions: sVersions.length,
      totalObservations: sObs.length,
      missingRequisitionIds,
      distinctInternalJobIds: internalIds.size,
      internshipLikeTitles,
    });
  }

  return {
    totalSources: sources.length,
    runsSuccess: totalRunsSuccess,
    runsPartial: totalRunsPartial,
    runsFailed: totalRunsFailed,
    totalPostings: postings.length,
    totalVersions: versions.length,
    totalObservations: observations.length,
    missingRequisitionIds: totalMissingReq,
    distinctSourceScopedInternalIds: totalDistinctInternal,
    internshipLikeTitles: totalInternshipLike,
    bySource,
  };
}
