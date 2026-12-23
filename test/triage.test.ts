import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  HistorySchema,
  JobsSchema,
  ProfileSchema,
  validateWithSchema,
} from "../src/schemas.js";
import type { HistoryEntry, Job, Profile } from "../src/schemas.js";
import { triageJobs } from "../src/triage.js";
import type { DecisionRow } from "../src/triage.js";

const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const rootDir = resolve(process.cwd());

function loadDemoFixtures(): {
  profile: Profile;
  jobs: Job[];
  history: HistoryEntry[];
} {
  const profileRaw: unknown = JSON.parse(
    readFileSync(join(rootDir, "examples/demo.json"), "utf8"),
  );
  const jobsRaw: unknown = JSON.parse(
    readFileSync(join(rootDir, "examples/jobs.json"), "utf8"),
  );
  const historyRaw: unknown = JSON.parse(
    readFileSync(join(rootDir, "examples/history.json"), "utf8"),
  );

  const profileRes = validateWithSchema(ProfileSchema, profileRaw, "profile");
  if (!profileRes.ok) {
    assert.fail(`Demo profile invalid: ${profileRes.errors.join(", ")}`);
  }
  const jobsRes = validateWithSchema(JobsSchema, jobsRaw, "jobs");
  if (!jobsRes.ok) {
    assert.fail(`Demo jobs invalid: ${jobsRes.errors.join(", ")}`);
  }
  const historyRes = validateWithSchema(HistorySchema, historyRaw, "history");
  if (!historyRes.ok) {
    assert.fail(`Demo history invalid: ${historyRes.errors.join(", ")}`);
  }

  return {
    profile: profileRes.value,
    jobs: jobsRes.value,
    history: historyRes.value,
  };
}

function byId(rows: readonly DecisionRow[], id: string): DecisionRow {
  const found = rows.find((row) => row.id === id);
  if (!found) {
    assert.fail(`Expected row ${id}`);
  }
  return found;
}

function idsFor(
  rows: readonly DecisionRow[],
  decision: DecisionRow["decision"],
): string[] {
  return rows.filter((row) => row.decision === decision).map((row) => row.id);
}

function runCli(args: readonly string[]): {
  status: number;
  stdout: string;
  stderr: string;
} {
  try {
    const stdout = execFileSync(process.execPath, [cliPath, ...args], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "status" in err &&
      "stdout" in err &&
      "stderr" in err
    ) {
      const execErr = err as {
        status: number | null;
        stdout: string;
        stderr: string;
      };
      return {
        status: execErr.status ?? 1,
        stdout: execErr.stdout,
        stderr: execErr.stderr,
      };
    }
    throw err;
  }
}

describe("acceptance demo dataset (no history)", () => {
  it("produces the expected decisions, flat order, evidence, and gaps", () => {
    const { profile, jobs } = loadDemoFixtures();
    const results = triageJobs(profile, jobs);

    assert.deepEqual(idsFor(results, "SHORTLIST"), ["B", "A", "J"]);
    assert.deepEqual(idsFor(results, "REVIEW"), ["C", "D", "H", "I"]);
    assert.deepEqual(idsFor(results, "BLOCK"), ["E", "K"]);
    assert.deepEqual(idsFor(results, "DUPLICATE"), ["F"]);
    assert.deepEqual(idsFor(results, "SKIP"), ["G", "L"]);
    assert.deepEqual(
      results.map((r) => r.id),
      ["B", "A", "J", "C", "D", "E", "F", "G", "H", "I", "K", "L"],
    );

    const rowA = byId(results, "A");
    assert.deepEqual(rowA.matches, {
      postgis: ["e1"],
      python: ["e1", "e3"],
      sql: ["e1"],
    });
    assert.deepEqual(rowA.gaps, ["routing"]);
    assert.equal(rowA.duplicate_of, null);

    const rowF = byId(results, "F");
    assert.equal(rowF.duplicate_of, "A");
    assert.deepEqual(rowF.matches, {});
    assert.deepEqual(rowF.gaps, []);

    for (const noEvidenceId of ["D", "E", "F", "I", "K"]) {
      const row = byId(results, noEvidenceId);
      assert.deepEqual(row.matches, {});
      assert.deepEqual(row.gaps, []);
    }

    assert.deepEqual(byId(results, "C").questions, [
      "available_26_weeks",
      "college_release",
    ]);
    assert.ok(byId(results, "G").reasons.some((r) => r.startsWith("eligibility_")));
    assert.ok(byId(results, "L").reasons.some((r) => r.startsWith("preference_")));
    assert.equal(byId(results, "K").decision, "BLOCK");
    assert.deepEqual(byId(results, "K").reasons, ["risk_sensitive_request"]);
    assert.ok(byId(results, "A").reasons.includes("pay_unknown"));
    assert.ok(byId(results, "B").reasons.includes("pay_unknown"));
  });

  it("is deterministic across repeated runs", () => {
    const { profile, jobs } = loadDemoFixtures();
    const first = JSON.stringify(triageJobs(profile, jobs));
    const second = JSON.stringify(triageJobs(profile, jobs));
    assert.equal(first, second);
  });
});

