import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase, runMigrations } from "../src/db/client.js";
import { sourcePostings, discoveryRuns } from "../src/db/schema.js";
import { AshbyConnector } from "../src/discovery/connectors/ashby.js";
import { importDiscoveryCapture, validateDiscoveryCapture } from "../src/discovery/ingest.js";
import { normalizeStoredPostingVersions, listNormalizedSummaries } from "../src/discovery/normalization/repository.js";
import { validateSafeDiscoveryListingUrl } from "../src/discovery/url.js";

const source = {
  companyKey: "sample", displayName: "Sample", boardToken: "sample", provider: "ashby",
  targetMarkets: ["JP"] as string[], enabled: true, mappingReviewedAt: "2026-12-21",
  mappingProvenance: "Synthetic fixture", officialDomain: "sample.example",
  careersUrl: "https://sample.example/jobs",
} as const;

function fetchBoard(body: string) {
  return new AshbyConnector({ maxRetries: 0, fetchFn: async (url, init) => {
    assert.equal(url, "https://api.ashbyhq.com/posting-api/job-board/sample?includeCompensation=true");
    assert.equal(init?.redirect, "manual");
    return new Response(body);
  }}).listOpportunities(source);
}

test("Ashby rejects malformed envelopes", async () => {
  for (const body of ["{", '{"jobs":42}']) {
    const result = await fetchBoard(body);
    assert.ok(!result.ok && result.error.code === "MALFORMED_RESPONSE");
  }
});

test("Ashby visibility, field fidelity, provider identity and replay", async () => {
  const job = { id: "abc", title: "Engineer", isListed: true, location: "Tokyo",
    secondaryLocations: [{ location: "Bengaluru" }], workplaceType: "Hybrid",
    employmentType: "Intern", descriptionPlain: "Build tools", compensation: { currency: "JPY" },
    publishedAt: "2026-01-01T00:00:00Z", department: "Engineering", team: "Platform" };
  const result = await fetchBoard(JSON.stringify({ jobs: [job, { ...job, isListed: false, id: "b" },
    { id: "c", title: "Unknown" }, { isListed: true }, { id: "d", title: "Minimal", isListed: true }] }));
  assert.ok(result.ok);
  assert.equal(result.rejectedCount, 3);
  const [first, minimal] = result.opportunities;
  assert.deepEqual(first?.offices, ["Bengaluru"]);
  assert.deepEqual(first?.metadata.compensation, job.compensation);
  assert.equal(first?.publishedAt, job.publishedAt);
  assert.equal(first?.updatedAt, null);
  assert.equal(minimal?.locationText, null);
  const conn = openDatabase(":memory:");
  try {
    runMigrations(conn.db);
    const other = { ...source, companyKey: "second", provider: "greenhouse" } as const;
    const registry = [source, other];
    for (const entry of [source, source, other]) {
      const identity = { companyKey: entry.companyKey, provider: entry.provider };
      const capture = validateDiscoveryCapture({ ...result, ...identity,
        opportunities: result.opportunities.map(item => ({ ...item, ...identity })) });
      importDiscoveryCapture(conn.db, capture, { registry });
    }
    assert.equal(conn.db.select().from(sourcePostings).all().length, 4);
    assert.equal(conn.db.select().from(discoveryRuns).all().length, 2);
    normalizeStoredPostingVersions(conn.db);
    const rows = listNormalizedSummaries(conn.db, { market: "IN", employmentType: "internship" });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.workMode, "hybrid");
  } finally { conn.close(); }
});

test("Ashby URL requires exact HTTPS host, board and id", () => {
  const url = "https://jobs.ashbyhq.com/sample/abc";
  const allowed = (value: string) => validateSafeDiscoveryListingUrl(value,
    { ...source, externalPostingId: "abc" }).allowed;
  assert.ok(allowed(url));
  for (const bad of [url + "/apply", url + "d", url.replace("sample", "other"),
    url.replace(".com", ".com.example"), url.replace("https", "http"),
    url.replace("jobs", "user@jobs"), url.replace(".com", ".com:9000")]) assert.ok(!allowed(bad));
});
