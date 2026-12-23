import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isInternshipLikeTitle } from "../src/discovery/classify.js";
import { runDiscovery } from "../src/discovery/cli.js";
import {
  buildGreenhouseJobsUrl,
  GreenhouseConnector,
} from "../src/discovery/connectors/greenhouse.js";
import {
  loadSourceRegistry,
  validateSourceRegistry,
} from "../src/discovery/registry.js";
import type {
  DiscoverySourceDescriptor,
  FetchLike,
  FetchLikeResponse,
} from "../src/discovery/types.js";

const SAMPLE_SOURCE: DiscoverySourceDescriptor = {
  companyKey: "acme-example",
  displayName: "Acme Example",
  provider: "greenhouse",
  boardToken: "acmeexample",
};

function makeResponse(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): FetchLikeResponse {
  const lower = new Map<string, string>(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) => lower.get(name.toLowerCase()) ?? null,
    },
    text: async () => body,
  };
}

describe("source registry validation", () => {
  it("loads the version-controlled config/sources.json with all seven approved sources", () => {
    const sources = loadSourceRegistry();
    assert.equal(sources.length, 7);
    assert.deepEqual(
      sources.map((s) => `${s.companyKey}:${s.provider}:${s.boardToken}`),
      [
        "enterpret:greenhouse:enterpret",
        "polyphony-digital:greenhouse:pdi",
        "appier:greenhouse:appier",
        "razorpay:greenhouse:razorpaysoftwareprivatelimited",
        "singlestore:greenhouse:singlestore",
        "applied-intuition:ashby:applied",
        "wayve:ashby:wayve",
      ],
    );
    assert.ok(sources.every((s) => s.mappingReviewedAt === "2026-12-21"));
  });

  it("rejects duplicate company keys, duplicate provider+token, invalid tokens, empty names, bad URLs, and unsupported providers", () => {
    const base = {
      companyKey: "alpha",
      displayName: "Alpha",
      provider: "greenhouse",
      boardToken: "alpha-board",
      officialDomain: "alpha.example",
      careersUrl: "https://alpha.example/careers",
      targetMarkets: ["IN"],
      enabled: true,
      mappingProvenance: "Synthetic test entry",
      mappingReviewedAt: "2026-12-21",
    };

    assert.throws(() =>
      validateSourceRegistry([
        base,
        { ...base, boardToken: "alpha-second" },
      ]),
    );
    assert.throws(() =>
      validateSourceRegistry([
        base,
        { ...base, companyKey: "alpha-two" },
      ]),
    );
    assert.throws(() =>
      validateSourceRegistry([
        { ...base, boardToken: "https://evil.example/board" },
      ]),
    );
    assert.throws(() =>
      validateSourceRegistry([{ ...base, boardToken: "../etc/passwd" }]),
    );
    assert.throws(() =>
      validateSourceRegistry([{ ...base, displayName: "   " }]),
    );
    assert.throws(() =>
      validateSourceRegistry([{ ...base, careersUrl: "http://insecure.example" }]),
    );
    assert.throws(() =>
      validateSourceRegistry([{ ...base, provider: "lever" }]),
    );
  });

  it("rejects invalid board tokens when building Greenhouse URLs", () => {
    assert.equal(
      buildGreenhouseJobsUrl("valid_token-1"),
      "https://boards-api.greenhouse.io/v1/boards/valid_token-1/jobs?content=true",
    );
    assert.throws(() => buildGreenhouseJobsUrl("https://evil.example/api"));
    assert.throws(() => buildGreenhouseJobsUrl("a/b"));
  });
});

