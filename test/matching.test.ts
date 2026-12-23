import { test } from "node:test";
import assert from "node:assert/strict";
import { extract, skills, type Posting } from "../src/matching/requirements.js";
import { rank, type Profile } from "../src/matching/rank.js";
import { synthetic } from "./synthetic-matching.js";
import { normalizePostingVersion } from "../src/discovery/normalization/normalize.js";

const job: Posting = { id: 1, company: "Example", title: "Engineering Intern", countries: ["IN"],
  location: "Bengaluru", mode: "onsite", type: "internship", stage: "student",
  description: "Requirements\nC++ and Python\nPreferred\nRust", metadata: {},
  departments: ["Engineering"], externalId: "101", requisition: null, url: null };
const evaluate = (changes: Partial<Posting> = {}, profile: Profile = synthetic) => rank(profile, [{ ...job, ...changes }])[0]!;

test("project and employment records resolve requirements with supporting excerpts", () => {
  const match = evaluate();
  assert.equal(match.decision, "RECOMMENDED");
  assert.deepEqual(match.missingPreferred, ["Rust"]);
  assert.ok(match.projects.includes("Street Atlas"));
  assert.ok(match.matches.find(m => m.skill === "Python")?.records.some(r => r.kind === "Employment"));
  assert.equal(match.matches.find(m => m.skill === "C++")?.requirement.excerpt, "C++ and Python");
});

test("bounded aliases preserve distinct languages", () => {
  assert.deepEqual(skills("JS TS Postgres"), ["JavaScript", "TypeScript", "PostgreSQL"]);
  assert.deepEqual(skills("C++ JavaScript C#"), ["C++","JavaScript","C#"]);
  assert.deepEqual(skills("reactive international PostgreSQLx database"), []);
  assert.deepEqual(evaluate({ description: "Required: Java and C" }).missingRequired, ["Java","C"]);
});

test("examples, responsibilities, company context and alternatives are not mandatory", () => {
  const result = evaluate({ description: "Requirements\nPython or Java\nExamples such as Scala\nResponsibilities\nBuild with Rust\nOur team uses JavaScript\nPreferred: Kotlin" });
  assert.deepEqual(result.missingRequired, []);
  assert.deepEqual(result.missingPreferred, ["Kotlin"]);
  assert.equal(result.signals.find(s => s.value === "Rust")?.strength, "descriptive");
  assert.equal(result.signals.find(s => s.value === "Java")?.strength, "ambiguous");
});

test("full-time hours and internship coexist with provider disagreement", () => {
  const result = evaluate({ type: "full_time", metadata: { employmentType: "FullTime" }, description: "Full-time internship for 12 weeks. Potential PPO." });
  assert.ok(result.intern && result.fullTime && result.providerConflict);
  assert.ok(result.signals.some(s => s.kind === "duration"));
  assert.ok(result.signals.some(s => s.kind === "return offer"));
  const normalized = normalizePostingVersion({ postingVersionId: 1, companyKey: "sample", displayName: "Sample",
    title: job.title, externalPostingId: "1", descriptionHtml: null, departments: [], offices: [],
    locationText: null, postingUrl: null, updatedAt: null, publishedAt: null, ashby: { employmentType: "FullTime" } });
  assert.equal(normalized.employment.employmentType, "internship");
  assert.ok(normalized.warnings.includes("internship_title_with_provider_full_time"));
});

test("graduation and work authorization contradictions differ from missing facts", () => {
  assert.ok(evaluate().questions.some(q => q.includes("Sponsorship")));
  assert.equal(evaluate({ description: "Must graduate in 2028 only" }).decision, "SKIP");
  assert.equal(evaluate({ description: "Must graduate in 2027 only" }).conflicts.length, 0);
  assert.equal(evaluate({ countries: ["JP"], description: "No visa sponsorship available" }).decision, "SKIP");
  assert.equal(evaluate({ countries: ["JP"] }).conflicts.length, 0);
});

test("Japanese internship and new graduate terms, language, interest and skills", () => {
  const match = evaluate({ title: "エンジニアインターンシップ", description: "■必須条件\nC++\n日本語能力試験 N2 必須\nゲーム制作への興味\n■歓迎条件\nJava\n４週間" });
  assert.ok(match.intern);
  assert.ok(match.questions.includes("Required language unconfirmed"));
  assert.deepEqual(match.missingPreferred, ["Java"]);
  assert.deepEqual(match.missingRequired, []);
  assert.ok(match.signals.some(s => s.kind === "duration"));
  assert.ok(evaluate({ title: "新卒 プログラマー", stage: "graduate", type: "unknown" }).grad);
});

