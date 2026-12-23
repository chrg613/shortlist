import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { openDatabase, runMigrations } from "../src/db/client.js";
import {
  discoveryRuns,
  discoverySources,
  postingObservations,
  postingVersions,
  sourcePostings,
} from "../src/db/schema.js";
import { seedDemoDatabase } from "../src/db/seed-demo.js";
import {
  computePostingContentHash,
  getDiscoveryStats,
  importDiscoveryCapture,
} from "../src/discovery/ingest.js";
import type {
  DiscoveredOpportunityInput,
  DiscoveryCaptureInput,
} from "../src/discovery/ingest.js";
import type { SourceEntry } from "../src/discovery/registry.js";

const TEST_REGISTRY: readonly SourceEntry[] = [
  {
    companyKey: "acme-jp",
    displayName: "Acme JP",
    provider: "greenhouse",
    boardToken: "acmejp",
    officialDomain: "acme.example",
    careersUrl: "https://acme.example/careers",
    targetMarkets: ["JP"],
    enabled: true,
    mappingProvenance: "Synthetic test source",
    mappingReviewedAt: "2026-12-21",
  },
];

function makeOpp(
  overrides: Partial<DiscoveredOpportunityInput> = {},
): DiscoveredOpportunityInput {
  return {
    provider: "greenhouse",
    companyKey: "acme-jp",
    boardToken: "acmejp",
    externalPostingId: "1001",
    internalJobId: "501",
    requisitionId: "REQ-1",
    title: "Software Engineering Intern",
    locationText: "Tokyo, Japan",
    postingUrl: "https://boards.greenhouse.io/acmejp/jobs/1001",
    descriptionHtml: "<p>Synthetic role description</p>",
    departments: ["Engineering"],
    offices: ["Tokyo"],
    publishedAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    retrievedAt: "2026-12-21T10:00:00.000Z",
    metadata: { team: "core", level: "intern" },
    ...overrides,
  };
}

function makeCapture(
  opportunities: readonly DiscoveredOpportunityInput[],
  overrides: Partial<Extract<DiscoveryCaptureInput, { ok: true }>> = {},
): Extract<DiscoveryCaptureInput, { ok: true }> {
  return {
    ok: true,
    provider: "greenhouse",
    companyKey: "acme-jp",
    displayName: "Acme JP",
    boardToken: "acmejp",
    retrievedAt: "2026-12-21T10:00:00.000Z",
    durationMs: 120,
    totalReturned: opportunities.length,
    validCount: opportunities.length,
    rejectedCount: 0,
    rejectedRecords: [],
    opportunities: [...opportunities],
    ...overrides,
  };
}

function createMigratedMemoryDb() {
  const conn = openDatabase(":memory:");
  runMigrations(conn.db);
  return conn;
}

describe("discovery database migrations and constraints", () => {
  it("1 & 2. migrates an empty DB and additively migrates an existing Sprint 2A DB without losing existing rows", () => {
    const emptyConn = createMigratedMemoryDb();
    try {
      const tables = emptyConn.sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'discovery_%' OR name LIKE 'source_%' OR name LIKE 'posting_%') ORDER BY name",
        )
        .all() as Array<{ name: string }>;
      assert.deepEqual(
        tables.map((t) => t.name),
        [
          "discovery_runs",
          "discovery_sources",
          "posting_observations",
          "posting_versions",
          "source_postings",
        ],
      );
    } finally {
      emptyConn.close();
    }

    // Simulate existing Sprint 2A database using 0000 migration SQL first, then runMigrations().
    const conn = openDatabase(":memory:");
    try {
      const migration0000 = readFileSync(
        resolve("drizzle/0000_flowery_colonel_america.sql"),
        "utf8",
      );
      conn.sqlite.exec(migration0000);
      seedDemoDatabase(conn.db);

      const migration0001 = readFileSync(
        resolve("drizzle/0001_calm_xavin.sql"),
        "utf8",
      );
      conn.sqlite.exec(migration0001);

      const oppCount = conn.sqlite
        .prepare("SELECT COUNT(*) AS total FROM opportunities")
        .get() as { total: number };
      assert.equal(Number(oppCount.total), 10);

      const stats = getDiscoveryStats(conn.db);
      assert.equal(stats.totalSources, 0);
      assert.equal(stats.totalPostings, 0);
    } finally {
      conn.close();
    }
  });

  it("15. enforces foreign keys including composite posting_observations version-to-posting integrity", () => {
    const conn = createMigratedMemoryDb();
    try {
      assert.throws(() => {
        conn.db
          .insert(discoveryRuns)
          .values({
            sourceId: 999,
            retrievedAt: "2026-12-21T10:00:00.000Z",
            importedAt: "2026-12-21T10:01:00.000Z",
            captureFingerprint: "a".repeat(64),
            status: "success",
            totalReturned: 0,
            validCount: 0,
            rejectedCount: 0,
          })
          .run();
      });

      const capture = makeCapture([
        makeOpp({ externalPostingId: "1001" }),
        makeOpp({ externalPostingId: "1002", title: "Backend Intern" }),
      ]);
      importDiscoveryCapture(conn.db, capture, { registry: TEST_REGISTRY });

      const postings = conn.db.select().from(sourcePostings).all();
      const versions = conn.db.select().from(postingVersions).all();
      const run = conn.db.select().from(discoveryRuns).get();
      assert.ok(run && postings[0] && postings[1] && versions[1]);

      // Attempt to insert observation linking posting[0] with posting[1]'s version must fail!
      const newRun = conn.db
        .insert(discoveryRuns)
        .values({
          sourceId: run.sourceId,
          retrievedAt: "2026-12-21T11:00:00.000Z",
          importedAt: "2026-12-21T11:01:00.000Z",
          captureFingerprint: "b".repeat(64),
          status: "success",
          totalReturned: 1,
          validCount: 1,
          rejectedCount: 0,
        })
        .returning()
        .get();

      assert.throws(() => {
        conn.db
          .insert(postingObservations)
          .values({
            discoveryRunId: newRun.id,
            sourcePostingId: postings[0]!.id,
            postingVersionId: versions[1]!.id,
          })
          .run();
      });
    } finally {
      conn.close();
    }
  });
});

