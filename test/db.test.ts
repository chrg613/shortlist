import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { openDatabase, runMigrations } from "../src/db/client.js";
import { canonicalJsonStringify, hashJobSnapshot } from "../src/db/hash.js";
import {
  getApplicationByOpportunity,
  getApplicationHistory,
  getCompanyByNormalizedName,
  getEvaluationsForSnapshot,
  getLatestSnapshot,
  getOpportunityByIdentity,
  getOrCreateCompany,
  getSnapshotHistory,
  importOpportunitySnapshot,
  parseSnapshotPayload,
  recordApplication,
  recordApplicationStatusChange,
  saveEvaluation,
} from "../src/db/repositories/index.js";
import {
  applicationEvents,
  applications,
  companies,
  evaluations,
  jobSnapshots,
  opportunities,
} from "../src/db/schema.js";
import { getTableCounts, seedDemoDatabase } from "../src/db/seed-demo.js";
import { JobsSchema, ProfileSchema, validateWithSchema } from "../src/schemas.js";
import type { Job } from "../src/schemas.js";
import { triageJobs } from "../src/triage.js";

function createTestDb() {
  const conn = openDatabase(":memory:");
  runMigrations(conn.db);
  return conn;
}

function sampleJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "A",
    employer: "River Atlas",
    requisition: "A-01",
    market: "IN",
    title: "Geospatial intern",
    year: 2027,
    source: "official",
    risk: "none",
    ppo: "unknown",
    pay: "monthly_inr",
    amount_inr: 35000,
    grad_years: null,
    requires: [],
    skills: ["python", "postgis", "sql"],
    ...overrides,
  };
}