test("unknown pay, targets, separate hard minimums and provider intervals", () => {
  const profile = structuredClone(synthetic);
  const low = { description: "Required: C++\nStipend INR 15000 monthly" };
  assert.equal(evaluate(low,profile).decision, "RECOMMENDED");
  profile.preferences.IN!.monthlyStipend!.hardMinimum = true;
  assert.equal(evaluate(low,profile).decision, "SKIP");
  assert.equal(evaluate({},profile).decision, "RECOMMENDED");
  assert.equal(evaluate({ description: "Stipend USD 500 monthly" },profile).conflicts.length, 0);
  const full = { title: "New Grad Engineer", stage: "graduate", type: "full_time", description: "Salary INR 800000 annually" };
  assert.equal(evaluate(full,profile).conflicts.length, 0);
  profile.preferences.IN!.annualSalary!.hardMinimum = true;
  assert.equal(evaluate(full,profile).decision, "SKIP");
  assert.equal(evaluate({ ...full, description: "", metadata: { compensation: { summaryComponents: [
    { compensationType: "Salary", interval: "1 YEAR", currencyCode: "INR", minValue: 400000, maxValue: 750000 },
  ] } } },profile).decision, "SKIP");
});

test("coursework alone is visible without clearing the skill gap", () => {
  const result = evaluate({ description: "Required: Distributed systems" });
  assert.equal(result.matches[0]?.records[0]?.kind, "Coursework");
  assert.deepEqual(result.missingRequired, ["Distributed systems"]);
  assert.equal(result.decision, "PREPARE_FOR");
});

test("unconfirmed repository signals and pending records cannot contribute", () => {
  const p = structuredClone(synthetic);
  if (!("entities" in p)) throw Error();
  const project = p.entities.find(e => e.kind === "Projects")!;
  project.evidence.push({ source: "github", reference: "https://github.com/sample/example",
    login: "sample", fork: false, archived: false, retrievedAt: "2026-12-21T00:00:00Z",
    signals: [{ technology: "Rust", file: "languages", type: "repository language" }],
    attribution: "unknown", commits: [], confirmedExperience: [] });
  const github = project.evidence.at(-1)!;
  if (github.source !== "github") throw Error();
  assert.deepEqual(evaluate({},p).missingPreferred, ["Rust"]);
  const unconfirmed=plan(p,[],[]);
  assert.ok(unconfirmed.repositorySignals.includes("Rust"));
  assert.ok(!unconfirmed.uncertain.some(s=>s.skill==="Rust"));
  assert.equal(unconfirmed.frequency.length,0);
  github.confirmedExperience.push("Rust");
  assert.equal(plan(p,[],[]).strengths.find(s=>s.skill==="Rust")?.context,"User-confirmed");
  assert.equal(evaluate({},p).matches.find(m => m.skill === "Rust")?.records[0]?.kind, "Confirmed GitHub");
  project.review = "unreviewed";
  assert.deepEqual(evaluate({},p).missingPreferred, ["Rust"]);
});

test("suppression precedence and deterministic posting id tie breaking", () => {
  assert.equal(evaluate({ blocked: true, applied: true }).decision, "BLOCK");
  assert.equal(evaluate({ applied: true }).decision, "ALREADY_APPLIED");
  assert.equal(evaluate({ closed: true }).decision, "SKIP");
  assert.equal(evaluate({ description: "Applicants must pay an application fee" }).decision, "BLOCK");
  assert.deepEqual(rank(synthetic,[{ ...job, id: 3 },job]).map(m => m.id), [1,3]);
  assert.ok(extract({ ...job, departments: ["Backend"] }).signals.some(s => s.source === "department"));
});

test("profile edits immediately change market and skill results", () => {
  const p = structuredClone(synthetic);
  p.preferences.IN!.interested = false;
  assert.equal(evaluate({}, p).decision, "SKIP");
  assert.equal(evaluate().decision, "RECOMMENDED");
});

import { openDatabase, runMigrations } from "../src/db/client.js";
import { readJobs } from "../src/matching/storage.js";

