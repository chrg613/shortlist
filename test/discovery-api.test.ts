import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildApp } from "../src/api/app.js";
import { openDatabase, runMigrations } from "../src/db/client.js";
import { seedDemoDatabase } from "../src/db/seed-demo.js";
import { importDiscoveryCapture } from "../src/discovery/ingest.js";
import type {
  DiscoveredOpportunityInput,
  DiscoveryCaptureInput,
} from "../src/discovery/ingest.js";
import { normalizeStoredPostingVersions } from "../src/discovery/normalization/repository.js";
import { runUnifiedRefresh } from "../src/discovery/refresh-cli.js";
import type { SourceEntry } from "../src/discovery/registry.js";
import type { DiscoveryConnector } from "../src/discovery/types.js";
import { validateSafeDiscoveryListingUrl } from "../src/discovery/url.js";

const SYNTH_REGISTRY: readonly SourceEntry[] = [
  {
    companyKey: "alpha-in",
    displayName: "Alpha India",
    provider: "greenhouse",
    boardToken: "alphain",
    officialDomain: "alpha.example",
    careersUrl: "https://alpha.example/careers",
    targetMarkets: ["IN"],
    enabled: true,
    mappingProvenance: "Synthetic test source",
    mappingReviewedAt: "2026-12-21",
  },
  {
    companyKey: "beta-jp",
    displayName: "Beta Japan",
    provider: "greenhouse",
    boardToken: "betajp",
    officialDomain: "beta.example",
    careersUrl: "https://beta.example/careers",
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
    companyKey: "alpha-in",
    boardToken: "alphain",
    externalPostingId: "101",
    internalJobId: "501",
    requisitionId: "REQ-1",
    title: "Backend Software Engineering Intern",
    locationText: "Bengaluru, Onsite",
    postingUrl: "https://boards.greenhouse.io/alphain/jobs/101",
    descriptionHtml: "<p>Build distributed systems.</p>",
    departments: ["Engineering"],
    offices: ["Bangalore"],
    publishedAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    retrievedAt: "2026-12-21T10:00:00.000Z",
    metadata: {},
    ...overrides,
  };
}

function makeCapture(
  companyKey: string,
  boardToken: string,
  displayName: string,
  opps: readonly DiscoveredOpportunityInput[],
  retrievedAt = "2026-12-21T10:00:00.000Z",
): DiscoveryCaptureInput {
  return {
    ok: true,
    provider: "greenhouse",
    companyKey,
    displayName,
    boardToken,
    retrievedAt,
    durationMs: 40,
    totalReturned: opps.length,
    validCount: opps.length,
    rejectedCount: 0,
    rejectedRecords: [],
    opportunities: [...opps],
  };
}

describe("safe external listing URL validation", () => {
  const source = {
    provider: "greenhouse" as const,
    boardToken: "pdi",
    externalPostingId: "5670138004",
  };

  it("allows valid Greenhouse board URLs and rejects invalid hosts, protocols, paths, ports, and credentials", () => {
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://job-boards.greenhouse.io/pdi/jobs/5670138004",
        source,
      ).allowed,
      true,
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://boards.greenhouse.io/pdi/jobs/5670138004",
        source,
      ).allowed,
      true,
    );

    assert.equal(
      validateSafeDiscoveryListingUrl(
        "http://boards.greenhouse.io/pdi/jobs/5670138004",
        source,
      ).reason,
      "non_https_url",
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://evil.example/pdi/jobs/5670138004",
        source,
      ).reason,
      "unapproved_host",
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://boards.greenhouse.io/other/jobs/5670138004",
        source,
      ).reason,
      "unexpected_job_path",
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://boards.greenhouse.io/pdi/jobs/999999",
        source,
      ).reason,
      "unexpected_job_path",
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://user:pass@boards.greenhouse.io/pdi/jobs/5670138004",
        source,
      ).reason,
      "embedded_credentials",
    );
    assert.equal(
      validateSafeDiscoveryListingUrl(
        "https://boards.greenhouse.io:8443/pdi/jobs/5670138004",
        source,
      ).reason,
      "unexpected_port",
    );
  });
});

