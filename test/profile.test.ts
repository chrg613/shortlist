import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/api/app.js";
import { openDatabase, runMigrations } from "../src/db/client.js";
import { extractClaims, readResume } from "../src/profile/import.js";

function pdf(stream: string) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let data = "%PDF-1.4\n";
  let offsets = "0000000000 65535 f \n";
  objects.forEach((obj, i) => {
    offsets += String(data.length).padStart(10, "0") + " 00000 n \n";
    data += (i + 1) + " 0 obj\n" + obj + "\nendobj\n";
  });
  return Buffer.from(data + "xref\n0 6\n" + offsets + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + data.length + "\n%%EOF");
}

test("local text PDF extraction and image-only rejection", async () => {
  const text = await readResume(pdf("BT /F1 12 Tf 30 710 Td (Skills: TypeScript, C++) Tj ET"), "pdf");
  assert.deepEqual(extractClaims(text).map(c => c.value), ["TypeScript", "C++"]);
  await assert.rejects(readResume(pdf("0 0 100 100 re f"), "pdf"));
});

test("malformed, oversized and mislabeled resumes fail closed", async () => {
  await assert.rejects(readResume(Buffer.from("%PDF-broken"), "pdf"));
  await assert.rejects(readResume(Buffer.from("text"), "pdf"));
  await assert.rejects(readResume(Buffer.from([255]), "txt"));
  await assert.rejects(readResume(Buffer.alloc(2097153), "txt"));
});

test("UTF-8 claims preserve source and ambiguity without assuming graduation", async () => {
  const rows = extractClaims(await readResume(Buffer.from(
    "山田 花子\none@example.test | two@example.test\nEducation\nCollege 2023–2027\nSkills: C++, C#, .NET\nLanguages\n日本語"), "txt"));
  assert.equal(rows[0]?.value, "山田 花子");
  assert.equal(rows[0]?.method, "inferred");
  assert.equal(rows.filter(r => r.field === "Email").length, 2);
  assert.equal(rows.some(r => r.field === "Expected graduation"), false);
  assert.deepEqual(rows.filter(r => r.field === "Technical skills").map(r => r.value), ["C++", "C#", ".NET"]);
  assert.ok(rows.every(r => r.sharing === "private" && r.review === "unreviewed" &&
    r.basis === "self-reported" && r.supportingText && r.reference.includes("line")));
  assert.equal(extractClaims("Education\nBEng Expected May 2027").find(r => r.field === "Expected graduation")?.value, "May 2027");
});

test("combined header, phone and internship in experience remain suggestions", () => {
  const rows = extractClaims("Test Person | person@example.test\nMobile: +91 1234567890\nExperience\nSoftware Intern\nSummary\nOther text");
  assert.deepEqual(rows.map(row => row.field), ["Email", "Name", "Phone", "Internships"]);
});