test("history suppression joins normalized identities or exact URLs without fuzzy title joins", () => {
  const history = openDatabase(":memory:");
  const discovery = openDatabase(":memory:");
  try {
    runMigrations(history.db);
    runMigrations(discovery.db);
    history.sqlite.exec(`
      INSERT INTO companies(id, display_name, normalized_name, created_at, updated_at)
        VALUES(1,'Example','example','now','now');
      INSERT INTO opportunities(id, company_id,requisition,normalized_requisition,source_url,first_seen_at,last_seen_at,lifecycle_status)
        VALUES(1,1,'Req-1','req-1',NULL,'now','now','active'),
              (2,1,'Req-2','req-2','https://example.test/jobs/2','now','now','closed');
      INSERT INTO applications(opportunity_id,status,submitted_at,created_at,updated_at)
        VALUES(1,'submitted','now','now','now');
    `);
    discovery.sqlite.exec(`
      INSERT INTO discovery_sources(id,company_key,display_name,provider,board_token,official_domain,careers_url,
        mapping_provenance,mapping_reviewed_at,created_at,updated_at)
        VALUES(1,'example','Example','greenhouse','example','example.test','https://example.test','synthetic','2026-12-21','now','now');
      INSERT INTO source_postings(id,source_id,external_posting_id,requisition_id,first_seen_at,last_seen_at,last_content_changed_at)
        VALUES(1,1,'a','REQ-1','now','now','now'),(2,1,'b',NULL,'now','now','now'),(3,1,'c',NULL,'now','now','now');
      INSERT INTO posting_versions(source_posting_id,version,external_posting_id,title,posting_url,departments_json,offices_json,metadata_json,raw_payload_json,content_hash,captured_at)
        SELECT id,1,external_posting_id,'Identical title','https://example.test/jobs/' || id,'[]','[]','{}','{}',hex(zeroblob(32)),'now' FROM source_postings;
    `);
    const jobs = readJobs(discovery,history);
    assert.ok(jobs.find(j => j.id === 1)?.applied);
    assert.ok(jobs.find(j => j.id === 2)?.closed);
    assert.equal(jobs.find(j => j.id === 3)?.applied,false);
  } finally { history.close(); discovery.close(); }
});

import { deterministic } from "../src/profile/structured.js";
import { profileSchema } from "../src/profile/model.js";
import { countryCodes } from "../src/profile/countries.js";

test("ISO preferences preserve legacy choices, remote requires review and currencies stay isolated", () => {
  assert.equal(countryCodes.size,249);
  const JP = {authorization:"authorized",monthlyStipend:{amount:50000,currency:"INR",hardMinimum:true}};
  const p = profileSchema.parse({...synthetic,preferences:{JP,CA:{priority:1,interested:true,cities:["Toronto"]}}, worldwideRemote:true});
  assert.deepEqual(p.preferences.JP,JP);
  assert.ok(!profileSchema.safeParse({...p,preferences:{ZZ:{}}}).success);
  assert.equal(evaluate({mode:"remote",countries:["BR"]},p).decision,"NEEDS_REVIEW");
  const japan = evaluate({countries:["JP"],description:"Required: Python\nMonthly stipend JPY 1000"},p);
  assert.equal(japan.conflicts.length,0);
  assert.ok(japan.questions.some(q => q.includes("currencies")));
  assert.ok(evaluate({countries:["CA"],location:"Toronto"},p).explanations.some(e=>e.includes("Preferred city")));
});

test("project evidence supports programming, backend and 3D reconstruction without coursework", () => {
  assert.ok('entities' in synthetic);
  const p = profileSchema.parse({...synthetic,entities:[{...synthetic.entities[2],details:{
    name:"3D Gaussian Splatting",technologies:["Django","PostgreSQL","Python"]}}]});
  const m = evaluate({description:"Required: programming, backend, 3D reconstruction, 3DGS"},p);
  assert.deepEqual(m.missingRequired,[]);
  assert.equal(m.matches.length,4);
  assert.ok(m.matches.some(s => s.records.some(r => r.inference)));
});

test("year and postgraduate gates respect strength and priority", () => {
  for (const text of ["4+ years of experience","5 years of experience","4+ years in software development","Master's degree","M.Tech"]) {
    const advanced = evaluate({description:"Required: Python\nMandatory: "+text});
    const preferred = evaluate({description:"Required: Python\nPreferred: "+text});
    assert.equal(advanced.decision,"WATCHLIST");
    assert.equal(preferred.decision,"RECOMMENDED");
    assert.ok(preferred.score > advanced.score);
  }
  assert.ok(evaluate({description:"5+ years of experience"}).signals.some(s => s.strength==="inferred"));
  assert.equal(evaluate({countries:[]}).decision,"NEEDS_REVIEW");
});

test("inferred graduation remains unreviewed", () => {
  const e = deterministic.extract("Education\nSample University | 2023 - 2027\nB.Tech in Computing").entities[0];
  assert.ok(e?.kind === "Education");
  assert.equal(e.details.expectedGraduation,"2027");
  assert.equal(e.method,"inferred");
  assert.equal(e.review,"unreviewed");
});

