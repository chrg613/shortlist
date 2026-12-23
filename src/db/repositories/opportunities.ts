import { and, asc, desc, eq } from "drizzle-orm";
import { JobSchema, validateWithSchema } from "../../schemas.js";
import type { Job } from "../../schemas.js";
import type { ShortlistDatabase } from "../client.js";
import {
  canonicalJsonStringify,
  hashJobSnapshot,
  normalizeRequisitionIdentity,
} from "../hash.js";
import { jobSnapshots, opportunities } from "../schema.js";
import type {
  CompanyRow,
  JobSnapshotRow,
  LifecycleStatus,
  OpportunityRow,
} from "../schema.js";
import {
  getCompanyByNormalizedName,
  getOrCreateCompany,
} from "./companies.js";

export interface ImportOpportunityInput {
  readonly job: Job;
  readonly sourceUrl?: string | null;
  readonly lifecycleStatus?: LifecycleStatus;
  readonly officialDomain?: string | null;
  readonly capturedAt?: string;
}

export interface ImportOpportunityResult {
  readonly company: CompanyRow;
  readonly opportunity: OpportunityRow;
  readonly snapshot: JobSnapshotRow;
  readonly companyCreated: boolean;
  readonly opportunityCreated: boolean;
  readonly snapshotCreated: boolean;
}

export function getOpportunityByIdentity(
  db: ShortlistDatabase,
  employer: string,
  requisition: string,
): OpportunityRow | null {
  const company = getCompanyByNormalizedName(db, employer);
  if (!company) {
    return null;
  }
  const normalizedReq = normalizeRequisitionIdentity(requisition);
  const row = db
    .select()
    .from(opportunities)
    .where(
      and(
        eq(opportunities.companyId, company.id),
        eq(opportunities.normalizedRequisition, normalizedReq),
      ),
    )
    .get();
  return row ?? null;
}

export function getLatestSnapshot(
  db: ShortlistDatabase,
  opportunityId: number,
): JobSnapshotRow | null {
  const row = db
    .select()
    .from(jobSnapshots)
    .where(eq(jobSnapshots.opportunityId, opportunityId))
    .orderBy(desc(jobSnapshots.version))
    .limit(1)
    .get();
  return row ?? null;
}

export function getSnapshotHistory(
  db: ShortlistDatabase,
  opportunityId: number,
): JobSnapshotRow[] {
  return db
    .select()
    .from(jobSnapshots)
    .where(eq(jobSnapshots.opportunityId, opportunityId))
    .orderBy(asc(jobSnapshots.version))
    .all();
}

export function parseSnapshotPayload(snapshot: JobSnapshotRow): Job {
  const parsed: unknown = JSON.parse(snapshot.payloadJson);
  const result = validateWithSchema(JobSchema, parsed, "snapshot.payload");
  if (!result.ok) {
    throw new Error(`Invalid snapshot payload: ${result.errors.join("; ")}`);
  }
  return result.value;
}

export function importOpportunitySnapshot(
  db: ShortlistDatabase,
  input: ImportOpportunityInput,
): ImportOpportunityResult {
  const validation = validateWithSchema(JobSchema, input.job, "job");
  if (!validation.ok) {
    throw new Error(`Invalid job input: ${validation.errors.join("; ")}`);
  }
  const job = validation.value;
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const normalizedRequisition = normalizeRequisitionIdentity(job.requisition);
  const payloadJson = canonicalJsonStringify(job);
  const contentHash = hashJobSnapshot(job);

  return db.transaction((tx) => {
    // Drizzle transaction handle exposes the same query API as BetterSQLite3Database.
    const executor = tx as unknown as ShortlistDatabase;
    const { company, created: companyCreated } = getOrCreateCompany(executor, {
      displayName: job.employer,
      ...(input.officialDomain !== undefined
        ? { officialDomain: input.officialDomain }
        : {}),
      now: capturedAt,
    });

    const existingOpp = executor
      .select()
      .from(opportunities)
      .where(
        and(
          eq(opportunities.companyId, company.id),
          eq(opportunities.normalizedRequisition, normalizedRequisition),
        ),
      )
      .get();

    let opportunity: OpportunityRow;
    let opportunityCreated = false;

    if (existingOpp) {
      opportunity = executor
        .update(opportunities)
        .set({
          lastSeenAt: capturedAt,
          ...(input.sourceUrl !== undefined && input.sourceUrl !== null
            ? { sourceUrl: input.sourceUrl }
            : {}),
          ...(input.lifecycleStatus !== undefined
            ? { lifecycleStatus: input.lifecycleStatus }
            : {}),
        })
        .where(eq(opportunities.id, existingOpp.id))
        .returning()
        .get();
    } else {
      opportunity = executor
        .insert(opportunities)
        .values({
          companyId: company.id,
          requisition: job.requisition.trim(),
          normalizedRequisition,
          sourceUrl: input.sourceUrl ?? null,
          firstSeenAt: capturedAt,
          lastSeenAt: capturedAt,
          lifecycleStatus: input.lifecycleStatus ?? "unknown",
        })
        .returning()
        .get();
      opportunityCreated = true;
    }

    // Compare strictly against the latest snapshot version (A -> B -> A yields 3 versions).
    const latest = getLatestSnapshot(executor, opportunity.id);
    if (latest && latest.contentHash === contentHash) {
      return {
        company,
        opportunity,
        snapshot: latest,
        companyCreated,
        opportunityCreated,
        snapshotCreated: false,
      };
    }

    const nextVersion = latest ? latest.version + 1 : 1;
    const snapshot = executor
      .insert(jobSnapshots)
      .values({
        opportunityId: opportunity.id,
        version: nextVersion,
        payloadJson,
        contentHash,
        capturedAt,
      })
      .returning()
      .get();

    return {
      company,
      opportunity,
      snapshot,
      companyCreated,
      opportunityCreated,
      snapshotCreated: true,
    };
  });
}
