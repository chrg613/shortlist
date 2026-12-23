import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { and, count, eq } from "drizzle-orm";
import {
  HistorySchema,
  JobsSchema,
  ProfileSchema,
  validateWithSchema,
} from "../schemas.js";
import type { Job } from "../schemas.js";
import { triageJobs } from "../triage.js";
import { DEFAULT_DEMO_DB_PATH, openDatabase, runMigrations } from "./client.js";
import type { ShortlistDatabase } from "./client.js";
import {
  normalizeEmployerIdentity,
  normalizeRequisitionIdentity,
} from "./hash.js";
import {
  getApplicationByOpportunity,
  getOpportunityByIdentity,
  importOpportunitySnapshot,
  recordApplication,
  saveEvaluation,
} from "./repositories/index.js";
import {
  applicationEvents,
  applications,
  companies,
  evaluations,
  jobSnapshots,
  opportunities,
} from "./schema.js";

export const DEMO_POLICY_VERSION = "sprint1-v1";
export const DEMO_PROFILE_VERSION = "demo-v1";
export const DEMO_SEED_TIMESTAMP = "2026-12-20T00:00:00.000Z";

export interface TableCounts {
  readonly companies: number;
  readonly opportunities: number;
  readonly job_snapshots: number;
  readonly evaluations: number;
  readonly applications: number;
  readonly application_events: number;
}

export function getTableCounts(db: ShortlistDatabase): TableCounts {
  const countTable = (
    table:
      | typeof companies
      | typeof opportunities
      | typeof jobSnapshots
      | typeof evaluations
      | typeof applications
      | typeof applicationEvents,
  ): number => {
    const row = db.select({ total: count() }).from(table).get();
    return row ? Number(row.total) : 0;
  };

  return {
    companies: countTable(companies),
    opportunities: countTable(opportunities),
    job_snapshots: countTable(jobSnapshots),
    evaluations: countTable(evaluations),
    applications: countTable(applications),
    application_events: countTable(applicationEvents),
  };
}

function selectCanonicalJobsForSeed(jobs: readonly Job[]): Job[] {
  // Choose one canonical row per normalized (employer, requisition) so repeated
  // demo seeding is strictly idempotent: prefer first official non-blocked row,
  // otherwise keep the first row seen for that identity.
  const selected = new Map<string, Job>();
  for (const job of jobs) {
    const key = `${normalizeEmployerIdentity(job.employer)}\0${normalizeRequisitionIdentity(job.requisition)}`;
    const existing = selected.get(key);
    if (!existing) {
      selected.set(key, job);
      continue;
    }
    const existingPreferred =
      existing.risk === "none" && existing.source === "official";
    const candidatePreferred = job.risk === "none" && job.source === "official";
    if (!existingPreferred && candidatePreferred) {
      selected.set(key, job);
    }
  }
  return [...selected.values()];
}

export function seedDemoDatabase(
  db: ShortlistDatabase,
  examplesDir: string = resolve(process.cwd(), "examples"),
): TableCounts {
  const profileRaw: unknown = JSON.parse(
    readFileSync(resolve(examplesDir, "demo.json"), "utf8"),
  );
  const jobsRaw: unknown = JSON.parse(
    readFileSync(resolve(examplesDir, "jobs.json"), "utf8"),
  );
  const historyRaw: unknown = JSON.parse(
    readFileSync(resolve(examplesDir, "history.json"), "utf8"),
  );

  const profileRes = validateWithSchema(ProfileSchema, profileRaw, "profile");
  if (!profileRes.ok) {
    throw new Error(`Invalid demo profile: ${profileRes.errors.join("; ")}`);
  }
  const jobsRes = validateWithSchema(JobsSchema, jobsRaw, "jobs");
  if (!jobsRes.ok) {
    throw new Error(`Invalid demo jobs: ${jobsRes.errors.join("; ")}`);
  }
  const historyRes = validateWithSchema(HistorySchema, historyRaw, "history");
  if (!historyRes.ok) {
    throw new Error(`Invalid demo history: ${historyRes.errors.join("; ")}`);
  }

  const profile = profileRes.value;
  const canonicalJobs = selectCanonicalJobsForSeed(jobsRes.value);
  const history = historyRes.value;

  const decisions = triageJobs(profile, canonicalJobs, history);
  const decisionsById = new Map(decisions.map((row) => [row.id, row]));

  for (const job of canonicalJobs) {
    const imported = importOpportunitySnapshot(db, {
      job,
      sourceUrl: null,
      lifecycleStatus: "unknown",
      capturedAt: DEMO_SEED_TIMESTAMP,
    });

    const decisionRow = decisionsById.get(job.id);
    if (!decisionRow) {
      continue;
    }

    const existingEval = db
      .select({ id: evaluations.id })
      .from(evaluations)
      .where(
        and(
          eq(evaluations.snapshotId, imported.snapshot.id),
          eq(evaluations.policyVersion, DEMO_POLICY_VERSION),
          eq(evaluations.profileVersion, DEMO_PROFILE_VERSION),
        ),
      )
      .get();

    if (!existingEval) {
      saveEvaluation(db, {
        snapshotId: imported.snapshot.id,
        decisionRow,
        policyVersion: DEMO_POLICY_VERSION,
        profileVersion: DEMO_PROFILE_VERSION,
        evaluatedAt: DEMO_SEED_TIMESTAMP,
      });
    }
  }

  for (const entry of history) {
    const opp = getOpportunityByIdentity(db, entry.employer, entry.requisition);
    if (!opp) {
      continue;
    }
    const existingApp = getApplicationByOpportunity(db, opp.id);
    if (existingApp) {
      continue;
    }
    recordApplication(db, {
      opportunityId: opp.id,
      status: entry.status,
      submittedAt: entry.submitted_on,
      occurredAt: entry.submitted_on ?? DEMO_SEED_TIMESTAMP,
      note: "Imported from synthetic demo history",
    });
  }

  return getTableCounts(db);
}

function parseDbPath(argv: readonly string[]): string {
  let dbPath = DEFAULT_DEMO_DB_PATH;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Missing value for --db");
      }
      dbPath = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }
  return dbPath;
}

function main(argv: readonly string[]): number {
  let conn: ReturnType<typeof openDatabase> | null = null;
  try {
    const dbPath = parseDbPath(argv);
    conn = openDatabase(dbPath);
    runMigrations(conn.db);
    const counts = seedDemoDatabase(conn.db);
    process.stdout.write(
      `${JSON.stringify({ db: dbPath, counts }, null, 2)}\n`,
    );
    return 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  } finally {
    conn?.close();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint) {
  process.exitCode = main(process.argv.slice(2));
}