test("profile preview, approval, correction, isolation, stale writes and confirmed deletion", async () => {
  const directory = mkdtempSync(join(tmpdir(), "synthetic-profile-"));
  const db = openDatabase(":memory:");
  const discoveryDb = openDatabase(":memory:");
  runMigrations(db.db);
  runMigrations(discoveryDb.db);
  const create = () => buildApp({ db, discoveryDb, profileDirectory: directory });
  let app = create();
  const url = "/api/profile";
  const upload = { kind: "txt", content: Buffer.from("Example Person\nSkills: Rust").toString("base64") };
  const preview = () => app.inject({ method: "POST", url: url + "/preview", payload: upload });
  try {
    assert.equal((await app.inject({ method: "POST", url: url + "/preview", payload: { ...upload, kind: "doc" } })).statusCode, 400);
    const claim = (await preview()).json().data[0];
    assert.equal(readdirSync(directory).length, 0);
    const preferences = { IN: { monthlyStipend: { amount: 20000, currency: "INR" } }, JP: {} };
    const put = () => app.inject({ method: "PUT", url, payload: { revision: null, profile: { claims: [claim], preferences } } });
    assert.equal((await put()).statusCode, 400);
    claim.review = "rejected";
    assert.equal((await put()).statusCode, 400);
    Object.assign(claim, { review: "approved", method: "corrected", value: "Corrected Person" });
    const revision = (await put()).json().data.revision;
    assert.equal(statSync(join(directory, "candidate.json")).mode & 0o777, 0o600);
    assert.equal((await put()).statusCode, 409);
    await app.close();
    app = create();
    await preview();
    const saved = (await app.inject({ url })).json().data.profile;
    assert.deepEqual(saved, { claims: [claim], preferences });
    for (const endpoint of ["/api/health", "/api/discovery/overview"]) {
      const response = await app.inject({ url: endpoint });
      assert.equal(response.statusCode, 200);
      assert.doesNotMatch(response.body, /Corrected Person|Example Person/);
    }
    for (const conn of [db, discoveryDb]) assert.ok(!conn.sqlite.serialize().includes("Corrected Person"));
    const clear = (confirm: boolean) => app.inject({ method: "DELETE", url, payload: { revision, confirm } });
    assert.equal((await clear(false)).statusCode, 400);
    assert.equal((await clear(true)).statusCode, 200);
    assert.equal(readdirSync(directory).length, 0);
    assert.equal((await app.inject({ url })).json().data.profile, null);
  } finally {
    await app.close();
    db.close();
    discoveryDb.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

import { deterministic } from "../src/profile/structured.js";
import { engineering } from "./engineering.js";

function verifyGrouped(text: string) {
  const { entities, claims } = deterministic.extract(text);
  assert.equal(claims.length, 0);
  assert.equal(entities.length, 9);
  const school = entities.find(e => e.kind === "Education")!;
  assert.equal(school.details.cgpa, "8.7/10");
  assert.equal(school.details.expectedGraduation, "May 2027");
  assert.equal(school.details.specialization, "Computer Science");
  assert.equal(school.details.coursework?.length, 4);
  const job = entities.find(e => e.kind === "Experience")!;
  assert.equal(job.details.employmentType, "Internship");
  assert.equal(job.details.company, "Juniper Systems");
  assert.equal(job.details.role, "Software Engineering Intern");
  assert.equal(job.details.workMode, "Remote");
  assert.equal(job.details.startDate, "May 2025");
  assert.deepEqual(job.details.responsibilities, ["Built an event pipeline for approval workflows.",
    "Added unit tests for shared modules.", "Reduced duplicate requests with a cache."]);
  assert.match(job.evidence[0]!.supportingText!, /approval\nworkflows\./);
  assert.match(job.evidence[0]!.reference, /lines \d+–\d+/);
  const projects = entities.filter(e => e.kind === "Projects");
  assert.equal(projects.length, 4);
  assert.equal(projects[0]?.details.status, "In Progress");
  assert.deepEqual(projects.map(e => e.details.technologies), [
    ["React", "TypeScript", "SQLite"], ["Python", "Flask"], ["C++", "SQL"], ["TensorFlow", "Python"]]);
  assert.equal(entities.filter(e => e.kind === "Achievements").length, 2);
  const skills = entities.find(e => e.kind === "Skills")!;
  assert.equal(Object.keys(skills.details).length, 6);
  assert.deepEqual(skills.details.machineLearning, ["TensorFlow", "NLP"]);
  assert.deepEqual(skills.details.coreCS, ["Data Structures", "Algorithms"]);
  assert.ok(entities.every(e => e.sharing === "private" && e.review === "unreviewed"));
}

test("engineering resume groups source lines and recognizes reordered sections and role-first headers", () => {
  verifyGrouped(engineering);
  const chunks = engineering.split(/\n(?=Experience\n|Projects\n|Technical Skills\n|Achievements\n)/);
  verifyGrouped(chunks.reverse().join("\n").replace("Juniper Systems | May 2025 – July 2025\nSoftware Engineering Intern | Remote",
    "Software Engineering Intern at Juniper Systems\nRemote | May 2025 - July 2025"));
});

test("positioned PDF lines reconstruct wrapped coursework, bullets and project boundaries", async () => {
  const stream = engineering.replaceAll("•", "-").replaceAll("–", "-").replaceAll("—", "-")
    .split("\n").map((s, i) => "BT /F1 10 Tf 20 " + (765 - i * 15) + " Td (" + s + ") Tj ET").join("\n");
  verifyGrouped(await readResume(pdf(stream), "pdf"));
});

test("language headings separate technical categories from explicit human proficiency", () => {
  const result = deterministic.extract("Languages: C++, SQL, NLP, TensorFlow, React\nSpoken Languages\nEnglish (Fluent), Hindi\nEducation\nExample College\nCoursework: Statistics");
  assert.deepEqual(result.entities.filter(r => r.kind === "Languages").map(r => r.details),
    [{ language: "English", proficiency: "Fluent" }, { language: "Hindi", proficiency: undefined }]);
  assert.deepEqual(result.entities.find(e => e.kind === "Skills")?.details,
    { programmingLanguages: ["C++", "SQL"], frameworks: ["React"], machineLearning: ["NLP", "TensorFlow"] });
});

test("legacy corrections survive structured saves, downgrade attempts and reopen", async () => {
  const directory = mkdtempSync(join(tmpdir(), "synthetic-legacy-"));
  const db = openDatabase(":memory:");
  const app = buildApp({ db, profileDirectory: directory });
  const url = "/api/profile";
  const claims = [{ ...extractClaims("Projects\nUnclear fragment")[0], review: "approved",
    method: "corrected", value: "Manual revision" }];
  const old = { claims, preferences: { IN: {}, JP: {} } };
  const put = (profile: object, revision: string | null) => app.inject({ method: "PUT", url, payload: { profile, revision } });
  try {
    const revision = (await put(old, null)).json().data.revision;
    assert.deepEqual((await app.inject({ url })).json().data.profile, old);
    const entities = deterministic.extract(engineering).entities;
    assert.equal((await put({ ...old, version: 2, entities }, revision)).statusCode, 400);
    const profile = { ...old, version: 2, entities: entities.map(e => ({ ...e, review: "approved" })) };
    const latest = (await put(profile, revision)).json().data.revision;
    assert.equal((await put(old, latest)).statusCode, 409);
    assert.deepEqual((await app.inject({ url })).json().data.profile, JSON.parse(JSON.stringify(profile)));
  } finally {
    await app.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("unlabelled technology rows and project links stay attached to the correct project", () => {
  const records = deterministic.extract("Projects\nGrid View\nReact, Flask, SQL\n• Shows grid\nmodules.\nGraph View\nPython, TensorFlow\nhttps://github.com/example/graph\n• Maps nodes.\nAchievements\nWon a robotics\ncompetition.\nSecured second place.").entities;
  const projects = records.filter(r => r.kind === "Projects");
  assert.equal(projects.length, 2);
  assert.deepEqual(projects[0]?.details.technologies, ["React", "Flask", "SQL"]);
  assert.equal(projects[1]?.details.repositoryUrl, "https://github.com/example/graph");
  assert.equal(records.filter(r => r.kind === "Achievements").length, 2);
});