describe("in-memory mutations from acceptance sheet", () => {
  it("raising full-time CTC to 5,000,000 changes nothing", () => {
    const { profile, jobs } = loadDemoFixtures();
    const baseline = triageJobs(profile, jobs);
    const mutated = triageJobs(
      { ...profile, target_india_ctc_inr: 5_000_000 },
      jobs,
    );
    assert.deepEqual(mutated, baseline);
  });

  it("setting India monthly stipend minimum to 40,000 skips J, reviews A, leaves B shortlisted", () => {
    const { profile, jobs } = loadDemoFixtures();
    const results = triageJobs(
      { ...profile, minimum_monthly_stipend_inr: 40_000 },
      jobs,
    );
    assert.equal(byId(results, "J").decision, "SKIP");
    assert.ok(byId(results, "J").reasons.includes("preference_stipend_below_min"));
    assert.equal(byId(results, "A").decision, "REVIEW");
    assert.ok(byId(results, "A").questions.includes("confirm_monthly_stipend_inr"));
    assert.equal(byId(results, "B").decision, "SHORTLIST");
  });

  it("toggling C required facts moves C between SHORTLIST, SKIP, and REVIEW", () => {
    const { profile, jobs } = loadDemoFixtures();

    const bothTrue = triageJobs(
      {
        ...profile,
        facts: {
          ...profile.facts,
          available_26_weeks: true,
          college_release: true,
        },
      },
      jobs,
    );
    assert.equal(byId(bothTrue, "C").decision, "SHORTLIST");

    const oneFalse = triageJobs(
      {
        ...profile,
        facts: {
          ...profile.facts,
          available_26_weeks: true,
          college_release: false,
        },
      },
      jobs,
    );
    assert.equal(byId(oneFalse, "C").decision, "SKIP");
    assert.ok(
      byId(oneFalse, "C").reasons.some((r) => r.startsWith("eligibility_fact_false")),
    );

    const { college_release: _omitted, ...factsWithoutRelease } = profile.facts;
    const omitted = triageJobs(
      {
        ...profile,
        facts: {
          ...factsWithoutRelease,
          available_26_weeks: true,
        },
      },
      jobs,
    );
    assert.equal(byId(omitted, "C").decision, "REVIEW");
    assert.deepEqual(byId(omitted, "C").questions, ["college_release"]);
  });

  it("moving blocked E to the top with A's employer and requisition does not suppress A", () => {
    const { profile, jobs } = loadDemoFixtures();
    const jobA = jobs.find((j) => j.id === "A");
    const jobE = jobs.find((j) => j.id === "E");
    if (!jobA || !jobE) {
      assert.fail("Expected jobs A and E");
    }

    const movedE: Job = {
      ...jobE,
      employer: jobA.employer,
      requisition: jobA.requisition,
    };
    const reordered = [movedE, ...jobs.filter((j) => j.id !== "E")];
    const results = triageJobs(profile, reordered);

    assert.equal(byId(results, "E").decision, "BLOCK");
    assert.equal(byId(results, "A").decision, "SHORTLIST");
  });

  it("resolving D's source to official still keeps D in REVIEW for null japan_eligibility", () => {
    const { profile, jobs } = loadDemoFixtures();
    const updated = jobs.map((j) =>
      j.id === "D" ? { ...j, source: "official" as const } : j,
    );
    const results = triageJobs(profile, updated);
    const rowD = byId(results, "D");
    assert.equal(rowD.decision, "REVIEW");
    assert.deepEqual(rowD.questions, ["japan_eligibility"]);
  });

  it("replacing a job year with null sends it to REVIEW unless a stronger reason applies", () => {
    const { profile, jobs } = loadDemoFixtures();
    const updated = jobs.map((j) =>
      j.id === "A" || j.id === "E" ? { ...j, year: null } : j,
    );
    const results = triageJobs(profile, updated);
    assert.equal(byId(results, "A").decision, "REVIEW");
    assert.ok(byId(results, "A").questions.includes("confirm_target_year"));
    assert.equal(byId(results, "E").decision, "BLOCK");
  });

  it("treats non-target market as a preference exclusion", () => {
    const { profile, jobs } = loadDemoFixtures();
    const updated = jobs.map((j) =>
      j.id === "A" ? { ...j, market: "SG" } : j,
    );
    const results = triageJobs(profile, updated);
    assert.equal(byId(results, "A").decision, "SKIP");
    assert.deepEqual(byId(results, "A").reasons, ["preference_market_mismatch"]);
  });
});

