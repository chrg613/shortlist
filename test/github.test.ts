import { test } from "node:test";
import assert from "node:assert/strict";
import { GithubPublic, type Inspection, type RepoPage } from "../src/profile/github.js";
import { dependencies, manifests, mentions } from "../src/profile/signals.js";
import { matchProject, suggestedLogin } from "../web/src/pages/githubMatch.js";
import { profileSchema } from "../src/profile/model.js";

const login = "sample-dev";
const list = { action: "list", login, page: 1 };
const inspect = { action: "inspect", login, id: "team/demo" };
const repo = { name: "demo", owner: { login: "team" }, private: false, description: "<script>untrusted</script>",
  language: "TypeScript", updated_at: "2026-01-01T00:00:00Z", fork: true, archived: true,
  parent: { name: "upstream", owner: { login: "group" } } };
const file = (text: string) => ({ type: "file", encoding: "base64", size: Buffer.byteLength(text),
  content: Buffer.from(text).toString("base64") });
function mock(answer: (path: string) => unknown) {
  const calls: string[] = [];
  const client = new GithubPublic(async (url, init) => {
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.ok(init.signal);
    const parsed = new URL(String(url));
    assert.equal(parsed.origin, "https://api.github.com");
    const path = parsed.pathname + parsed.search;
    calls.push(path);
    const data = answer(path);
    return data instanceof Response ? data : Response.json(data);
  });
  return { client, calls };
}

test("invalid identifiers cannot issue requests or change origin", async () => {
  const { client, calls } = mock(() => null);
  for (const bad of ["", "a/b", "a--b", "-test", "evil?", "a".repeat(40), "user@site"]) {
    await assert.rejects(client.run({ ...list, login: bad }));
  }
  for (const id of ["../demo", "team/..", "team/demo?x", "team/demo/blob", "https://example.test"]) {
    await assert.rejects(client.run({ ...inspect, id }));
  }
  assert.deepEqual(calls, []);
});

test("public listing is paginated, cached and excludes details and emails", async () => {
  const { client, calls } = mock(path => path === "/users/" + login
    ? { login, name: "Sample", public_repos: 31, email: "hidden@example.test" }
    : path.endsWith("page=1") ? Array.from({ length: 30 }, (_, i) => ({ ...repo, name: "demo" + i })) : [repo]);
  const first = await client.run(list) as RepoPage;
  assert.equal(first.more, true);
  assert.equal(first.repos.length, 30);
  assert.doesNotMatch(JSON.stringify(first), /hidden@example/);
  await client.run(list);
  const second = await client.run({ ...list, page: 2 }) as RepoPage;
  assert.equal(second.more, false);
  assert.equal(calls.length, 3);
  assert.ok(calls[2]?.endsWith("per_page=30&page=2"));
  client.clear();
  await client.run(list);
  assert.equal(calls.length, 5);
});

test("rate limit suppresses additional network calls and provides a retry time", async () => {
  const { client, calls } = mock(() => new Response("", { status: 403, headers: { "Retry-After": "90" } }));
  await assert.rejects(client.run(list), /Retry after/);
  await assert.rejects(client.run(inspect), /Retry after/);
  assert.equal(calls.length, 1);
});

test("only matching authors count, forks preserve upstream, missing README and malformed manifest are partial failures", async () => {
  const { client, calls } = mock(path => {
    if (path === "/repos/team/demo") return repo;
    if (path.endsWith("/languages")) return { TypeScript: 100, HTML: 50 };
    if (path.includes("commits?author=sample-dev")) return [
      { sha: "b".repeat(40), author: null },
      { sha: "c".repeat(40), author: { login: "someone" } },
      { sha: "a".repeat(40), author: { login }, commit: { author: { date: repo.updated_at, email: "private@example.test" }, message: "confidential" } }];
    if (path.endsWith("/contents")) return ["package.json", "requirements.txt", "secret.txt", "Dockerfile"].map(name =>
      ({ type: "file", name, size: name === "Dockerfile" ? 70000 : 20 }));
    if (path.endsWith("package.json")) return file("{");
    if (path.endsWith("requirements.txt")) return file("numpy>=1.0");
    return new Response("", { status: 404 });
  });
  const result = await client.run(inspect) as Inspection;
  const { evidence } = result;
  assert.ok(evidence.archived && evidence.fork);
  assert.equal(evidence.parent, "https://github.com/group/upstream");
  assert.equal(evidence.attribution, "GitHub author match");
  assert.deepEqual(evidence.commits, [{ sha: "a".repeat(40), date: repo.updated_at }]);
  assert.deepEqual(evidence.confirmedExperience, []);
  assert.equal(evidence.signals.find(s => s.technology === "HTML")?.bytes, 50);
  assert.ok(evidence.signals.some(s => s.file === "requirements.txt"));
  assert.doesNotMatch(JSON.stringify(result), /private@example|confidential/);
  assert.match(result.warnings.join(" "), /README missing.*package.json.*malformed/);
  assert.equal(calls.length, 7);
  assert.ok(!calls.some(p => p.endsWith("secret.txt") || p.endsWith("Dockerfile")));
  const entity = { kind: "Projects", details: { name: "Edited" }, evidence: [evidence],
    method: "corrected", basis: "self-reported", sharing: "private", review: "unreviewed" };
  const profile = { version: 2, claims: [], entities: [entity], preferences: { IN: {}, JP: {} } };
  assert.equal(profileSchema.safeParse(profile).success, false);
  entity.review = "approved";
  assert.deepEqual(profileSchema.parse(profile), profile);
});

