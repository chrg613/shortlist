import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { openDatabase, runMigrations } from "../src/db/client.js";
import { normalizedPostings, postingVersions } from "../src/db/schema.js";
import { importDiscoveryCapture } from "../src/discovery/ingest.js";
import type {
  DiscoveredOpportunityInput,
  DiscoveryCaptureInput,
} from "../src/discovery/ingest.js";
import { extractCleanDescription } from "../src/discovery/normalization/description.js";
import {
  classifyEmployment,
  normalizeTitle,
} from "../src/discovery/normalization/employment.js";
import { normalizeLocation } from "../src/discovery/normalization/location.js";
import {
  getNormalizedStats,
  listNormalizedSummaries,
  normalizeStoredPostingVersions,
} from "../src/discovery/normalization/repository.js";
import { classifyRoleFamilies } from "../src/discovery/normalization/role-family.js";
import type { SourceEntry } from "../src/discovery/registry.js";

const TEST_REGISTRY: readonly SourceEntry[] = [
  {
    companyKey: "synth-corp",
    displayName: "Synth Corp",
    provider: "greenhouse",
    boardToken: "synthcorp",
    officialDomain: "synth.example",
    careersUrl: "https://synth.example/careers",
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
    companyKey: "synth-corp",
    boardToken: "synthcorp",
    externalPostingId: "S1",
    internalJobId: "INT-1",
    requisitionId: "REQ-1",
    title: "Backend Software Engineering Intern",
    locationText: "Tokyo, Japan",
    postingUrl: "https://boards.greenhouse.io/synthcorp/jobs/S1",
    descriptionHtml: "<p>Build backend services.</p>",
    departments: ["Engineering"],
    offices: ["Tokyo"],
    publishedAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    retrievedAt: "2026-12-21T10:00:00.000Z",
    metadata: {},
    ...overrides,
  };
}

function makeCapture(
  opps: readonly DiscoveredOpportunityInput[],
): DiscoveryCaptureInput {
  return {
    ok: true,
    provider: "greenhouse",
    companyKey: "synth-corp",
    displayName: "Synth Corp",
    boardToken: "synthcorp",
    retrievedAt: "2026-12-21T10:00:00.000Z",
    durationMs: 50,
    totalReturned: opps.length,
    validCount: opps.length,
    rejectedCount: 0,
    rejectedRecords: [],
    opportunities: [...opps],
  };
}