describe("application history", () => {
  it("marks B as ALREADY_APPLIED without evidence and leaves shortlist A, J", () => {
    const { profile, jobs, history } = loadDemoFixtures();
    const results = triageJobs(profile, jobs, history);

    assert.deepEqual(idsFor(results, "SHORTLIST"), ["A", "J"]);
    const rowB = byId(results, "B");
    assert.equal(rowB.decision, "ALREADY_APPLIED");
    assert.deepEqual(rowB.matches, {});
    assert.deepEqual(rowB.gaps, []);
  });

  it("keeps B excluded even when its title changes, while a new requisition remains eligible", () => {
    const { profile, jobs, history } = loadDemoFixtures();
    const jobB = jobs.find((j) => j.id === "B");
    if (!jobB) {
      assert.fail("Expected job B");
    }
    const alteredTitle: Job = { ...jobB, title: "Totally renamed web role" };
    const newReq: Job = { ...jobB, id: "B2", requisition: "B-02" };

    const results = triageJobs(
      profile,
      jobs.map((j) => (j.id === "B" ? alteredTitle : j)).concat(newReq),
      history,
    );
    assert.equal(byId(results, "B").decision, "ALREADY_APPLIED");
    assert.equal(byId(results, "B2").decision, "SHORTLIST");
  });

  it("keeps BLOCK precedence over ALREADY_APPLIED", () => {
    const { profile, jobs, history } = loadDemoFixtures();
    const updated = jobs.map((j) =>
      j.id === "B" ? { ...j, risk: "fee" as const } : j,
    );
    const results = triageJobs(profile, updated, history);
    assert.equal(byId(results, "B").decision, "BLOCK");
  });

  it("strips unknown extra fields in history entries", () => {
    const res = validateWithSchema(
      HistorySchema,
      [
        {
          employer: "Kite Systems",
          requisition: "B-01",
          status: "submitted",
          submitted_on: "2026-12-01",
          outcome: null,
          extra_note: "secret note",
        },
      ],
      "history",
    );
    if (!res.ok) {
      assert.fail(`Expected valid history: ${res.errors.join(", ")}`);
    }
    assert.equal("extra_note" in (res.value[0] ?? {}), false);
  });
});

describe("runtime validation", () => {
  it("rejects unknown source enum, duplicate row ID, duplicate evidence ID, boolean amount, and invalid pay/amount pairs", () => {
    const { profile, jobs } = loadDemoFixtures();
    const firstJob = jobs[0];
    if (!firstJob) {
      assert.fail("Expected first job");
    }

    const badSource = validateWithSchema(
      JobsSchema,
      [{ ...firstJob, source: "rumor" }],
      "jobs",
    );
    assert.equal(badSource.ok, false);
    if (badSource.ok) assert.fail("Expected failure");
    assert.ok(badSource.errors.some((e) => e.includes("jobs[0].source")));

    const dupJobId = validateWithSchema(
      JobsSchema,
      [firstJob, { ...firstJob, requisition: "A-99" }],
      "jobs",
    );
    assert.equal(dupJobId.ok, false);
    if (dupJobId.ok) assert.fail("Expected failure");
    assert.ok(dupJobId.errors.some((e) => e.includes("jobs[1].id")));

    const firstEvidence = profile.evidence[0];
    if (!firstEvidence) {
      assert.fail("Expected first evidence");
    }
    const dupEvidenceId = validateWithSchema(
      ProfileSchema,
      { ...profile, evidence: [firstEvidence, { ...firstEvidence }] },
      "profile",
    );
    assert.equal(dupEvidenceId.ok, false);
    if (dupEvidenceId.ok) assert.fail("Expected failure");
    assert.ok(
      dupEvidenceId.errors.some((e) => e.includes("profile.evidence[1].id")),
    );

    const boolAmount = validateWithSchema(
      JobsSchema,
      [{ ...firstJob, pay: "monthly_inr", amount_inr: true }],
      "jobs",
    );
    assert.equal(boolAmount.ok, false);
    if (boolAmount.ok) assert.fail("Expected failure");
    assert.ok(boolAmount.errors.some((e) => e.includes("jobs[0].amount_inr")));

    const nonNullAmountWhenUnknown = validateWithSchema(
      JobsSchema,
      [{ ...firstJob, pay: "unknown", amount_inr: 1000 }],
      "jobs",
    );
    assert.equal(nonNullAmountWhenUnknown.ok, false);

    const invalidIsoDate = validateWithSchema(
      HistorySchema,
      [
        {
          employer: "Kite Systems",
          requisition: "B-01",
          status: "submitted",
          submitted_on: "2026-02-30",
          outcome: null,
        },
      ],
      "history",
    );
    assert.equal(invalidIsoDate.ok, false);
    if (invalidIsoDate.ok) assert.fail("Expected failure");
    assert.ok(
      invalidIsoDate.errors.some((e) =>
        e.includes("history[0].submitted_on"),
      ),
    );
  });
});