import {student} from "./pack-samples.js";
import {generate} from "../src/preparation/generate.js";
import {same} from "../src/preparation/routes.js";
function projectOnly(text:string){
  if(!("entities" in student))throw Error();
  const project=student.entities.find(e=>e.kind==="Projects")!;
  return {...student,entities:[{...project,details:{name:"Sample",description:[text]}}]};
}
const java={kind:"job",identity:"job-1",company:"Lab",role:"Developer",location:"India",countries:["IN"],requisition:"",listing:"https://example.org/careers",source:"test",focus:"",topics:["Java"],requirements:["Required: Java"],questions:[],blocked:false} as const;
test("negated Java is neither a match nor a letter claim",()=>{
  const p=projectOnly("Used Python, no Java experience");
  assert.doesNotMatch(generate(p,{...java,questions:[],countries:["IN"],topics:["Java"],requirements:["Required: Java"]}).documents.letter,/includes Java/);
  assert.equal(evaluate({description:"Required: Java"},p).matches.length,0);
});
test("fixed Chennai rejects onsite Bengaluru",()=>assert.equal(evaluate({}, {...student,preferences:{IN:{cities:["Chennai"],relocation:false}}}).decision,"SKIP"));
test("weekends cannot satisfy mandatory full-time",()=>assert.equal(evaluate({description:"Required: Python\nMust be available full-time"}, {...student,claims:student.claims.map(c=>c.field==="Availability"?{...c,value:"Weekends only"}:c)}).decision,"SKIP"));
test("prior internship is a gate",()=>assert.equal(evaluate({description:"Requirements\nPython\nAt least one prior internship in a relevant engineering role."},projectOnly("Used Python")).decision,"PREPARE_FOR"));
test("unrelated GIS work is not programming preparation",()=>assert.equal(evaluate({},projectOnly("Mapped transit with GIS")).decision,"WATCHLIST"));
test("debugging inflection",()=>assert.ok(evaluate({description:"Required: Debugging"},student).matches.length));
test("empty markets allow exploration",()=>assert.equal(evaluate({}, {...student,preferences:{}}).decision,"NEEDS_REVIEW"));
test("generic careers URLs cannot merge roles",()=>assert.ok(!same({...java,kind:"manual"},{...java,kind:"manual",identity:"2",role:"Designer"})));

import {defaults,plan} from "../src/matching/plan.js";
import {cases} from "./college.js";
test("mandatory internship accepts alternative fields, not alternative evidence",()=>{
  const p=cases.NoExperience;
  assert.equal(evaluate({description:"At least one prior internship in engineering or analytics."},p).decision,"SKIP");
  assert.equal(evaluate({description:"Required: coursework, research or prior internships."},p).conflicts.length,0);
});
test("date, career type, location and evidence affect eligibility separately",()=>{
  const p={...student,career:{...defaults,start:"2027-07",goal:"Internship" as const}};
  assert.equal(evaluate({description:"Python required. Must start June 2027."},p).decision,"SKIP");
  assert.notEqual(evaluate({},p).decision,evaluate({},{...p,career:{...p.career,goal:"Full-time"}}).decision);
  assert.equal(evaluate({},cases.Chennai).decision,"SKIP");
  assert.equal(evaluate({},cases.Geography).decision,"WATCHLIST");
  assert.equal(evaluate({},student).decision,"RECOMMENDED");
});
test("unknown, learning, third-party use and course mentions never support positive application statements",()=>{
  for(const text of ["Learning Java","Unsure about Java","My teammate used Java","Coursework in Java","Never used Java"]){
    const p=projectOnly(text);
    assert.equal(evaluate({description:"Java required"},p).matches.length,0);
    assert.doesNotMatch(generate(p,{...java,topics:["Java"],questions:[],countries:["IN"],requirements:[]}).documents.letter,/Java/);
  }
});
test("scoped job identity wins over a shared requisition and URL",()=>{
  const a={...java,requisition:"123",identity:JSON.stringify(["job","greenhouse","a","123"])};
  assert.ok(!same(a,{...a,identity:JSON.stringify(["job","ashby","a","123"])}));
});
test("plan handles empty coverage, counts postings once, and prioritizes immediate work",()=>{
  const empty=plan(cases.NoExperience,[],[]);
  assert.equal(empty.days.length,7);
  assert.match(empty.coverage,/coverage gap/);
  assert.equal(empty.frequency.length,0);
  const b=plan(cases.Beginner,[{...job,description:"Required: Python\nPython required"}],[]);
  assert.equal(b.frequency[0]?.sources.length,1);
  assert.match(b.days[1]!.action,/Python/);
  assert.match(plan(cases.Immediate,[],[]).days[0]!.action,/deadline/);
});
test("spaced resume headings preserve structured skills",()=>{
  const parsed=deterministic.extract("Avery Example\nT E C H N I C A L   S K I L L S\nPython, SQL");
  assert.ok(parsed.entities.some(e=>e.kind==="Skills"));
});

