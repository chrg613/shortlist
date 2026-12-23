import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildApp } from "../src/api/app.js";
import { openDatabase, runMigrations } from "../src/db/client.js";
import {
  getLatestSnapshot,
  getOpportunityByIdentity,
  importOpportunitySnapshot,
  saveEvaluation,
} from "../src/db/repositories/index.js";
import { seedDemoDatabase } from "../src/db/seed-demo.js";
import type { Job } from "../src/schemas.js";

function setupContext(seed = false) {
  const conn = openDatabase(":memory:");
  runMigrations(conn.db);
  if (seed) {
    seedDemoDatabase(conn.db);
  }
  const app = buildApp({ db: conn });
  return {
    conn,
    app,
    async close(): Promise<void> {
      await app.close();
      conn.close();
    },
  };
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "X1",
    employer: "North Star",
    requisition: "NS-01",
    market: "IN",
    title: "Systems intern",
    year: 2027,
    source: "official",
    risk: "none",
    ppo: "unknown",
    pay: "unknown",
    amount_inr: null,
    grad_years: null,
    requires: [],
    skills: ["typescript"],
    ...overrides,
  };
}

describe("API health, empty DB, and overview", () => {
  it("returns health status and clean zeros for an empty database", async () => {
    const ctx = setupContext(false);
    try {
      const health = await ctx.app.inject({
        method: "GET",
        url: "/api/health",
      });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), {
        data: { status: "ok", database: "ok" },
      });
      assert.equal(health.headers["access-control-allow-origin"], undefined);

      const overview = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(overview.statusCode, 200);
      assert.deepEqual(overview.json(), {
        data: {
          totalCompanies: 0,
          totalOpportunities: 0,
          activeOpportunities: 0,
          shortlistedOpportunities: 0,
          reviewOpportunities: 0,
          blockedOpportunities: 0,
          skippedOpportunities: 0,
          duplicateOpportunities: 0,
          alreadyAppliedOpportunities: 0,
          unevaluatedOpportunities: 0,
          totalApplications: 0,
          applicationsByStatus: {
            submitted: 0,
            assessment: 0,
            interview: 0,
            rejected: 0,
            offer: 0,
            withdrawn: 0,
          },
        },
      });
    } finally {
      await ctx.close();
    }
  });

  it("computes exact non-duplicated overview counts on the seeded demo database", async () => {
    const ctx = setupContext(true);
    try {
      const res = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), {
        data: {
          totalCompanies: 9,
          totalOpportunities: 10,
          activeOpportunities: 0,
          shortlistedOpportunities: 2,
          reviewOpportunities: 3,
          blockedOpportunities: 2,
          skippedOpportunities: 2,
          duplicateOpportunities: 0,
          alreadyAppliedOpportunities: 1,
          unevaluatedOpportunities: 0,
          totalApplications: 1,
          applicationsByStatus: {
            submitted: 1,
            assessment: 0,
            interview: 0,
            rejected: 0,
            offer: 0,
            withdrawn: 0,
          },
        },
      });
    } finally {
      await ctx.close();
    }
  });

  it("uses latest evaluation for current snapshot only and marks unevaluated new snapshots distinctly", async () => {
    const ctx = setupContext(false);
    try {
      const v1 = importOpportunitySnapshot(ctx.conn.db, {
        job: makeJob({ title: "Systems intern v1" }),
        lifecycleStatus: "active",
        capturedAt: "2026-12-20T01:00:00.000Z",
      });

      saveEvaluation(ctx.conn.db, {
        snapshotId: v1.snapshot.id,
        decisionRow: {
          id: "X1",
          decision: "REVIEW",
          reasons: ["unknown_year"],
          questions: ["confirm_target_year"],
          matches: {},
          gaps: [],
          duplicate_of: null,
        },
        policyVersion: "sprint1-v1",
        profileVersion: "p1",
        evaluatedAt: "2026-12-20T01:01:00.000Z",
      });

      // Second, newer evaluation on v1 overrides REVIEW with SHORTLIST.
      saveEvaluation(ctx.conn.db, {
        snapshotId: v1.snapshot.id,
        decisionRow: {
          id: "X1",
          decision: "SHORTLIST",
          reasons: ["shortlist"],
          questions: [],
          matches: { typescript: ["e2"] },
          gaps: [],
          duplicate_of: null,
        },
        policyVersion: "sprint1-v1",
        profileVersion: "p2",
        evaluatedAt: "2026-12-20T01:02:00.000Z",
      });

      const beforeV2 = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(beforeV2.json().data.shortlistedOpportunities, 1);
      assert.equal(beforeV2.json().data.reviewOpportunities, 0);
      assert.equal(beforeV2.json().data.activeOpportunities, 1);
      assert.equal(beforeV2.json().data.totalOpportunities, 1);

      // Importing a changed snapshot v2 with no evaluation yet must make it UNEVALUATED.
      importOpportunitySnapshot(ctx.conn.db, {
        job: makeJob({ title: "Systems intern v2" }),
        lifecycleStatus: "active",
        capturedAt: "2026-12-20T02:00:00.000Z",
      });

      const afterV2 = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(afterV2.json().data.shortlistedOpportunities, 0);
      assert.equal(afterV2.json().data.unevaluatedOpportunities, 1);

      const detail = await ctx.app.inject({
        method: "GET",
        url: `/api/opportunities/${v1.opportunity.id}`,
      });
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().data.latestSnapshot.version, 2);
      assert.equal(detail.json().data.latestEvaluation, null);
      assert.equal(detail.json().data.effectiveDecision, "UNEVALUATED");

      // Evaluation history still retains both historical evaluations newest first.
      const evalHist = await ctx.app.inject({
        method: "GET",
        url: `/api/opportunities/${v1.opportunity.id}/evaluations`,
      });
      assert.equal(evalHist.statusCode, 200);
      assert.equal(evalHist.json().data.length, 2);
      assert.equal(evalHist.json().data[0].decision, "SHORTLIST");
      assert.equal(evalHist.json().data[0].isCurrentSnapshot, false);
      assert.equal(evalHist.json().data[1].decision, "REVIEW");

      // Snapshot history is newest first.
      const snapHist = await ctx.app.inject({
        method: "GET",
        url: `/api/opportunities/${v1.opportunity.id}/snapshots`,
      });
      assert.equal(snapHist.statusCode, 200);
      assert.deepEqual(
        snapHist.json().data.map((s: { version: number }) => s.version),
        [2, 1],
      );
    } finally {
      await ctx.close();
    }
  });
});