describe("CLI", () => {
  it("runs both scenarios with --json and matches deterministically without leaking inputs", () => {
    const profilePath = "examples/demo.json";
    const jobsPath = "examples/jobs.json";
    const historyPath = "examples/history.json";

    const run1 = runCli([
      "--profile",
      profilePath,
      "--jobs",
      jobsPath,
      "--json",
    ]);
    const run2 = runCli([
      "--profile",
      profilePath,
      "--jobs",
      jobsPath,
      "--json",
    ]);
    assert.equal(run1.status, 0);
    assert.equal(run1.stdout, run2.stdout);
    const parsedNoHistory = JSON.parse(run1.stdout) as DecisionRow[];
    assert.deepEqual(
      parsedNoHistory.map((r) => r.id),
      ["B", "A", "J", "C", "D", "E", "F", "G", "H", "I", "K", "L"],
    );

    const runWithHistory = runCli([
      "--profile",
      profilePath,
      "--jobs",
      jobsPath,
      "--history",
      historyPath,
      "--json",
    ]);
    assert.equal(runWithHistory.status, 0);
    const parsedWithHistory = JSON.parse(runWithHistory.stdout) as DecisionRow[];
    assert.deepEqual(idsFor(parsedWithHistory, "SHORTLIST"), ["A", "J"]);
    assert.equal(byId(parsedWithHistory, "B").decision, "ALREADY_APPLIED");
    assert.equal(runWithHistory.stdout.includes("Sample transit map import"), false);
  });

  it("fails closed on missing or malformed history without exposing contents", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "shortlist-test-"));
    try {
      const secretMarker = "PRIVATE_HISTORY_MARKER_98765";
      const badJsonPath = join(tempDir, "bad.json");
      writeFileSync(badJsonPath, `{ "oops": "${secretMarker}"`, "utf8");

      const badShapePath = join(tempDir, "bad-shape.json");
      writeFileSync(
        badShapePath,
        JSON.stringify([
          {
            employer: secretMarker,
            requisition: "R-1",
            status: "draft",
            submitted_on: null,
            outcome: null,
          },
        ]),
        "utf8",
      );

      const missing = runCli([
        "--profile",
        "examples/demo.json",
        "--jobs",
        "examples/jobs.json",
        "--history",
        join(tempDir, "missing.json"),
      ]);
      assert.notEqual(missing.status, 0);
      assert.equal(missing.stderr.includes("Unable to read history file"), true);

      const badJson = runCli([
        "--profile",
        "examples/demo.json",
        "--jobs",
        "examples/jobs.json",
        "--history",
        badJsonPath,
      ]);
      assert.notEqual(badJson.status, 0);
      assert.equal(badJson.stderr.includes(secretMarker), false);

      const badShape = runCli([
        "--profile",
        "examples/demo.json",
        "--jobs",
        "examples/jobs.json",
        "--history",
        badShapePath,
      ]);
      assert.notEqual(badShape.status, 0);
      assert.equal(badShape.stderr.includes(secretMarker), false);
      assert.equal(badShape.stderr.includes("history[0].status"), true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