describe("Discovery API endpoints and isolation", () => {
  it("returns 503 DISCOVERY_UNAVAILABLE when discovery DB is absent while keeping demo endpoints functional", async () => {
    const demoConn = openDatabase(":memory:");
    runMigrations(demoConn.db);
    seedDemoDatabase(demoConn.db);

    const app = buildApp({ db: demoConn, discoveryDb: null });
    try {
      const demoOverview = await app.inject({
        method: "GET",
        url: "/api/overview",
      });
      assert.equal(demoOverview.statusCode, 200);

      const discOverview = await app.inject({
        method: "GET",
        url: "/api/discovery/overview",
      });
      assert.equal(discOverview.statusCode, 503);
      assert.equal(discOverview.json().error.code, "DISCOVERY_UNAVAILABLE");

      const discJobs = await app.inject({
        method: "GET",
        url: "/api/discovery/jobs",
      });
      assert.equal(discJobs.statusCode, 503);
    } finally {
      await app.close();
      demoConn.close();
    }
  });

  it("filters multi-country, Japanese Unicode, role family, combined filters, pagination, and isolates from demo DB", async () => {
    const demoConn = openDatabase(":memory:");
    const discConn = openDatabase(":memory:");
    runMigrations(demoConn.db);
    runMigrations(discConn.db);
    seedDemoDatabase(demoConn.db);

    importDiscoveryCapture(
      discConn.db,
      makeCapture("alpha-in", "alphain", "Alpha India", [
        makeOpp({
          externalPostingId: "101",
          title: "Backend Software Engineering Intern",
          locationText: "Bengaluru, Onsite",
        }),
        makeOpp({
          externalPostingId: "102",
          title: "Platform Engineer",
          locationText:
            "Amsterdam, North Holland, Netherlands; Berlin; London, UK",
          offices: ["Berlin, Germany", "London, UK"],
          postingUrl: "https://evil.example/alphain/jobs/102",
        }),
      ]),
      { registry: SYNTH_REGISTRY },
    );

    importDiscoveryCapture(
      discConn.db,
      makeCapture("beta-jp", "betajp", "Beta Japan", [
        makeOpp({
          companyKey: "beta-jp",
          boardToken: "betajp",
          externalPostingId: "201",
          title: "インターンシップ（サウンドプログラマー）",
          locationText: "Japan, Tokyo",
          offices: [],
          postingUrl: "https://job-boards.greenhouse.io/betajp/jobs/201",
        }),
        makeOpp({
          companyKey: "beta-jp",
          boardToken: "betajp",
          externalPostingId: "202",
          title: "プログラマー（新卒）",
          locationText: "Japan, Tokyo",
          offices: ["Japan"],
          postingUrl: "https://job-boards.greenhouse.io/betajp/jobs/202",
        }),
      ]),
      { registry: SYNTH_REGISTRY },
    );

    normalizeStoredPostingVersions(discConn.db);

    const app = buildApp({ db: demoConn, discoveryDb: discConn });
    try {
      // Demo overview must remain completely isolated (10 demo opportunities, not 14).
      const demoOv = await app.inject({ method: "GET", url: "/api/overview" });
      assert.equal(demoOv.json().data.totalOpportunities, 10);

      const discOv = await app.inject({
        method: "GET",
        url: "/api/discovery/overview",
      });
      assert.equal(discOv.statusCode, 200);
      assert.equal(discOv.json().data.distinctPostings, 4);
      assert.equal(discOv.json().data.sources.length, 2);
      assert.equal(discOv.json().data.internshipCount, 2);
      assert.equal(discOv.json().data.graduateCount, 1);
      assert.equal(discOv.json().data.normalizationCoverage.normalizedCount, 4);

      // Combined country=IN + employmentType=internship
      const inInterns = await app.inject({
        method: "GET",
        url: "/api/discovery/jobs?country=IN&employmentType=internship",
      });
      assert.equal(inInterns.statusCode, 200);
      assert.equal(inInterns.json().meta.total, 1);
      assert.equal(inInterns.json().data[0].externalPostingId, "101");

      // Multi-country membership: DE matches 102
      const deJobs = await app.inject({
        method: "GET",
        url: "/api/discovery/jobs?country=DE",
      });
      assert.equal(deJobs.json().meta.total, 1);
      const badUrlDetail = await app.inject({
        method: "GET",
        url: `/api/discovery/jobs/${deJobs.json().data[0].id}`,
      });
      assert.equal(badUrlDetail.json().data.safeExternalUrl, null);
      assert.equal(
        badUrlDetail.json().data.externalUrlBlockedReason,
        "unapproved_host",
      );

      // Japanese Unicode search + role family filter
      const jpAudio = await app.inject({
        method: "GET",
        url: `/api/discovery/jobs?search=${encodeURIComponent("サウンド")}&roleFamily=audio_engineering`,
      });
      assert.equal(jpAudio.statusCode, 200);
      assert.equal(jpAudio.json().meta.total, 1);
      assert.equal(jpAudio.json().data[0].externalPostingId, "201");

      // Pagination
      const page2 = await app.inject({
        method: "GET",
        url: "/api/discovery/jobs?page=2&pageSize=2",
      });
      assert.equal(page2.statusCode, 200);
      assert.equal(page2.json().data.length, 2);
      assert.equal(page2.json().meta.totalPages, 2);
    } finally {
      await app.close();
      demoConn.close();
      discConn.close();
    }
  });

  it("serves latest posting version and marks un-normalized newer version as pending rather than serving stale normalized data", async () => {
    const demoConn = openDatabase(":memory:");
    const discConn = openDatabase(":memory:");
    runMigrations(demoConn.db);
    runMigrations(discConn.db);

    importDiscoveryCapture(
      discConn.db,
      makeCapture(
        "alpha-in",
        "alphain",
        "Alpha India",
        [makeOpp({ externalPostingId: "101", title: "Intern v1" })],
        "2026-12-21T10:00:00.000Z",
      ),
      { registry: SYNTH_REGISTRY },
    );
    normalizeStoredPostingVersions(discConn.db);

    // Import v2 without running normalization yet
    importDiscoveryCapture(
      discConn.db,
      makeCapture(
        "alpha-in",
        "alphain",
        "Alpha India",
        [
          makeOpp({
            externalPostingId: "101",
            title: "Senior Engineer v2",
            retrievedAt: "2026-12-21T11:00:00.000Z",
          }),
        ],
        "2026-12-21T11:00:00.000Z",
      ),
      { registry: SYNTH_REGISTRY },
    );

    const app = buildApp({ db: demoConn, discoveryDb: discConn });
    try {
      const listRes = await app.inject({
        method: "GET",
        url: "/api/discovery/jobs",
      });
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.json().data[0].originalTitle, "Senior Engineer v2");
      assert.equal(listRes.json().data[0].normalizationStatus, "pending");
      assert.equal(listRes.json().data[0].employmentType, "unknown");

      const detailRes = await app.inject({
        method: "GET",
        url: `/api/discovery/jobs/${listRes.json().data[0].id}`,
      });
      assert.equal(detailRes.json().data.latestVersion, 2);
      assert.equal(detailRes.json().data.normalizationStatus, "pending");
      assert.equal(detailRes.json().data.cleanDescription, null);
    } finally {
      await app.close();
      demoConn.close();
      discConn.close();
    }
  });
});