describe("companies and opportunities querying", () => {
  it("supports pagination, bounds checks, search, and combined filters", async () => {
    const ctx = setupContext(true);
    try {
      const companiesRes = await ctx.app.inject({
        method: "GET",
        url: "/api/companies?page=1&pageSize=4",
      });
      assert.equal(companiesRes.statusCode, 200);
      assert.equal(companiesRes.json().data.length, 4);
      assert.deepEqual(companiesRes.json().meta, {
        page: 1,
        pageSize: 4,
        total: 9,
        totalPages: 3,
      });
      const riverAtlas = (
        await ctx.app.inject({
          method: "GET",
          url: "/api/companies?page=1&pageSize=20",
        })
      )
        .json()
        .data.find((c: { displayName: string }) => c.displayName === "River Atlas");
      assert.equal(riverAtlas.opportunityCount, 2);

      // Actionable SHORTLIST excludes already applied B.
      const shortlisted = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?decision=SHORTLIST&sort=employer_asc",
      });
      assert.equal(shortlisted.statusCode, 200);
      assert.deepEqual(
        shortlisted.json().data.map((o: { employer: string }) => o.employer),
        ["Maybe Maps", "River Atlas"],
      );

      // Combined search + market + ppo filter.
      const filtered = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?search=simulation&market=jp&ppo=explicit",
      });
      assert.equal(filtered.statusCode, 200);
      assert.equal(filtered.json().data.length, 1);
      assert.equal(filtered.json().data[0].employer, "Sumire Lab");

      // Invalid pageSize > 100 and unknown query params must fail with 400.
      const tooLarge = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?pageSize=101",
      });
      assert.equal(tooLarge.statusCode, 400);
      assert.equal(tooLarge.json().error.code, "VALIDATION_ERROR");

      const unknownParam = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?foo=bar",
      });
      assert.equal(unknownParam.statusCode, 400);
      assert.equal(unknownParam.json().error.code, "VALIDATION_ERROR");
      assert.equal(unknownParam.body.includes("bar"), false);
    } finally {
      await ctx.close();
    }
  });

  it("returns 404 for missing resources and 400 for invalid IDs", async () => {
    const ctx = setupContext(true);
    try {
      const missingOpp = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities/9999",
      });
      assert.equal(missingOpp.statusCode, 404);
      assert.equal(missingOpp.json().error.code, "NOT_FOUND");

      const badId = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities/abc",
      });
      assert.equal(badId.statusCode, 400);
      assert.equal(badId.json().error.code, "VALIDATION_ERROR");

      const missingRoute = await ctx.app.inject({
        method: "GET",
        url: "/api/nonexistent",
      });
      assert.equal(missingRoute.statusCode, 404);
    } finally {
      await ctx.close();
    }
  });
});