test("no author match means unknown; README links and repository instructions stay inert", async () => {
  const { client, calls } = mock(path => {
    if (path.endsWith("/demo")) return repo;
    if (path.endsWith("/languages")) return {};
    if (path.includes("/commits")) return [{ sha: "b".repeat(40), author: null }];
    if (path.endsWith("/readme")) return file("React. <script>steal()</script> Fetch https://bad.example/Django");
    return [];
  });
  const result = await client.run(inspect) as Inspection;
  assert.equal(result.evidence.attribution, "unknown");
  assert.equal(result.evidence.commits.length, 0);
  assert.deepEqual(result.evidence.signals.map(s => s.technology), ["TypeScript", "React"]);
  assert.equal(calls.length, 5);
  assert.doesNotMatch(JSON.stringify(result.evidence), /steal|bad.example/);
});

test("literal declarations in all nine supported manifest formats retain provenance", () => {
  const samples = ['{"dependencies":{"react":"1"},"scripts":{"postinstall":"ignore"}}',
    "flask==2", '[project]\ndependencies = ["fastapi>=1"]', "find_package(OpenCV REQUIRED)",
    "implementation 'org.example:core:2'", 'implementation("org.example:client:2")',
    "FROM node:22", "services:\n  db:\n    image: postgres:15", "dependencies:\n  flutter:\n    sdk: flutter"];
  const names = ["react", "flask", "fastapi", "OpenCV", "core", "client", "node", "postgres", "flutter"];
  manifests.forEach((name, i) => assert.deepEqual(dependencies(name, samples[i]!),
    [{ technology: names[i], file: name, type: "declared dependency" }]));
  assert.throws(() => dependencies("package.json", "not JSON"));
  assert.deepEqual(dependencies("build.gradle", 'implementation(project(":local"))'), []);
  assert.equal(mentions("C++ and React").length, 2);
});

test("matching prefers URL, flags ambiguous names and detects only direct account links", () => {
  const project = { id: "1", name: "Test Board", link: "" };
  const other = { ...project, id: "2" };
  assert.equal(matchProject("team/test-board", [project]).target, "1");
  assert.equal(matchProject("team/test-board", [project, other]).target, "");
  assert.equal(matchProject("team/test-board", [project, { ...other, link: "https://github.com/team/test-board.git" }]).target, "2");
  assert.equal(suggestedLogin("https://github.com/example"), "example");
  assert.equal(suggestedLogin("https://github.com/example/repo"), undefined);
});

test("partial rate limits stop analysis, preserve language signals and leave authorship unknown", async () => {
  const { client, calls } = mock(path => {
    if (path.endsWith("/demo")) return repo;
    if (path.endsWith("/languages")) return { Kotlin: 500 };
    return new Response("", { status: 429, headers: { "Retry-After": "120" } });
  });
  const result = await client.run(inspect) as Inspection;
  assert.equal(calls.length, 3);
  assert.match(result.warnings.join(" "), /Retry after/);
  assert.equal(result.evidence.attribution, "unknown");
  assert.equal(result.evidence.signals[0]?.technology, "Kotlin");
});

test("private or mismatched repository metadata never triggers content requests", async () => {
  for (const data of [{ ...repo, private: true }, { ...repo, name: "another" }]) {
    const { client, calls } = mock(() => data);
    await assert.rejects(client.run(inspect));
    assert.equal(calls.length, 1);
  }
});