describe("unified discovery refresh command", () => {
  it("handles partial refresh failures and offline idempotency without external requests", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "shortlist-refresh-test-"));
    const saveDir = join(tempDir, "captures");
    const dbConn = openDatabase(":memory:");
    runMigrations(dbConn.db);

    try {
      const mockConnector: DiscoveryConnector = {
        provider: "greenhouse",
        listOpportunities: async (source) => {
          if (source.companyKey === "beta-jp") {
            return {
              ok: false,
              provider: "greenhouse",
              companyKey: source.companyKey,
              displayName: source.displayName,
              boardToken: source.boardToken,
              retrievedAt: "2026-12-21T10:00:00.000Z",
              durationMs: 10,
              error: {
                code: "HTTP_ERROR",
                message: "Simulated 500",
                statusCode: 500,
                retryable: true,
              },
            };
          }
          return {
            ok: true,
            provider: "greenhouse",
            companyKey: source.companyKey,
            displayName: source.displayName,
            boardToken: source.boardToken,
            retrievedAt: "2026-12-21T10:00:00.000Z",
            durationMs: 15,
            totalReturned: 1,
            validCount: 1,
            rejectedCount: 0,
            rejectedRecords: [],
            opportunities: [makeOpp()],
          };
        },
      };

      const onlineSummary = await runUnifiedRefresh({
        db: dbConn.db,
        registry: SYNTH_REGISTRY,
        saveDir,
        connector: mockConnector,
        sleepFn: async () => {},
        intervalMs: 0,
      });

      assert.deepEqual(onlineSummary.successfulSources, ["alpha-in"]);
      assert.equal(onlineSummary.failedSources.length, 1);
      assert.equal(onlineSummary.failedSources[0]?.companyKey, "beta-jp");
      assert.equal(onlineSummary.newPostings, 1);
      assert.equal(onlineSummary.newNormalizedRecords, 1);
      assert.equal(onlineSummary.savedFiles.length, 2);

      // Add a synthetic capture file and verify offline refresh idempotency
      writeFileSync(
        join(saveDir, "extra.json"),
        JSON.stringify(
          makeCapture(
            "beta-jp",
            "betajp",
            "Beta Japan",
            [
              makeOpp({
                companyKey: "beta-jp",
                boardToken: "betajp",
                externalPostingId: "201",
                title: "インターンシップ（エンジニア）",
                locationText: "Japan, Tokyo",
              }),
            ],
            "2026-12-21T11:00:00.000Z",
          ),
        ),
        "utf8",
      );

      const offline1 = await runUnifiedRefresh({
        db: dbConn.db,
        registry: SYNTH_REGISTRY,
        saveDir,
        offline: true,
      });
      assert.equal(offline1.mode, "offline");
      assert.equal(offline1.newPostings, 1);
      assert.equal(offline1.newNormalizedRecords, 1);
      assert.equal(offline1.duplicateCapturesSkipped, 2);

      const offline2 = await runUnifiedRefresh({
        db: dbConn.db,
        registry: SYNTH_REGISTRY,
        saveDir,
        offline: true,
      });
      assert.equal(offline2.newPostings, 0);
      assert.equal(offline2.newNormalizedRecords, 0);
      assert.equal(offline2.duplicateCapturesSkipped, 3);
    } finally {
      dbConn.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

import Fastify from "fastify";
import {registerAnalysis} from "../src/analysis/routes.js";

it("gates career and discovery separately and falls back on provider failure", async t=>{
  const db=openDatabase(":memory:");
  const dir=mkdtempSync(join(tmpdir(),"analysis-gates-"));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  runMigrations(db.db);
  importDiscoveryCapture(db.db,makeCapture("alpha-in","alphain","Alpha India",[
    makeOpp({descriptionHtml:"Python required. Contact SyntheticMarker."})
  ]),{registry:SYNTH_REGISTRY});
  normalizeStoredPostingVersions(db.db);
  const bodies:string[]=[];
  t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    bodies.push(String(init.body));
    return Response.json({error:{code:400}},{status:400});
  });
  for(const feature of ["none","career","discovery"]){
    const app=Fastify();
    registerAnalysis(app,db,undefined,dir,{GEMINI_API_KEY:"fake-key",SHORTLIST_AI_ENABLED:String(feature==="discovery"),
      SHORTLIST_CAREER_AI_ENABLED:String(feature==="career"),SHORTLIST_AI_RETRIES:"0"});
    const status=(await app.inject("/api/analysis/status")).json();
    assert.equal(status.enabled,feature==="discovery");
    assert.equal(status.careerEnabled,feature==="career");
    for(const career of [true,false]){
      const before=bodies.length;
      const result=await app.inject({method:"POST",url:"/api/analysis/job",payload:{id:1,confirm:true,...(career?{career:true}:{})}});
      const enabled=feature===(career?"career":"discovery");
      assert.equal(result.json().status,enabled?"fallback":"disabled");
      assert.equal(bodies.length-before,Number(enabled));
      if(enabled&&career)assert.doesNotMatch(bodies.at(-1)!,/SyntheticMarker/);
    }
    await app.close();
  }
});

import {getDiscoveryOverview} from "../src/api/services/discovery.js";
it("collection health distinguishes empty, latest observed, missing and historical postings",()=>{
  const db=openDatabase(":memory:");
  try{
    runMigrations(db.db);
    assert.equal(getDiscoveryOverview(db).activePostings,0);
    for(const n of [2,1]){
      const retrievedAt=new Date(Date.now()-n*60000).toISOString();
      const rows=Array.from({length:n},(_,i)=>makeOpp({retrievedAt,externalPostingId:String(i+1)}));
      importDiscoveryCapture(db.db,makeCapture("alpha-in","alphain","Alpha India",rows,retrievedAt),{registry:SYNTH_REGISTRY});
      assert.equal(getDiscoveryOverview(db).activePostings,n);
    }
    assert.equal(getDiscoveryOverview(db).distinctPostings,2);
  }finally{db.close()}
});