describe("database migrations and constraints", () => {
  it("1. migrates cleanly from an empty database", () => {
    const conn = createTestDb();
    try {
      const tables = conn.sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name",
        )
        .all() as Array<{ name: string }>;
      assert.deepEqual(
        tables.map((t) => t.name),
        [
          "application_events",
          "applications",
          "companies",
          "discovery_runs",
          "discovery_sources",
          "evaluations",
          "job_snapshots",
          "normalized_postings",
          "opportunities",
          "posting_observations",
          "posting_versions",
          "source_postings",
        ],
      );
      assert.deepEqual(getTableCounts(conn.db), {
        companies: 0,
        opportunities: 0,
        job_snapshots: 0,
        evaluations: 0,
        applications: 0,
        application_events: 0,
      });
    } finally {
      conn.close();
    }
  });

  it("2. prevents duplicate employers with normalized identity and unique index", () => {
    const conn = createTestDb();
    try {
      const first = getOrCreateCompany(conn.db, {
        displayName: "River Atlas",
        now: "2026-12-20T01:00:00.000Z",
      });
      assert.equal(first.created, true);
      assert.equal(first.company.verificationStatus, "unverified");

      const second = getOrCreateCompany(conn.db, {
        displayName: "  river atlas  ",
        now: "2026-12-20T02:00:00.000Z",
      });
      assert.equal(second.created, false);
      assert.equal(second.company.id, first.company.id);

      assert.throws(() => {
        conn.db
          .insert(companies)
          .values({
            displayName: "RIVER ATLAS",
            normalizedName: "river atlas",
            officialDomain: null,
            verificationStatus: "unverified",
            createdAt: "2026-12-20T03:00:00.000Z",
            updatedAt: "2026-12-20T03:00:00.000Z",
          })
          .run();
      });
      assert.equal(
        getCompanyByNormalizedName(conn.db, " RIVER ATLAS ")?.id,
        first.company.id,
      );
    } finally {
      conn.close();
    }
  });

  it("3. prevents duplicate opportunities for the same normalized company + requisition", () => {
    const conn = createTestDb();
    try {
      const imported = importOpportunitySnapshot(conn.db, {
        job: sampleJob(),
        capturedAt: "2026-12-20T01:00:00.000Z",
      });

      assert.throws(() => {
        conn.db
          .insert(opportunities)
          .values({
            companyId: imported.company.id,
            requisition: " a-01 ",
            normalizedRequisition: "a-01",
            sourceUrl: null,
            firstSeenAt: "2026-12-20T02:00:00.000Z",
            lastSeenAt: "2026-12-20T02:00:00.000Z",
            lifecycleStatus: "active",
          })
          .run();
      });

      const found = getOpportunityByIdentity(
        conn.db,
        " river atlas ",
        " a-01 ",
      );
      assert.equal(found?.id, imported.opportunity.id);
    } finally {
      conn.close();
    }
  });

  it("11. enforces SQLite foreign keys on inserts and deletes", () => {
    const conn = createTestDb();
    try {
      const fkRow = conn.sqlite.pragma("foreign_keys", { simple: true });
      assert.equal(fkRow, 1);

      assert.throws(() => {
        conn.db
          .insert(opportunities)
          .values({
            companyId: 9999,
            requisition: "X-01",
            normalizedRequisition: "x-01",
            sourceUrl: null,
            firstSeenAt: "2026-12-20T01:00:00.000Z",
            lastSeenAt: "2026-12-20T01:00:00.000Z",
            lifecycleStatus: "unknown",
          })
          .run();
      });

      assert.throws(() => {
        conn.db
          .insert(jobSnapshots)
          .values({
            opportunityId: 9999,
            version: 1,
            payloadJson: "{}",
            contentHash: "a".repeat(64),
            capturedAt: "2026-12-20T01:00:00.000Z",
          })
          .run();
      });

      assert.throws(() => {
        conn.db
          .insert(evaluations)
          .values({
            snapshotId: 9999,
            decision: "REVIEW",
            reasonsJson: "[]",
            questionsJson: "[]",
            matchesJson: "{}",
            gapsJson: "[]",
            policyVersion: "sprint1-v1",
            profileVersion: null,
            evaluatedAt: "2026-12-20T01:00:00.000Z",
          })
          .run();
      });

      assert.throws(() => {
        conn.db
          .insert(applications)
          .values({
            opportunityId: 9999,
            status: "submitted",
            submittedAt: null,
            createdAt: "2026-12-20T01:00:00.000Z",
            updatedAt: "2026-12-20T01:00:00.000Z",
          })
          .run();
      });

      assert.throws(() => {
        conn.db
          .insert(applicationEvents)
          .values({
            applicationId: 9999,
            eventType: "submitted",
            occurredAt: "2026-12-20T01:00:00.000Z",
            note: null,
          })
          .run();
      });

      const imported = importOpportunitySnapshot(conn.db, {
        job: sampleJob(),
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      assert.throws(() => {
        conn.sqlite
          .prepare("DELETE FROM companies WHERE id = ?")
          .run(imported.company.id);
      });
    } finally {
      conn.close();
    }
  });
});

describe("snapshot versioning and deterministic hashing", () => {
  it("4. keeps repeated identical imports idempotent and ignores transient metadata", () => {
    const conn = createTestDb();
    try {
      const first = importOpportunitySnapshot(conn.db, {
        job: sampleJob({ id: "ROW-1" }),
        sourceUrl: "https://example.invalid/jobs/a-01",
        lifecycleStatus: "active",
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      assert.equal(first.companyCreated, true);
      assert.equal(first.opportunityCreated, true);
      assert.equal(first.snapshotCreated, true);
      assert.equal(first.snapshot.version, 1);

      const second = importOpportunitySnapshot(conn.db, {
        job: sampleJob({
          id: "ROW-99",
          employer: " river atlas ",
          requisition: " a-01 ",
        }),
        sourceUrl: "https://example.invalid/jobs/a-01?ref=2",
        lifecycleStatus: "active",
        capturedAt: "2026-12-20T05:00:00.000Z",
      });
      // Different whitespace/casing in employer/requisition changes canonical fields.
      assert.equal(second.opportunity.id, first.opportunity.id);
      assert.equal(second.company.id, first.company.id);

      // Re-importing the exact same job with different transient metadata creates NO new snapshot.
      const third = importOpportunitySnapshot(conn.db, {
        job: sampleJob({ id: "DIFFERENT-BATCH-ID" }),
        sourceUrl: "https://example.invalid/jobs/a-01?utm=test",
        lifecycleStatus: "unknown",
        capturedAt: "2026-12-20T09:00:00.000Z",
      });
      const historyBefore = getSnapshotHistory(conn.db, first.opportunity.id);
      const fourth = importOpportunitySnapshot(conn.db, {
        job: sampleJob({ id: "ANOTHER-BATCH-ID" }),
        sourceUrl: null,
        lifecycleStatus: "closed",
        capturedAt: "2026-12-20T10:00:00.000Z",
      });
      assert.equal(fourth.snapshotCreated, false);
      assert.equal(fourth.snapshot.id, third.snapshot.id);
      assert.equal(
        getSnapshotHistory(conn.db, first.opportunity.id).length,
        historyBefore.length,
      );
      assert.equal(fourth.opportunity.lastSeenAt, "2026-12-20T10:00:00.000Z");

      // Deterministic key order in canonical JSON serialization.
      assert.equal(
        canonicalJsonStringify({ b: 1, a: { d: 2, c: 3 } }),
        canonicalJsonStringify({ a: { c: 3, d: 2 }, b: 1 }),
      );
    } finally {
      conn.close();
    }
  });

  it("5, 6, 7. versions changed jobs, preserves history unchanged, and supports A-to-B-to-A", () => {
    const conn = createTestDb();
    try {
      const jobA = sampleJob({ title: "Geospatial intern v1", amount_inr: 35000 });
      const jobB = sampleJob({ title: "Geospatial intern v2", amount_inr: 45000 });

      const v1 = importOpportunitySnapshot(conn.db, {
        job: jobA,
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      const v2 = importOpportunitySnapshot(conn.db, {
        job: jobB,
        capturedAt: "2026-12-20T02:00:00.000Z",
      });
      const v3 = importOpportunitySnapshot(conn.db, {
        job: jobA,
        capturedAt: "2026-12-20T03:00:00.000Z",
      });

      assert.equal(v1.snapshot.version, 1);
      assert.equal(v2.snapshot.version, 2);
      assert.equal(v3.snapshot.version, 3);
      assert.equal(v1.snapshotCreated, true);
      assert.equal(v2.snapshotCreated, true);
      assert.equal(v3.snapshotCreated, true);

      const history = getSnapshotHistory(conn.db, v1.opportunity.id);
      assert.equal(history.length, 3);
      assert.deepEqual(
        history.map((s) => s.version),
        [1, 2, 3],
      );
      const [h1, h2, h3] = history;
      assert.ok(h1 && h2 && h3);
      assert.equal(h1.contentHash, hashJobSnapshot(jobA));
      assert.equal(h2.contentHash, hashJobSnapshot(jobB));
      assert.equal(h3.contentHash, hashJobSnapshot(jobA));
      assert.notEqual(h1.contentHash, h2.contentHash);
      assert.equal(parseSnapshotPayload(h1).title, "Geospatial intern v1");
      assert.equal(parseSnapshotPayload(h2).title, "Geospatial intern v2");
      assert.equal(parseSnapshotPayload(h3).title, "Geospatial intern v1");
      assert.equal(getLatestSnapshot(conn.db, v1.opportunity.id)?.version, 3);
    } finally {
      conn.close();
    }
  });
});

describe("evaluations, applications, and transactions", () => {
  it("8. persists evaluations linked to a snapshot without storing raw profile data", () => {
    const conn = createTestDb();
    try {
      const profileRaw: unknown = JSON.parse(
        readFileSync(resolve(process.cwd(), "examples/demo.json"), "utf8"),
      );
      const profileRes = validateWithSchema(ProfileSchema, profileRaw, "profile");
      if (!profileRes.ok) assert.fail(profileRes.errors.join(", "));

      const job = sampleJob({ skills: ["python", "postgis", "sql", "routing"] });
      const imported = importOpportunitySnapshot(conn.db, {
        job,
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      const [decisionRow] = triageJobs(profileRes.value, [job]);
      if (!decisionRow) assert.fail("Expected decision row");

      const saved = saveEvaluation(conn.db, {
        snapshotId: imported.snapshot.id,
        decisionRow,
        policyVersion: "sprint1-v1",
        profileVersion: "opaque-profile-hash-001",
        evaluatedAt: "2026-12-20T01:05:00.000Z",
      });

      assert.equal(saved.decision, "SHORTLIST");
      assert.equal(saved.policyVersion, "sprint1-v1");
      assert.equal(saved.profileVersion, "opaque-profile-hash-001");
      assert.deepEqual(JSON.parse(saved.gapsJson), ["routing"]);
      assert.deepEqual(JSON.parse(saved.matchesJson), {
        postgis: ["e1"],
        python: ["e1", "e3"],
        sql: ["e1"],
      });

      const list = getEvaluationsForSnapshot(conn.db, imported.snapshot.id);
      assert.equal(list.length, 1);

      const columns = conn.sqlite
        .prepare("PRAGMA table_info('evaluations')")
        .all() as Array<{ name: string }>;
      const colNames = columns.map((c) => c.name);
      assert.equal(colNames.includes("raw_profile"), false);
      assert.equal(colNames.includes("resume"), false);
    } finally {
      conn.close();
    }
  });

  it("9, 10. prevents duplicate applications and preserves append-only event history", () => {
    const conn = createTestDb();
    try {
      const imported = importOpportunitySnapshot(conn.db, {
        job: sampleJob(),
        capturedAt: "2026-12-20T01:00:00.000Z",
      });

      const created = recordApplication(conn.db, {
        opportunityId: imported.opportunity.id,
        status: "submitted",
        submittedAt: "2026-12-20T02:00:00.000Z",
        occurredAt: "2026-12-20T02:00:00.000Z",
        note: "Initial submission",
      });
      assert.equal(created.application.status, "submitted");
      assert.equal(created.event.eventType, "submitted");

      // Duplicate application for the same opportunity must fail.
      assert.throws(() => {
        recordApplication(conn.db, {
          opportunityId: imported.opportunity.id,
          status: "submitted",
        });
      });

      const transitions = [
        "assessment",
        "interview",
        "offer",
        "withdrawn",
        "rejected",
      ] as const;
      for (let i = 0; i < transitions.length; i += 1) {
        const status = transitions[i];
        if (!status) continue;
        recordApplicationStatusChange(conn.db, {
          applicationId: created.application.id,
          status,
          occurredAt: `2026-12-2${i + 1}T10:00:00.000Z`,
          note: `Moved to ${status}`,
        });
      }

      const history = getApplicationHistory(conn.db, created.application.id);
      assert.ok(history);
      assert.equal(history.application.status, "rejected");
      assert.equal(
        history.application.submittedAt,
        "2026-12-20T02:00:00.000Z",
      );
      assert.deepEqual(
        history.events.map((e) => e.eventType),
        ["submitted", "assessment", "interview", "offer", "withdrawn", "rejected"],
      );
      assert.equal(
        getApplicationByOpportunity(conn.db, imported.opportunity.id)?.id,
        created.application.id,
      );
    } finally {
      conn.close();
    }
  });

  it("12. rolls back multi-table writes on failure", () => {
    const conn = createTestDb();
    try {
      assert.throws(() => {
        conn.db.transaction((tx) => {
          const company = tx
            .insert(companies)
            .values({
              displayName: "Rollback Corp",
              normalizedName: "rollback corp",
              officialDomain: null,
              verificationStatus: "unverified",
              createdAt: "2026-12-20T01:00:00.000Z",
              updatedAt: "2026-12-20T01:00:00.000Z",
            })
            .returning()
            .get();

          tx.insert(opportunities)
            .values({
              companyId: company.id,
              requisition: "RB-1",
              normalizedRequisition: "rb-1",
              sourceUrl: null,
              firstSeenAt: "2026-12-20T01:00:00.000Z",
              lastSeenAt: "2026-12-20T01:00:00.000Z",
              lifecycleStatus: "unknown",
            })
            .run();

          throw new Error("Simulated failure inside transaction");
        });
      });

      assert.deepEqual(getTableCounts(conn.db), {
        companies: 0,
        opportunities: 0,
        job_snapshots: 0,
        evaluations: 0,
        applications: 0,
        application_events: 0,
      });

      // Invalid job input fails without partial company/opportunity creation.
      const invalidJobs = validateWithSchema(JobsSchema, [{}], "jobs");
      assert.equal(invalidJobs.ok, false);
      assert.throws(() => {
        importOpportunitySnapshot(conn.db, {
          job: { ...sampleJob(), pay: "monthly_inr", amount_inr: null },
        });
      });
      assert.equal(getTableCounts(conn.db).companies, 0);
    } finally {
      conn.close();
    }
  });
});

describe("demo seeding and file persistence", () => {
  it("13. seeds demo data idempotently with identical row counts on rerun", () => {
    const conn = createTestDb();
    try {
      const firstCounts = seedDemoDatabase(conn.db);
      const secondCounts = seedDemoDatabase(conn.db);

      assert.deepEqual(firstCounts, {
        companies: 9,
        opportunities: 10,
        job_snapshots: 10,
        evaluations: 10,
        applications: 1,
        application_events: 1,
      });
      assert.deepEqual(secondCounts, firstCounts);
    } finally {
      conn.close();
    }
  });

  it("15. regression: preserves official A over duplicate F, official J over unverified I, keeps BLOCK blocked, and marks B applied", () => {
    const conn = createTestDb();
    try {
      seedDemoDatabase(conn.db);

      const oppA = getOpportunityByIdentity(conn.db, "River Atlas", "A-01");
      assert.ok(oppA);
      const snapA = getLatestSnapshot(conn.db, oppA.id);
      assert.ok(snapA);
      const payloadA = parseSnapshotPayload(snapA);
      assert.equal(payloadA.id, "A");
      assert.equal(payloadA.title, "Geospatial intern");
      assert.equal(payloadA.source, "official");
      const [evalA] = getEvaluationsForSnapshot(conn.db, snapA.id);
      assert.equal(evalA?.decision, "SHORTLIST");

      const oppJ = getOpportunityByIdentity(conn.db, "Maybe Maps", "M-01");
      assert.ok(oppJ);
      const snapJ = getLatestSnapshot(conn.db, oppJ.id);
      assert.ok(snapJ);
      const payloadJ = parseSnapshotPayload(snapJ);
      assert.equal(payloadJ.id, "J");
      assert.equal(payloadJ.source, "official");
      assert.equal(payloadJ.pay, "monthly_inr");
      assert.equal(payloadJ.amount_inr, 35000);
      const [evalJ] = getEvaluationsForSnapshot(conn.db, snapJ.id);
      assert.equal(evalJ?.decision, "SHORTLIST");

      for (const [employer, req] of [
        ["Fast Placement", "E-01"],
        ["Echo Works", "K-01"],
      ] as const) {
        const opp = getOpportunityByIdentity(conn.db, employer, req);
        assert.ok(opp);
        const snap = getLatestSnapshot(conn.db, opp.id);
        assert.ok(snap);
        const [ev] = getEvaluationsForSnapshot(conn.db, snap.id);
        assert.equal(ev?.decision, "BLOCK");
      }

      const oppB = getOpportunityByIdentity(conn.db, "Kite Systems", "B-01");
      assert.ok(oppB);
      const snapB = getLatestSnapshot(conn.db, oppB.id);
      assert.ok(snapB);
      const [evalB] = getEvaluationsForSnapshot(conn.db, snapB.id);
      assert.equal(evalB?.decision, "ALREADY_APPLIED");
      const appB = getApplicationByOpportunity(conn.db, oppB.id);
      assert.ok(appB);
      assert.equal(appB.status, "submitted");
    } finally {
      conn.close();
    }
  });

  it("14. persists all data after closing and reopening a file-backed SQLite database", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "shortlist-db-test-"));
    const dbPath = join(tempDir, "shortlist-test.db");
    try {
      const conn1 = openDatabase(dbPath);
      try {
        runMigrations(conn1.db);
        const mode = conn1.sqlite.pragma("journal_mode", { simple: true });
        assert.equal(mode, "wal");
        seedDemoDatabase(conn1.db);
      } finally {
        conn1.close();
      }

      const conn2 = openDatabase(dbPath);
      try {
        assert.equal(conn2.sqlite.pragma("foreign_keys", { simple: true }), 1);
        assert.deepEqual(getTableCounts(conn2.db), {
          companies: 9,
          opportunities: 10,
          job_snapshots: 10,
          evaluations: 10,
          applications: 1,
          application_events: 1,
        });
        const opp = getOpportunityByIdentity(conn2.db, "kite systems", "b-01");
        assert.ok(opp);
        const app = getApplicationByOpportunity(conn2.db, opp.id);
        assert.ok(app);
        const appHistory = getApplicationHistory(conn2.db, app.id);
        assert.equal(appHistory?.events.length, 1);
        assert.equal(appHistory?.events[0]?.eventType, "submitted");
      } finally {
        conn2.close();
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
