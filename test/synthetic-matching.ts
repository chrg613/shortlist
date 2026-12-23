import { profileSchema } from "../src/profile/model.js";
import { openReadonlyDatabase } from "../src/db/client.js";
import { readJobs } from "../src/matching/storage.js";
import { rank } from "../src/matching/rank.js";
import { fileURLToPath } from "node:url";

const approved = { evidence: [{ source: "manual", reference: "Synthetic fixture" }],
  method: "manual", basis: "self-reported", sharing: "private", review: "approved" };
export const synthetic = profileSchema.parse({
  version: 2, claims: [], preferences: { IN: { interested: true, monthlyStipend: { amount: 20000, currency: "INR" },
    annualSalary: { amount: 900000, currency: "INR" } }, JP: { interested: true, authorization: "sponsorship" } },
  entities: [
    { ...approved, kind: "Education", details: { institution: "Sample College", degree: "BTech",
      specialization: "Mathematics and Computing", expectedGraduation: "2027", coursework: ["Algorithms", "Distributed systems"] } },
    { ...approved, kind: "Experience", details: { company: "Synthetic Labs", role: "Backend intern",
      technologies: ["Python", "Postgres", "Docker", "APIs"], responsibilities: ["Debugging backend services"] } },
    { ...approved, kind: "Projects", details: { name: "Street Atlas", technologies: ["C++", "GIS", "Mapping", "Python"] } },
    { ...approved, kind: "Projects", details: { name: "Lens Tracker", technologies: ["Computer vision", "OpenCV", "Machine learning", "PyTorch"] } },
    { ...approved, kind: "Skills", details: { programmingLanguages: ["C++","TS","JS","SQL"], coreCS: ["Programming", "Data structures"] } },
    { ...approved, kind: "Languages", details: { language: "English" } },
  ],
});
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openReadonlyDatabase("data/shortlist-discovery.db");
  try {
    const start = performance.now();
    const results = rank(synthetic, readJobs(db));
    console.log(results.length, (performance.now()-start).toFixed(1), "ms");
    for (const r of results.slice(0,10)) console.log(r.id,r.decision,r.score,r.company,r.title,r.countries,
      r.matches.map(m=>m.skill),r.missingRequired,r.questions);
  } finally { db.close(); }
}