describe("description extraction", () => {
  it("handles plain text, normal HTML, encoded HTML, empty descriptions, and inert scripts", () => {
    const empty = extractCleanDescription(null);
    assert.equal(empty.cleanDescription, "");
    assert.equal(empty.length, 0);
    assert.ok(empty.warnings.includes("empty_description"));

    const plain = extractCleanDescription(
      "Work with C++, C#, .NET, Node.js, 3DGS where x <= 10 and y >= 2.",
    );
    assert.match(plain.cleanDescription, /C\+\+/);
    assert.match(plain.cleanDescription, /C#/);
    assert.match(plain.cleanDescription, /\.NET/);
    assert.match(plain.cleanDescription, /Node\.js/);
    assert.match(plain.cleanDescription, /3DGS/);
    assert.match(plain.cleanDescription, /x <= 10/);
    assert.match(plain.cleanDescription, /y >= 2/);

    const normalHtml = extractCleanDescription(
      "<h2>Requirements:</h2><ul><li>C++20</li><li>Node.js</li></ul><script>alert('xss')</script><p>Paragraph two.</p>",
    );
    assert.ok(normalHtml.warnings.includes("non_content_markup_removed"));
    assert.equal(normalHtml.cleanDescription.includes("alert"), false);
    assert.match(normalHtml.cleanDescription, /- C\+\+20/);
    assert.match(normalHtml.cleanDescription, /- Node\.js/);
    assert.match(normalHtml.cleanDescription, /Paragraph two\./);
    assert.ok(normalHtml.detectedSections.includes("Requirements"));

    const encodedHtml = extractCleanDescription(
      "&lt;p&gt;■ 応募資格&lt;/p&gt;&lt;ul&gt;&lt;li&gt;日本語&lt;/li&gt;&lt;li&gt;C++&lt;/li&gt;&lt;/ul&gt;",
    );
    assert.ok(encodedHtml.warnings.includes("entity_encoded_html_decoded"));
    assert.match(encodedHtml.cleanDescription, /■ 応募資格/);
    assert.match(encodedHtml.cleanDescription, /- 日本語/);
    assert.ok(encodedHtml.detectedSections.includes("■ 応募資格"));
  });
});

describe("location normalization", () => {
  it("handles reversed formats, multiple cities/countries, aliases, remote caveats, unknown, and conflicts", () => {
    const rev1 = normalizeLocation("Japan, Tokyo", ["Japan"]);
    assert.deepEqual(rev1.countries, ["JP"]);
    assert.deepEqual(rev1.cities, ["Tokyo"]);
    assert.equal(rev1.resolutionStatus, "resolved");

    const rev2 = normalizeLocation("Tokyo, Japan", ["Tokyo, Japan"]);
    assert.deepEqual(rev2.countries, ["JP"]);
    assert.deepEqual(rev2.cities, ["Tokyo"]);

    const multiCity = normalizeLocation("Tokyo or Fukuoka, Japan", ["Japan"]);
    assert.deepEqual(multiCity.countries, ["JP"]);
    assert.deepEqual(multiCity.cities, ["Fukuoka", "Tokyo"]);

    const multiCountry = normalizeLocation(
      "Amsterdam, North Holland, Netherlands; Berlin; London, UK",
      ["Amsterdam, the Netherlands ", "Berlin, Germany", "London, UK"],
    );
    assert.deepEqual(multiCountry.countries, ["DE", "GB", "NL"]);
    assert.deepEqual(multiCountry.cities, ["Amsterdam", "Berlin", "London"]);

    const blr = normalizeLocation("Bengaluru, Onsite", ["Bangalore"]);
    assert.deepEqual(blr.countries, ["IN"]);
    assert.deepEqual(blr.cities, ["Bengaluru"]);
    assert.equal(blr.workMode, "onsite");

    const remote = normalizeLocation("New York, San Francisco (Remote)", [
      "New York",
    ]);
    assert.deepEqual(remote.countries, ["US"]);
    assert.deepEqual(remote.cities, ["New York", "San Francisco"]);
    assert.equal(remote.workMode, "remote");
    assert.ok(
      remote.warnings.includes(
        "remote_requires_country_eligibility_verification",
      ),
    );

    const unknown = normalizeLocation(null, []);
    assert.equal(unknown.resolutionStatus, "unknown");
    assert.deepEqual(unknown.countries, []);

    const conflict = normalizeLocation("Taipei, Taiwan", ["Tokyo, Japan"]);
    assert.equal(conflict.resolutionStatus, "ambiguous");
    assert.ok(
      conflict.warnings.includes("office_country_differs_from_location_text"),
    );

    // Title keywords must never be used to infer physical location
    const locOnly = normalizeLocation("Taipei, Taiwan", ["Taipei, Taiwan"]);
    assert.deepEqual(locOnly.countries, ["TW"]);
  });
});

describe("title, employment, and role-family classification", () => {
  it("normalizes titles without translating or stripping qualifiers", () => {
    const t = normalizeTitle("  インターンシップ（CGアーティスト）  ");
    assert.equal(t.originalTitle, "  インターンシップ（CGアーティスト）  ");
    assert.equal(t.cleanTitle, "インターンシップ(CGアーティスト)");
    assert.equal(t.matchingTitle, "インターンシップ(cgアーティスト)");
  });

  it("classifies English and Japanese employment, career stage, and avoids false positives", () => {
    assert.equal(
      classifyEmployment("International Sales Manager").employmentType,
      "unknown",
    );
    assert.equal(
      classifyEmployment("Internal Tools Engineer").employmentType,
      "unknown",
    );
    assert.equal(
      classifyEmployment("Internet Reliability Lead").employmentType,
      "unknown",
    );
    assert.equal(
      classifyEmployment("Software Engineer").employmentType,
      "unknown",
    );

    const jpIntern = classifyEmployment("インターンシップ（エンジニア）");
    assert.equal(jpIntern.employmentType, "internship");
    assert.equal(jpIntern.careerStage, "student");
    assert.equal(jpIntern.seniority, "entry");

    const jpGrad = classifyEmployment("プログラマー（新卒）");
    assert.equal(jpGrad.employmentType, "unknown");
    assert.equal(jpGrad.careerStage, "graduate");
    assert.equal(jpGrad.seniority, "entry");

    const jpPartTime = classifyEmployment("ゲームテスター（アルバイト）");
    assert.equal(jpPartTime.employmentType, "part_time");
  });

  it("separates role-family evidence origins, avoids short-token false positives, and falls back to other", () => {
    const rf = classifyRoleFamilies(
      "Machine Learning Intern",
      ["Engineering"],
      "Work on rendering pipelines and distributed systems. We use Go and C and R.",
    );
    assert.deepEqual(rf.titleFamilies, ["machine_learning"]);
    assert.deepEqual(rf.descriptionFamilies, ["graphics", "systems"]);
    assert.ok(rf.families.includes("machine_learning"));
    assert.ok(rf.families.includes("graphics"));

    const other = classifyRoleFamilies(
      "Campaign Executive",
      ["Campaign Management"],
      "Manage advertising campaigns and client accounts.",
    );
    assert.deepEqual(other.families, ["other"]);
  });
});

describe("normalized postings persistence, idempotency, and version coexistence", () => {
  it("persists normalized records idempotently, supports dry-run, preserves raw HTML, and coexists across normalizer versions", () => {
    const conn = openDatabase(":memory:");
    try {
      runMigrations(conn.db);
      const rawHtml = "<script>evil()</script><p>Backend C++ role</p>";
      importDiscoveryCapture(
        conn.db,
        makeCapture([makeOpp({ descriptionHtml: rawHtml })]),
        { registry: TEST_REGISTRY },
      );

      // Dry-run writes zero rows
      const dry = normalizeStoredPostingVersions(conn.db, { dryRun: true });
      assert.equal(dry.dryRun, true);
      assert.equal(dry.newlyNormalized, 1);
      assert.equal(conn.db.select().from(normalizedPostings).all().length, 0);

      // First actual normalization
      const first = normalizeStoredPostingVersions(conn.db);
      assert.equal(first.newlyNormalized, 1);
      assert.equal(first.skippedAlreadyNormalized, 0);

      // Replay is idempotent
      const second = normalizeStoredPostingVersions(conn.db);
      assert.equal(second.newlyNormalized, 0);
      assert.equal(second.skippedAlreadyNormalized, 1);
      assert.equal(conn.db.select().from(normalizedPostings).all().length, 1);

      // Coexist with a second normalizer version
      const v1 = normalizeStoredPostingVersions(conn.db, {
        normalizerVersion: "normalizer-v1",
      });
      assert.equal(v1.newlyNormalized, 1);
      assert.equal(conn.db.select().from(normalizedPostings).all().length, 2);

      // Original posting_versions HTML remains completely unchanged
      const originalVersion = conn.db.select().from(postingVersions).get();
      assert.equal(originalVersion?.descriptionHtml, rawHtml);

      // Stats and filtered listing work as expected
      const stats = getNormalizedStats(conn.db);
      assert.equal(stats.totalNormalized, 1);
      assert.equal(stats.byEmploymentType.internship, 1);

      const jpInterns = listNormalizedSummaries(conn.db, {
        market: "JP",
        employmentType: "internship",
      });
      assert.equal(jpInterns.length, 1);
      assert.equal(jpInterns[0]?.externalPostingId, "S1");

      // Confirm v1 row untouched by v2
      const v1Rows = conn.db
        .select()
        .from(normalizedPostings)
        .where(eq(normalizedPostings.normalizerVersion, "normalizer-v1"))
        .all();
      assert.equal(v1Rows.length, 1);
    } finally {
      conn.close();
    }
  });
});