describe("discovery capture ingestion and versioning", () => {
  it("3, 4, 5. handles first import, identical capture replay, and new capture with unchanged content", () => {
    const conn = createMigratedMemoryDb();
    try {
      const opp = makeOpp();
      const c1 = makeCapture([opp], { retrievedAt: "2026-12-21T10:00:00.000Z" });

      const r1 = importDiscoveryCapture(conn.db, c1, {
        registry: TEST_REGISTRY,
      });
      assert.equal(r1.newSource, true);
      assert.equal(r1.newRun, true);
      assert.equal(r1.newPostings, 1);
      assert.equal(r1.newVersions, 1);
      assert.equal(r1.observations, 1);

      // Reimporting identical capture (even with different durationMs) is deduplicated.
      const r1Replay = importDiscoveryCapture(
        conn.db,
        { ...c1, durationMs: 999 },
        { registry: TEST_REGISTRY },
      );
      assert.equal(r1Replay.duplicateCapture, true);
      assert.equal(r1Replay.newRun, false);
      assert.equal(r1Replay.observations, 0);

      // New capture at a later time with unchanged content creates a new run and observation, no new version.
      const c2 = makeCapture(
        [makeOpp({ retrievedAt: "2026-12-21T11:00:00.000Z" })],
        { retrievedAt: "2026-12-21T11:00:00.000Z" },
      );
      const r2 = importDiscoveryCapture(conn.db, c2, {
        registry: TEST_REGISTRY,
      });
      assert.equal(r2.duplicateCapture, false);
      assert.equal(r2.newRun, true);
      assert.equal(r2.unchangedPostings, 1);
      assert.equal(r2.newVersions, 0);
      assert.equal(r2.observations, 1);

      const stats = getDiscoveryStats(conn.db);
      assert.equal(stats.runsSuccess, 2);
      assert.equal(stats.totalPostings, 1);
      assert.equal(stats.totalVersions, 1);
      assert.equal(stats.totalObservations, 2);
    } finally {
      conn.close();
    }
  });

  it("6, 7, 8, 9. versions A -> B -> A, ignores timestamp-only changes and JSON key reordering", () => {
    const conn = createMigratedMemoryDb();
    try {
      const oppA = makeOpp({
        title: "Role A",
        metadata: { a: 1, b: { x: 10, y: 20 } },
        retrievedAt: "2026-12-21T10:00:00.000Z",
      });
      importDiscoveryCapture(
        conn.db,
        makeCapture([oppA], { retrievedAt: "2026-12-21T10:00:00.000Z" }),
        { registry: TEST_REGISTRY },
      );

      // Timestamp-only + key-reordering capture -> no new version.
      const oppAReordered = makeOpp({
        title: "Role A",
        metadata: { b: { y: 20, x: 10 }, a: 1 },
        publishedAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
        retrievedAt: "2026-12-21T11:00:00.000Z",
      });
      assert.equal(
        computePostingContentHash(oppA),
        computePostingContentHash(oppAReordered),
      );
      const rTsOnly = importDiscoveryCapture(
        conn.db,
        makeCapture([oppAReordered], {
          retrievedAt: "2026-12-21T11:00:00.000Z",
        }),
        { registry: TEST_REGISTRY },
      );
      assert.equal(rTsOnly.newVersions, 0);
      assert.equal(rTsOnly.unchangedPostings, 1);

      // Meaningful update to B -> version 2.
      const oppB = makeOpp({
        title: "Role B",
        retrievedAt: "2026-12-21T12:00:00.000Z",
      });
      const rB = importDiscoveryCapture(
        conn.db,
        makeCapture([oppB], { retrievedAt: "2026-12-21T12:00:00.000Z" }),
        { registry: TEST_REGISTRY },
      );
      assert.equal(rB.updatedPostings, 1);
      assert.equal(rB.newVersions, 1);

      // Revert to A -> version 3.
      const oppARevert = makeOpp({
        title: "Role A",
        metadata: { a: 1, b: { x: 10, y: 20 } },
        retrievedAt: "2026-12-21T13:00:00.000Z",
      });
      const rA2 = importDiscoveryCapture(
        conn.db,
        makeCapture([oppARevert], {
          retrievedAt: "2026-12-21T13:00:00.000Z",
        }),
        { registry: TEST_REGISTRY },
      );
      assert.equal(rA2.updatedPostings, 1);
      assert.equal(rA2.newVersions, 1);

      const versions = conn.db.select().from(postingVersions).all();
      assert.deepEqual(
        versions.map((v) => `${v.version}:${v.title}`),
        ["1:Role A", "2:Role B", "3:Role A"],
      );
    } finally {
      conn.close();
    }
  });

  it("10, 11, 12, 13, 14. preserves null requisitions, shared internal/requisition IDs, empty offices, and Japanese Unicode", () => {
    const conn = createMigratedMemoryDb();
    try {
      const opps: DiscoveredOpportunityInput[] = [
        makeOpp({
          externalPostingId: "P1",
          internalJobId: "INT-1",
          requisitionId: "REQ-SHARED",
          title: "インターンシップ（エンジニア）",
          locationText: "Tokyo",
          offices: [],
        }),
        makeOpp({
          externalPostingId: "P2",
          internalJobId: "INT-1",
          requisitionId: "REQ-SHARED",
          title: "インターンシップ（サウンドプログラマー）",
          locationText: "Fukuoka",
          offices: [],
        }),
        makeOpp({
          externalPostingId: "P3",
          internalJobId: "INT-2",
          requisitionId: null,
          title: "Backend Intern",
          locationText: "Taipei",
        }),
      ];

      const res = importDiscoveryCapture(conn.db, makeCapture(opps), {
        registry: TEST_REGISTRY,
      });
      assert.equal(res.newPostings, 3);

      const stats = getDiscoveryStats(conn.db);
      assert.equal(stats.totalPostings, 3);
      assert.equal(stats.distinctSourceScopedInternalIds, 2);
      assert.equal(stats.missingRequisitionIds, 1);
      assert.equal(stats.internshipLikeTitles, 3);

      const storedVersions = conn.db.select().from(postingVersions).all();
      assert.equal(storedVersions[0]?.title, "インターンシップ（エンジニア）");
      assert.equal(storedVersions[0]?.officesJson, "[]");
    } finally {
      conn.close();
    }
  });

  it("16, 17, 18, 19, 20. validates inputs, rejects mismatches/duplicates/out-of-order, and rolls back atomically", () => {
    const conn = createMigratedMemoryDb();
    try {
      // Unknown registry source
      assert.throws(() =>
        importDiscoveryCapture(
          conn.db,
          makeCapture([makeOpp({ companyKey: "unknown" })], {
            companyKey: "unknown",
          }),
          { registry: TEST_REGISTRY },
        ),
      );

      // Mismatched boardToken
      assert.throws(() =>
        importDiscoveryCapture(
          conn.db,
          makeCapture([makeOpp({ boardToken: "other" })], {
            boardToken: "other",
          }),
          { registry: TEST_REGISTRY },
        ),
      );

      // Duplicate externalPostingId within one capture
      assert.throws(() =>
        importDiscoveryCapture(
          conn.db,
          makeCapture([
            makeOpp({ externalPostingId: "DUP" }),
            makeOpp({ externalPostingId: "DUP" }),
          ]),
          { registry: TEST_REGISTRY },
        ),
      );
      assert.equal(conn.db.select().from(discoverySources).all().length, 0);

      // Import newer capture first, then reject out-of-order older capture
      importDiscoveryCapture(
        conn.db,
        makeCapture([makeOpp()], { retrievedAt: "2026-12-21T12:00:00.000Z" }),
        { registry: TEST_REGISTRY },
      );
      assert.throws(() =>
        importDiscoveryCapture(
          conn.db,
          makeCapture([makeOpp({ title: "Older" })], {
            retrievedAt: "2026-12-21T10:00:00.000Z",
          }),
          { registry: TEST_REGISTRY },
        ),
      );
      assert.equal(conn.db.select().from(discoveryRuns).all().length, 1);

      // Atomic rollback if DB insert fails mid-capture (e.g., duplicate constraint triggered in tx)
      assert.throws(() => {
        conn.db.transaction((tx) => {
          tx.insert(discoverySources)
            .values({
              companyKey: "rollback-src",
              displayName: "Rollback",
              provider: "greenhouse",
              boardToken: "rollback",
              officialDomain: "rollback.example",
              careersUrl: "https://rollback.example/careers",
              mappingProvenance: "test",
              mappingReviewedAt: "2026-12-21",
              createdAt: "2026-12-21T00:00:00.000Z",
              updatedAt: "2026-12-21T00:00:00.000Z",
            })
            .run();
          throw new Error("Simulated failure");
        });
      });
      assert.equal(conn.db.select().from(discoverySources).all().length, 1);
    } finally {
      conn.close();
    }
  });

  it("21, 22, 23, 24. preserves missing postings on partial/failed captures, supports dry-run, and persists across reopen", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "shortlist-disc-test-"));
    const dbPath = join(tempDir, "discovery-test.db");

    try {
      const conn1 = openDatabase(dbPath);
      try {
        runMigrations(conn1.db);

        // Dry-run makes zero persistent changes
        const c1 = makeCapture(
          [
            makeOpp({ externalPostingId: "A1" }),
            makeOpp({ externalPostingId: "A2" }),
          ],
          { retrievedAt: "2026-12-21T10:00:00.000Z" },
        );
        const dryRes = importDiscoveryCapture(conn1.db, c1, {
          registry: TEST_REGISTRY,
          dryRun: true,
        });
        assert.equal(dryRes.dryRun, true);
        assert.equal(dryRes.newPostings, 2);
        assert.equal(getDiscoveryStats(conn1.db).totalPostings, 0);

        // Actual import of 2 postings
        importDiscoveryCapture(conn1.db, c1, { registry: TEST_REGISTRY });
        assert.equal(getDiscoveryStats(conn1.db).totalPostings, 2);

        // Subsequent capture with only A1 does not delete or close A2
        const c2 = makeCapture(
          [makeOpp({ externalPostingId: "A1", retrievedAt: "2026-12-21T11:00:00.000Z" })],
          { retrievedAt: "2026-12-21T11:00:00.000Z" },
        );
        importDiscoveryCapture(conn1.db, c2, { registry: TEST_REGISTRY });
        assert.equal(getDiscoveryStats(conn1.db).totalPostings, 2);

        // Failed capture is recorded cleanly without dropping existing postings
        const failedCapture: DiscoveryCaptureInput = {
          ok: false,
          provider: "greenhouse",
          companyKey: "acme-jp",
          displayName: "Acme JP",
          boardToken: "acmejp",
          retrievedAt: "2026-12-21T12:00:00.000Z",
          durationMs: 50,
          error: {
            code: "HTTP_ERROR",
            message: "HTTP 500",
            statusCode: 500,
            retryable: true,
          },
        };
        const failRes = importDiscoveryCapture(conn1.db, failedCapture, {
          registry: TEST_REGISTRY,
        });
        assert.equal(failRes.status, "failed");
        assert.equal(failRes.observations, 0);
      } finally {
        conn1.close();
      }

      const conn2 = openDatabase(dbPath);
      try {
        const stats = getDiscoveryStats(conn2.db);
        assert.equal(stats.totalSources, 1);
        assert.equal(stats.runsSuccess, 2);
        assert.equal(stats.runsFailed, 1);
        assert.equal(stats.totalPostings, 2);
        assert.equal(stats.totalVersions, 2);
        assert.equal(stats.totalObservations, 3);
      } finally {
        conn2.close();
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