describe("Greenhouse connector parsing and reliability", () => {
  it("parses normal jobs, separates posting ID and internal job ID, preserves Unicode and inert HTML", async () => {
    const payload = JSON.stringify({
      jobs: [
        {
          id: 9001,
          internal_job_id: 42,
          requisition_id: "REQ-01",
          title: "ソフトウェアエンジニア インターン",
          location: { name: "Tokyo, Japan; Remote" },
          absolute_url: "https://boards.greenhouse.io/acmeexample/jobs/9001",
          content: "<p>Hello &lt;script&gt;alert(1)&lt;/script&gt;</p>",
          departments: [{ id: 1, name: "Engineering" }],
          offices: [{ id: 2, name: "Tokyo" }],
          first_published: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-10T00:00:00Z",
        },
        {
          // Missing optional fields and null internal_job_id; no first_published
          id: "9002",
          internal_job_id: null,
          title: "Backend Intern",
          updated_at: "2026-12-11T00:00:00Z",
        },
        {
          // Malformed job (missing title) should be rejected without dropping valid jobs
          id: 9003,
        },
      ],
    });

    let capturedInit: RequestInit | undefined;
    const fetchFn: FetchLike = async (_url, init) => {
      capturedInit = init;
      return makeResponse(200, payload);
    };

    const connector = new GreenhouseConnector({
      fetchFn,
      nowFn: () => new Date("2026-12-21T00:00:00.000Z"),
      sleepFn: async () => {},
    });

    const result = await connector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(capturedInit?.redirect, "manual");
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.totalReturned, 3);
    assert.equal(result.validCount, 2);
    assert.equal(result.rejectedCount, 1);

    const first = result.opportunities[0];
    assert.ok(first);
    assert.equal(first.externalPostingId, "9001");
    assert.equal(first.internalJobId, "42");
    assert.equal(first.title, "ソフトウェアエンジニア インターン");
    assert.equal(first.locationText, "Tokyo, Japan; Remote");
    assert.equal(
      first.descriptionHtml,
      "<p>Hello &lt;script&gt;alert(1)&lt;/script&gt;</p>",
    );
    assert.deepEqual(first.departments, ["Engineering"]);
    assert.deepEqual(first.offices, ["Tokyo"]);
    assert.equal(first.publishedAt, "2026-12-01T00:00:00Z");

    const second = result.opportunities[1];
    assert.ok(second);
    assert.equal(second.externalPostingId, "9002");
    assert.equal(second.internalJobId, null);
    // Must NOT copy updated_at into publishedAt
    assert.equal(second.publishedAt, null);
    assert.equal(second.updatedAt, "2026-12-11T00:00:00Z");
    assert.equal(second.locationText, null);
  });

  it("handles empty board and malformed entire response", async () => {
    const emptyConnector = new GreenhouseConnector({
      fetchFn: async () => makeResponse(200, JSON.stringify({ jobs: [] })),
    });
    const emptyRes = await emptyConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(emptyRes.ok, true);
    if (emptyRes.ok) {
      assert.equal(emptyRes.totalReturned, 0);
      assert.equal(emptyRes.validCount, 0);
    }

    const badJsonConnector = new GreenhouseConnector({
      fetchFn: async () => makeResponse(200, "{not-json"),
    });
    const badJsonRes = await badJsonConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(badJsonRes.ok, false);
    if (!badJsonRes.ok) {
      assert.equal(badJsonRes.error.code, "MALFORMED_RESPONSE");
    }

    const badShapeConnector = new GreenhouseConnector({
      fetchFn: async () => makeResponse(200, JSON.stringify({ items: [] })),
    });
    const badShapeRes =
      await badShapeConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(badShapeRes.ok, false);
    if (!badShapeRes.ok) {
      assert.equal(badShapeRes.error.code, "MALFORMED_RESPONSE");
    }
  });

  it("does not retry HTTP 404, retries 429 honoring Retry-After, and retries bounded 500s", async () => {
    let calls404 = 0;
    const c404 = new GreenhouseConnector({
      fetchFn: async () => {
        calls404 += 1;
        return makeResponse(404, "Not found");
      },
      sleepFn: async () => {},
    });
    const r404 = await c404.listOpportunities(SAMPLE_SOURCE);
    assert.equal(calls404, 1);
    assert.equal(r404.ok, false);
    if (!r404.ok) {
      assert.equal(r404.error.code, "HTTP_ERROR");
      assert.equal(r404.error.statusCode, 404);
      assert.equal(r404.error.retryable, false);
    }

    const sleepCalls: number[] = [];
    let calls429 = 0;
    const c429 = new GreenhouseConnector({
      fetchFn: async () => {
        calls429 += 1;
        if (calls429 === 1) {
          return makeResponse(429, "Too many requests", { "retry-after": "2" });
        }
        return makeResponse(200, JSON.stringify({ jobs: [] }));
      },
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });
    const r429 = await c429.listOpportunities(SAMPLE_SOURCE);
    assert.equal(r429.ok, true);
    assert.equal(calls429, 2);
    assert.deepEqual(sleepCalls, [2000]);

    let calls500 = 0;
    const c500 = new GreenhouseConnector({
      maxRetries: 2,
      fetchFn: async () => {
        calls500 += 1;
        return makeResponse(500, "Server error");
      },
      sleepFn: async () => {},
    });
    const r500 = await c500.listOpportunities(SAMPLE_SOURCE);
    assert.equal(calls500, 3);
    assert.equal(r500.ok, false);
    if (!r500.ok) {
      assert.equal(r500.error.code, "HTTP_ERROR");
      assert.equal(r500.error.statusCode, 500);
    }
  });

  it("rejects redirects, handles timeouts, and rejects oversized responses", async () => {
    const redirectConnector = new GreenhouseConnector({
      fetchFn: async () =>
        makeResponse(302, "", { location: "https://evil.example" }),
    });
    const rRedirect = await redirectConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(rRedirect.ok, false);
    if (!rRedirect.ok) {
      assert.equal(rRedirect.error.code, "REDIRECT_REJECTED");
    }

    const timeoutConnector = new GreenhouseConnector({
      maxRetries: 0,
      timeoutMs: 50,
      fetchFn: async () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        throw err;
      },
    });
    const rTimeout = await timeoutConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(rTimeout.ok, false);
    if (!rTimeout.ok) {
      assert.equal(rTimeout.error.code, "TIMEOUT");
    }

    const largeConnector = new GreenhouseConnector({
      maxResponseBytes: 10,
      fetchFn: async () => makeResponse(200, JSON.stringify({ jobs: [] })),
    });
    const rLarge = await largeConnector.listOpportunities(SAMPLE_SOURCE);
    assert.equal(rLarge.ok, false);
    if (!rLarge.ok) {
      assert.equal(rLarge.error.code, "RESPONSE_TOO_LARGE");
    }
  });

  it("keeps successful sources when another source fails and sleeps sequentially between boards", async () => {
    const sources = loadSourceRegistry().slice(0, 2);
    const sleeps: number[] = [];

    const results = await runDiscovery(
      sources,
      {
        provider: "greenhouse",
        listOpportunities: async (source) => {
          if (source.companyKey === "enterpret") {
            return {
              ok: false,
              provider: "greenhouse",
              companyKey: source.companyKey,
              displayName: source.displayName,
              boardToken: source.boardToken,
              retrievedAt: "2026-12-21T00:00:00.000Z",
              durationMs: 1,
              error: {
                code: "HTTP_ERROR",
                message: "HTTP 500",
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
            retrievedAt: "2026-12-21T00:00:00.000Z",
            durationMs: 1,
            totalReturned: 1,
            validCount: 1,
            rejectedCount: 0,
            rejectedRecords: [],
            opportunities: [],
          };
        },
      },
      async (ms) => {
        sleeps.push(ms);
      },
      1000,
    );

    assert.equal(results.length, 2);
    assert.equal(results[0]?.ok, false);
    assert.equal(results[1]?.ok, true);
    assert.deepEqual(sleeps, [1000]);
  });
});

describe("exploratory internship title classification", () => {
  it("matches English and Japanese internship indicators without false positives", () => {
    assert.equal(isInternshipLikeTitle("Software Engineering Intern"), true);
    assert.equal(isInternshipLikeTitle("Summer 2027 Internship"), true);
    assert.equal(isInternshipLikeTitle("ML Interns (Tokyo)"), true);
    assert.equal(isInternshipLikeTitle("エンジニア インターン"), true);
    assert.equal(isInternshipLikeTitle("インターンシップ募集"), true);

    assert.equal(isInternshipLikeTitle("International Sales Manager"), false);
    assert.equal(isInternshipLikeTitle("Internal Tools Engineer"), false);
    assert.equal(isInternshipLikeTitle("Internet Reliability Lead"), false);
    assert.equal(isInternshipLikeTitle("Senior Backend Engineer"), false);
  });
});