describe("applications and status transitions", () => {
  it("records a new application, excludes it from SHORTLIST, rejects duplicates, and enforces transitions", async () => {
    const ctx = setupContext(true);
    try {
      const oppA = getOpportunityByIdentity(ctx.conn.db, "River Atlas", "A-01");
      assert.ok(oppA);

      // Record application for A (currently SHORTLIST).
      const created = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: {
          opportunityId: oppA.id,
          status: "submitted",
          submittedAt: "2026-12-20T05:00:00.000Z",
          occurredAt: "2026-12-20T05:00:00.000Z",
          note: "Manual local log",
        },
      });
      assert.equal(created.statusCode, 201);
      const appId = created.json().data.id as number;
      assert.equal(created.json().data.status, "submitted");
      assert.equal(created.json().data.events.length, 1);

      // A is now excluded from actionable SHORTLIST and overview reflects it.
      const shortlisted = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?decision=SHORTLIST",
      });
      assert.equal(shortlisted.json().data.length, 1);
      assert.equal(shortlisted.json().data[0].employer, "Maybe Maps");

      const overview = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(overview.json().data.shortlistedOpportunities, 1);
      assert.equal(overview.json().data.alreadyAppliedOpportunities, 2);
      assert.equal(overview.json().data.totalApplications, 2);

      // Duplicate application must return 409.
      const duplicate = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: { opportunityId: oppA.id },
      });
      assert.equal(duplicate.statusCode, 409);
      assert.equal(duplicate.json().error.code, "DUPLICATE_APPLICATION");

      // Valid skipped stage: submitted -> interview -> offer -> withdrawn.
      const toInterview = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${appId}/events`,
        headers: { "content-type": "application/json" },
        payload: {
          status: "interview",
          occurredAt: "2026-12-21T09:00:00.000Z",
          note: "Direct to technical screen",
        },
      });
      assert.equal(toInterview.statusCode, 201);
      assert.equal(toInterview.json().data.application.status, "interview");

      // Invalid backward transition: interview -> submitted must fail with 409 and leave state unchanged.
      const invalidBack = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${appId}/events`,
        headers: { "content-type": "application/json" },
        payload: {
          status: "submitted",
          occurredAt: "2026-12-22T09:00:00.000Z",
        },
      });
      assert.equal(invalidBack.statusCode, 409);
      assert.equal(
        invalidBack.json().error.code,
        "INVALID_STATUS_TRANSITION",
      );

      // Complete valid transitions to terminal state.
      const toOffer = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${appId}/events`,
        headers: { "content-type": "application/json" },
        payload: { status: "offer", occurredAt: "2026-12-23T09:00:00.000Z" },
      });
      assert.equal(toOffer.statusCode, 201);

      const toWithdrawn = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${appId}/events`,
        headers: { "content-type": "application/json" },
        payload: {
          status: "withdrawn",
          occurredAt: "2026-12-24T09:00:00.000Z",
        },
      });
      assert.equal(toWithdrawn.statusCode, 201);

      // Terminal state rejects any further transition.
      const afterTerminal = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${appId}/events`,
        headers: { "content-type": "application/json" },
        payload: {
          status: "interview",
          occurredAt: "2026-12-25T09:00:00.000Z",
        },
      });
      assert.equal(afterTerminal.statusCode, 409);

      // Verify timeline stayed consistent (4 valid events, none from rejected transitions).
      const detail = await ctx.app.inject({
        method: "GET",
        url: `/api/applications/${appId}`,
      });
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().data.status, "withdrawn");
      assert.deepEqual(
        detail.json().data.events.map((e: { eventType: string }) => e.eventType),
        ["submitted", "interview", "offer", "withdrawn"],
      );
      assert.deepEqual(detail.json().data.allowedNextStatuses, []);

      // Status filter on list endpoint.
      const withdrawnList = await ctx.app.inject({
        method: "GET",
        url: "/api/applications?status=withdrawn",
      });
      assert.equal(withdrawnList.statusCode, 200);
      assert.equal(withdrawnList.json().data.length, 1);
      assert.equal(withdrawnList.json().data[0].employer, "River Atlas");
    } finally {
      await ctx.close();
    }
  });

  it("rejects foreign origins, non-local hosts, unsupported content types, and sanitizes errors", async () => {
    const ctx = setupContext(true);
    try {
      const oppA = getOpportunityByIdentity(ctx.conn.db, "River Atlas", "A-01");
      assert.ok(oppA);

      const foreignOrigin = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: {
          origin: "https://attacker.example",
          "content-type": "application/json",
        },
        payload: { opportunityId: oppA.id },
      });
      assert.equal(foreignOrigin.statusCode, 400);
      assert.equal(foreignOrigin.json().error.code, "FORBIDDEN_ORIGIN");

      const foreignHost = await ctx.app.inject({
        method: "GET",
        url: "/api/health",
        headers: { host: "evil.example" },
      });
      assert.equal(foreignHost.statusCode, 400);
      assert.equal(foreignHost.json().error.code, "FORBIDDEN_HOST");

      const badContentType = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "text/plain" },
        payload: "not json",
      });
      assert.equal(badContentType.statusCode, 400);
      assert.equal(
        badContentType.json().error.code,
        "UNSUPPORTED_CONTENT_TYPE",
      );

      const secret = "SENSITIVE_NOTE_MARKER_12345";
      const invalidBody = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: { opportunityId: oppA.id, extra: secret },
      });
      assert.equal(invalidBody.statusCode, 400);
      assert.equal(invalidBody.json().error.code, "VALIDATION_ERROR");
      assert.equal(invalidBody.body.includes(secret), false);

      const badJson = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: `{"note":"${secret}`,
      });
      assert.equal(badJson.statusCode, 400);
      assert.equal(badJson.body.includes(secret), false);
      assert.equal(badJson.body.includes("SQLITE"), false);
      assert.equal(badJson.body.includes("/Users/"), false);

      // Verify no application was created by any rejected request.
      const apps = await ctx.app.inject({
        method: "GET",
        url: "/api/applications",
      });
      assert.equal(apps.json().meta.total, 1);

      // Sanity check getLatestSnapshot unused import check.
      const snap = getLatestSnapshot(ctx.conn.db, oppA.id);
      assert.ok(snap);
    } finally {
      await ctx.close();
    }
  });

  it("excludes explicitly closed shortlisted roles from actionable overview and SHORTLIST filter, and exposes review reasons/questions", async () => {
    const ctx = setupContext(false);
    try {
      const closed = importOpportunitySnapshot(ctx.conn.db, {
        job: makeJob({ id: "CL1", requisition: "CL-01", title: "Closed role" }),
        lifecycleStatus: "closed",
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      saveEvaluation(ctx.conn.db, {
        snapshotId: closed.snapshot.id,
        decisionRow: {
          id: "CL1",
          decision: "SHORTLIST",
          reasons: ["shortlist"],
          questions: [],
          matches: {},
          gaps: [],
          duplicate_of: null,
        },
        policyVersion: "sprint1-v1",
        evaluatedAt: "2026-12-20T01:01:00.000Z",
      });

      const review = importOpportunitySnapshot(ctx.conn.db, {
        job: makeJob({ id: "RV1", requisition: "RV-01", title: "Review role" }),
        lifecycleStatus: "unknown",
        capturedAt: "2026-12-20T01:00:00.000Z",
      });
      saveEvaluation(ctx.conn.db, {
        snapshotId: review.snapshot.id,
        decisionRow: {
          id: "RV1",
          decision: "REVIEW",
          reasons: ["unknown_required_fact"],
          questions: ["college_release"],
          matches: {},
          gaps: [],
          duplicate_of: null,
        },
        policyVersion: "sprint1-v1",
        evaluatedAt: "2026-12-20T01:01:00.000Z",
      });

      const overview = await ctx.app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(overview.json().data.shortlistedOpportunities, 0);
      assert.equal(overview.json().data.reviewOpportunities, 1);

      const shortlisted = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?decision=SHORTLIST",
      });
      assert.equal(shortlisted.json().data.length, 0);

      const reviewList = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?decision=REVIEW",
      });
      assert.equal(reviewList.json().data.length, 1);
      assert.deepEqual(reviewList.json().data[0].reasons, [
        "unknown_required_fact",
      ]);
      assert.deepEqual(reviewList.json().data[0].questions, ["college_release"]);
    } finally {
      await ctx.close();
    }
  });

  it("supports company search, exact companyId filtering, unknown submittedAt preservation, and preserves manual app states across re-seed", async () => {
    const ctx = setupContext(true);
    try {
      // Company search
      const searchRes = await ctx.app.inject({
        method: "GET",
        url: "/api/companies?search=river",
      });
      assert.equal(searchRes.statusCode, 200);
      assert.equal(searchRes.json().meta.total, 1);
      const riverAtlasId = searchRes.json().data[0].id as number;
      assert.equal(searchRes.json().data[0].displayName, "River Atlas");

      // Exact companyId filter on opportunities (no fuzzy name match)
      const riverOpps = await ctx.app.inject({
        method: "GET",
        url: `/api/opportunities?companyId=${riverAtlasId}`,
      });
      assert.equal(riverOpps.statusCode, 200);
      assert.equal(riverOpps.json().meta.total, 2);
      assert.ok(
        riverOpps
          .json()
          .data.every(
            (item: { companyId: number }) => item.companyId === riverAtlasId,
          ),
      );

      // Invalid companyId rejected
      const badCompanyId = await ctx.app.inject({
        method: "GET",
        url: "/api/opportunities?companyId=abc",
      });
      assert.equal(badCompanyId.statusCode, 400);

      // Record application with explicit null submittedAt (unknown submission date stays null)
      const oppA = getOpportunityByIdentity(ctx.conn.db, "River Atlas", "A-01");
      assert.ok(oppA);
      const created = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: {
          opportunityId: oppA.id,
          status: "submitted",
          submittedAt: null,
          note: "Unknown submission date",
        },
      });
      assert.equal(created.statusCode, 201);
      assert.equal(created.json().data.submittedAt, null);

      // Advance seeded Kite Systems (B-01) application manually: submitted -> assessment -> interview
      const appsRes = await ctx.app.inject({
        method: "GET",
        url: "/api/applications?status=submitted",
      });
      const kiteApp = appsRes
        .json()
        .data.find((a: { employer: string }) => a.employer === "Kite Systems");
      assert.ok(kiteApp);

      const toAssessment = await ctx.app.inject({
        method: "POST",
        url: `/api/applications/${kiteApp.id}/events`,
        headers: { "content-type": "application/json" },
        payload: {
          status: "assessment",
          occurredAt: "2026-12-21T10:00:00.000Z",
          note: "Online coding task",
        },
      });
      assert.equal(toAssessment.statusCode, 201);

      // Re-running demo seed must NOT overwrite manually changed application state.
      seedDemoDatabase(ctx.conn.db);
      const kiteAfterSeed = await ctx.app.inject({
        method: "GET",
        url: `/api/applications/${kiteApp.id}`,
      });
      assert.equal(kiteAfterSeed.statusCode, 200);
      assert.equal(kiteAfterSeed.json().data.status, "assessment");
      assert.equal(kiteAfterSeed.json().data.events.length, 2);

      // Verify recording an application on a blocked role preserves risk=fee and effectiveDecision=BLOCK.
      const oppE = getOpportunityByIdentity(
        ctx.conn.db,
        "Fast Placement",
        "E-01",
      );
      assert.ok(oppE);
      const blockedApp = await ctx.app.inject({
        method: "POST",
        url: "/api/applications",
        headers: { "content-type": "application/json" },
        payload: {
          opportunityId: oppE.id,
          status: "submitted",
          submittedAt: null,
        },
      });
      assert.equal(blockedApp.statusCode, 201);
      const oppEDetail = await ctx.app.inject({
        method: "GET",
        url: `/api/opportunities/${oppE.id}`,
      });
      assert.equal(oppEDetail.json().data.latestSnapshot.payload.risk, "fee");
      assert.equal(oppEDetail.json().data.effectiveDecision, "BLOCK");
    } finally {
      await ctx.close();
    }
  });
});