import {profiles} from "./progression.js";
test("seven-day progression varies with relevant evidence even without a job sample",()=>{
  const plans=Object.entries(profiles).map(([label,p])=>{
    const result=plan(p,[],[]);
    assert.equal(result.days.length,7);
    assert.ok(result.paths.length>=2,label);
    assert.equal(result.frequency.length,0);
    return result.days[1]!.action;
  });
  assert.ok(new Set(plans).size>=7);
  assert.match(plans[1]!,/Transit atlas.*spatial index/);
  assert.match(plans[2]!,/query plans/);
  assert.match(plans[3]!,/Scene lab.*reprojection/);
  assert.match(plans[4]!,/baseline.*classifier/);
  assert.match(plans[5]!,/spreadsheet/);
  assert.match(plans[6]!,/available hours/);
  const mixed=plan(profiles.Engineering,[],[]);
  assert.match(mixed.paths[0]!,/Backend/);
  assert.match(mixed.today!.action,/spatial API.*Transit atlas/);
  assert.match(mixed.paths.join(" "),/Graphics/);
  assert.doesNotMatch(mixed.days[1]!.action,/three public stops|duplicate IDs/);
  assert.equal(mixed.strengths.find(s=>s.skill==="Django")?.context,"Internship");
  assert.equal(mixed.strengths.find(s=>s.skill==="GIS")?.context,"Project");
  const actual=plan(profiles.Internship,[{...job,description:"Django required"}],[]);
  assert.match(actual.paths[0]!,/Django required by Example/);
});
test("inferred graduation is withheld independently of approved school facts",()=>{
  const p=structuredClone(synthetic);
  if(!("entities" in p))throw Error();
  const school=p.entities.find(e=>e.kind==="Education")!;
  school.method="inferred";
  const resume=()=>generate(p,{...java,kind:"base",topics:[],questions:[],countries:[],requirements:[]}).documents.resume;
  assert.match(resume(),/Sample College/);
  assert.doesNotMatch(resume(),/Expected graduation 2027/);
  school.method="corrected";
  assert.match(resume(),/Expected graduation 2027/);
});
test("internship shared year and continuation survive extraction",()=>{
  const result=deterministic.extract("INTERNSHIPS\nBackend Intern | Sample Labs | May – August 2026\n• Implemented Django services\n\nwith PostgreSQL validation\n• Tested API responses");
  const role=result.entities.find(e=>e.kind==="Experience")!;
  assert.equal(role.details.startDate,"May 2026");
  assert.equal(role.details.endDate,"August 2026");
  assert.deepEqual(role.details.responsibilities,["Implemented Django services with PostgreSQL validation","Tested API responses"]);
});

test("today follows actionable deadlines, completed work and stable scoped identities",()=>{
  const now=new Date("2027-03-01T12:00:00Z");
  const dated=(id:number,date:string)=>({...job,id,externalId:String(id),company:"Company "+id,description:"C++ required. Apply by "+date});
  const jobs=[dated(1,"2027-02-27"),dated(2,"2027-03-19"),dated(3,"2027-03-04")];
  const p=structuredClone(profiles.Engineering);
  const result=plan(p,jobs,[],now);
  assert.match(result.today!.action,/Company 3/);
  assert.match(result.today!.reason,/2027-03-04/);
  p.career!.progress[result.today!.id]="Done";
  assert.match(plan(p,jobs,[],now).today!.action,/Company 2/);
  const noJobs=plan(p,[],[],now);
  assert.doesNotMatch(noJobs.today!.action,/listing|local GIS|three public stops/);
  p.career!.progress[noJobs.today!.id]="Done";
  p.career!.minutes=5;
  const next=plan(p,[],[],now);
  assert.equal(next.today!.id,noJobs.days[1]!.id);
  assert.equal(next.today!.minutes,5);
  p.career!.interests="Graphics";
  assert.match(plan(p,[],[],now).today!.action,/Scene lab/);
  if(!("entities" in p))throw Error();
  const scene=p.entities.find(e=>e.kind==="Projects"&&e.details.name==="Scene lab");
  if(scene?.kind!=="Projects")throw Error();
  scene.details.description=["Measured reprojection error on two cameras."];
  assert.match(plan(p,[],[],now).paths[0]!,/peak memory/);
});
