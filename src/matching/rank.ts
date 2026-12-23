import type { z } from "zod";
import type { profileSchema } from "../profile/model.js";
import { extract, skills, type Posting, type Signal } from "./requirements.js";

import {normalizeLocation} from "../discovery/normalization/location.js";
import {positive, statements,stance,approvedStack} from "./evidence.js";
export type Profile = z.infer<typeof profileSchema>;
type Proof = { kind: "Employment" | "Project" | "Confirmed GitHub" | "Declared" | "Coursework"; record: string; internship?:boolean; inference?: string };
export function candidate(profile: Profile) {
  const evidence = new Map<string, Proof[]>();
  const measurements=new Set<string>();
  const repositorySignals=new Set<string>();
  const uncertain = new Map<string,string>();
  const years = new Set<string>();
  const languages: string[] = [];
  let postgraduate = false, doctorate = false;
  const workYears = new Set<number>();
  let priorInternship = false;
  const graduate = (s: string) => { for (const year of s.match(/20\d{2}/g) ?? []) years.add(year); };
  function add(text: string, kind: Proof["kind"], record: string, related: string[] = [], internship=false) {
    for(const s of statements(text)) if(s.status!=="affirmative") for(const term of s.terms) uncertain.set(term,s.status);
    text=positive(text);
    if((kind==="Project"||kind==="Employment")&&/\b(?:benchmarked|profiled|measured (?:latency|memory|throughput)|reprojection error)\b/i.test(text))measurements.add(record);
    const direct = skills(text);
    const inferred = new Map<string,string>();
    if (kind !== "Coursework") {
      const language = direct.find(t => ["C","C++","C#","Python","JavaScript","TypeScript","Java","Go","Rust","Ruby","PHP","Swift","Kotlin","Scala"].includes(t));
      if (language) inferred.set("Programming", language + " evidence");
      const projectSkills = [...direct, ...related];
      if (kind !== "Declared" && ((projectSkills.some(t => ["Django","FastAPI","Express","Flask","Spring Boot"].includes(t))
        && projectSkills.some(t => ["SQL","PostgreSQL","MySQL","MongoDB","SQLite","API"].includes(t))) ||
        /(?:built|developed|implemented|designed) .{0,45}(?:REST|server|backend) APIs?/i.test(text))) {
        inferred.set("Backend", "Server framework with persistence or API implementation");
      }
      if (direct.includes("3D Gaussian Splatting")) {
        inferred.set("3D reconstruction", "3D Gaussian Splatting");
        inferred.set("Computer graphics", "3D Gaussian Splatting");
      }
    }
    for (const skill of new Set([...direct,...inferred.keys()])) {
      const list = evidence.get(skill) ?? [];
      if (!list.some(p => p.kind === kind && p.record === record)) list.push({ kind, record, internship, ...(!direct.includes(skill) ? { inference: inferred.get(skill)! } : {}) });
      evidence.set(skill, list);
    }
  }
  for (const claim of profile.claims) {
    if (claim.review !== "approved" || claim.method==="inferred") continue;
    if (["Employment","Internships","Contributions","Projects"].includes(claim.field)) {
      add(claim.value,["Employment","Internships"].includes(claim.field)?"Employment":"Project",claim.reference,[],claim.field==="Internships");
      if(claim.field==="Internships"&&stance(claim.value)==="affirmative"&&/\bintern(ship)?\b/i.test(claim.value))priorInternship=true;
    }
    if (claim.field === "Technical skills") add(claim.value, "Declared", positive(claim.value));
    if (claim.field === "Expected graduation") graduate(claim.value);
    if (claim.field === "Languages") languages.push(claim.value);
  }
  if ("entities" in profile) for (const [i, e] of profile.entities.entries()) {
    if (e.review !== "approved" || e.method==="inferred"&&e.kind!=="Education") continue;
    const fallback = e.kind + " #" + (i + 1);
    switch (e.kind) {
      case "Education":
        doctorate ||= /ph\.?d|doctorate|博士/i.test(e.details.degree ?? "");
        postgraduate ||= doctorate || /master|m\.?tech|m\.?sc|^m\.?s\.?$|修士/i.test(e.details.degree ?? "");
        if(e.method!=="inferred")graduate(e.details.expectedGraduation ?? "");
        add(e.details.coursework?.join(", ") ?? "", "Coursework", e.details.institution ?? fallback);
        break;
      case "Languages": languages.push(e.details.language ?? ""); break;
      case "Experience":
        const start = Number(e.details.startDate?.match(/(?:19|20)\d{2}/)?.[0]);
        const end = Number(e.details.endDate?.match(/(?:19|20)\d{2}/)?.[0]);
        for (let y = start; y < end; y++) workYears.add(y);
        priorInternship ||= stance(e.details.role??"")==="affirmative" && /\bintern(?:ship)?\b|インターン/i.test([e.details.role, e.details.employmentType].join(" "));
        add([e.details.role, ...approvedStack(e.details.technologies,e.details.responsibilities), ...e.details.responsibilities ?? []].join("\n"),
          "Employment", [e.details.company, e.details.role].filter(Boolean).join(" · ") || fallback,[],/intern|インターン/i.test([e.details.role,e.details.employmentType].join(" ")));
        break;
      case "Projects": {
        const name = e.details.name ?? fallback;
        const confirmed = approvedStack(e.evidence.flatMap(p => p.source === "github" ? p.confirmedExperience : []),e.details.description);
        const confirmedSkills = skills(confirmed.join("\n"));
        add(confirmed.join("\n"), "Confirmed GitHub", name);
        for(const g of e.evidence)if(g.source==="github")for(const signal of g.signals){
          if(!g.confirmedExperience.includes(signal.technology))repositorySignals.add(signal.technology);
        }
        const other = approvedStack(e.details.technologies,e.details.description).filter(t => !skills(t).some(s => confirmedSkills.includes(s)));
        add([e.details.name?.match(/3D Gaussian Splatting|3DGS|3D reconstruction/i)?.[0], ...other, ...e.details.description ?? [], e.details.subtitle].join("\n"), "Project", name, confirmedSkills);
        break;
      }
      case "Skills":
        for (const [category, list] of Object.entries(e.details)) add(list?.join("\n") ?? "", "Declared", category);
    }
  }
  const availability=profile.claims.filter(c=>c.review==="approved"&&c.field==="Availability").map(c=>c.value).join(" ");
  return { evidence, measurements, repositorySignals, uncertain, career:profile.career, availability, years, languages, priorInternship, postgraduate, doctorate, workYears: workYears.size, remote: profile.worldwideRemote, preferences: profile.preferences };
}

const order = ["RECOMMENDED", "NEEDS_REVIEW", "PREPARE_FOR", "WATCHLIST", "SKIP", "ALREADY_APPLIED", "BLOCK"] as const;
type Decision = typeof order[number];

const currencies = new Set(Intl.supportedValuesOf("currency"));
function amount(signal: Signal, intern: boolean) {
  const text = signal.value.normalize("NFKC");
  if (signal.source === "posting") return;
  if (!(intern ? /monthly|per month|\/mo|月給|月額/i : /annual|per year|\/yr|yearly|年収|per annum/i).test(text)) return;
  if (/per hour|hourly|時給|per day|daily/i.test(text)) return;
  if (/[¥$€£]/.test(text)) return;
  const codes = text.toUpperCase().match(/\b[A-Z]{3}(?![A-Z])|₹/g) ?? [];
  if (new Set(codes.filter(c => c === "₹" || currencies.has(c))).size > 1) return;
  const m = text.toUpperCase().match(/(\b[A-Z]{3}|₹|¥)\s*([\d,]+)(?:\s*(?:-|–|to)\s*(?:[A-Z]{3}|₹|¥)?\s*([\d,]+))?/i);
  if (!m || /[\d,.]\s*(?:k\b|lakh|million|万)|\d\.\d|at least|starting (?:at|from)/i.test(text)) return;
  if (/\d+\s*(?:-|–|to)\s*\D*\d+/i.test(text) && !m[3]) return;
  const currency = m[1] === "₹" ? "INR" : m[1]!.toUpperCase();
  if (!currencies.has(currency)) return;
  return { currency, max: Number((m[3] ?? m[2])!.replaceAll(",", "")), min: Number(m[2]!.replaceAll(",", "")) };
}

function assess(job: Posting, person: ReturnType<typeof candidate>) {
  const { signals, intern, grad, fullTime, providerConflict } = extract(job);
  const questions: string[] = [], conflicts: string[] = [], explanations: string[] = [];
  let score = 0;
  function points(n: number, reason: string) { score += n; explanations.push((n > 0 ? "+" : "") + n + " " + reason); }
  const targets = Object.entries(person.preferences).filter(([,p]) => p.interested !== false)
    .sort(([,a],[,b]) => (a.priority ?? 250) - (b.priority ?? 250));
  const index = targets.findIndex(([code]) => job.countries.includes(code));
  const market = targets[index]?.[0];
  const pref = targets[index]?.[1];
  const remote = job.mode === "remote" && person.remote === true;
  const open=!Object.keys(person.preferences).length&&!person.remote;
  const inMarket = !!market || remote || open;
  if(open) questions.push("Choose a country and check local eligibility");
  const goal=person.career;
  const hours=goal?.schedule && goal.schedule!=="Unknown"?goal.schedule:person.availability;
  const restricted=/weekends|part[- ]time only/i.test(hours);
  const needsFullTime=job.type==="full_time"||/full[- ]time/i.test(job.title)||job.description.split(/[.\n]/).some(line=>
    /full[- ]time/i.test(line)&&!/part[- ]time or full|full[- ]time or part|no full.time|not required|return offer|potential conversion|possibility of conversion/i.test(line)
    &&(!intern||/available|must|hours|full.time (?:intern|onsite)|required/i.test(line)));
  if(restricted && needsFullTime) conflicts.push("Full-time schedule conflicts with availability");
  else if(restricted) questions.push("Confirm part-time days and hours");
  const start=goal?.start||person.availability.match(/20\d\d/)?.[0];
  const date=job.description.match(/(?:must start|start date|starting in|starts? in)\s*:?\s*(?:([a-z]+) )?(20\d\d)(?:-(\d\d))?/i);
  const month=date?.[3]??String(["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(date?.[1]?.slice(0,3).toLowerCase()??"")+1).padStart(2,"0");
  const requiredYear=date?.[2];
  if(start&&requiredYear&&start>requiredYear+"-"+(month==="00"?"12":month)) conflicts.push("Start date precedes availability");
  if(start&&requiredYear&&start.slice(0,4)===requiredYear)points(4,"Start year overlaps");
  if(start&&!requiredYear) questions.push("Check start date against availability");
  const interest=goal?.interests.toLowerCase().split(/[,;]+/).map(s=>s.trim()).filter(Boolean)??[];
  if(interest.some(s=>job.title.toLowerCase().includes(s))) points(24,"Requested role");
  const unknownContract=goal?.goal==="Full-time"&&!intern&&!fullTime&&job.type==="unknown";
  if(unknownContract)questions.push("Verify whether this opening is full-time");
  const offGoal=goal && goal.goal!=="Explore" && !(goal.goal==="Internship"?intern:goal.goal==="Graduate"?grad:(fullTime||unknownContract)&&!intern);
  if(goal?.immediate && /immediate start|immediate joining/i.test(job.description)) points(10,"Immediate start mentioned");
  if (market) points((pref?.interested === true ? 40 : 28) - Math.min(15,index * 3), "Target market " + market);
  if (remote) {
    if (!market) points(24, "Worldwide remote preference");
    questions.push("Confirm permitted remote countries and work rights");
  }
  if (pref?.cities?.some(city => job.location.split(/[,;|]/).some(part => part.trim().toLowerCase() === city.toLowerCase())))
    points(5,"Preferred city");
  if (!job.countries.length) questions.push("Confirm work country");
  if (job.countries.length && job.countries.every(c => person.preferences[c]?.interested === false))
    conflicts.push("Market excluded in preferences");
  if(pref?.relocation===false && pref.cities?.length && job.mode!=="remote"&&!pref.cities.some(c=>job.location.toLowerCase().split(/[,;|/]/).some(v=>v.trim().replace("bangalore","bengaluru")===c.toLowerCase().replace("bangalore","bengaluru")))){
    if(normalizeLocation(job.location,[]).cities.length && (["onsite","hybrid"].includes(job.mode)||/on[- ]?site|in.office/i.test(job.title+" "+job.description))) conflicts.push("Outside fixed commute area");
    else questions.push("Verify worksite before proceeding");
  }
  if (pref?.relocation === false && job.mode !== "remote") questions.push("Can you attend without relocating?");
  if(offGoal)points(-100,"Different contract goal");
  if (intern&&!offGoal) points(35, "Internship");
  else if (grad) points(24, "Graduate opening");
  if (providerConflict) questions.push("Internship title and provider type differ. Confirm contract and working hours.");
  if (intern && signals.some(s => s.kind === "return offer" && !/\bno\b|not available|なし/i.test(s.value))) points(9, "Return offer mentioned, not guaranteed");

  const weights = { required: 6, preferred: 4, inferred: 2, descriptive: 1, ambiguous: 2 };
  const strongest = new Map<string, Signal>();
  for (const s of signals.filter(s => s.kind === "skill")) {
    const prior = strongest.get(s.value);
    if (!prior || weights[s.strength] > weights[prior.strength]) strongest.set(s.value, s);
  }
  const matches: { skill: string; requirement: Signal; records: Proof[] }[] = [];
  const missingRequired: string[] = [], missingPreferred: string[] = [];
  let evidencePoints = 0, practical = 0;
  for (const [skill, requirement] of strongest) {
    const records = person.evidence.get(skill) ?? [];
    if (records.length) matches.push({ skill, requirement, records });
    if (records.some(p => p.kind !== "Coursework")) {
      const handsOn = records.some(p => p.kind !== "Declared" && p.kind !== "Coursework");
      evidencePoints += weights[requirement.strength] + (handsOn ? 2 : 0);
      if (requirement.strength !== "descriptive" || requirement.source === "title") practical++;
    } else if (requirement.strength === "required") missingRequired.push(skill);
    else if (requirement.strength === "preferred") missingPreferred.push(skill);
  }
  if (evidencePoints) points(Math.min(30, evidencePoints), "Skill evidence (coursework alone earns no credit)");
  if (missingRequired.length) points(-Math.min(20, missingRequired.length * 5), "Required skill gaps");
  const filter = (kind: string) => signals.filter(s => s.kind === kind);
  const years = filter("graduation").filter(s => s.strength === "required" || s.source === "title");
  if (years.length && person.years.size === 1) {
    if (years.some(s => person.years.has(s.value))) points(8, "Graduation year aligned");
    else if (years.every(s => /only|must|限定|必須|class of|batch of|年卒/i.test(s.value + " " + s.excerpt))
      && !years.some(s => /before|after|between|earlier|later|以降|以前/i.test(s.excerpt))) conflicts.push("Graduation year outside specified cohort");
    else questions.push("Check graduation window");
  } else if (intern || grad) questions.push("Confirm student status and eligible graduation window");
  const auth = filter("authorization");
  if (!auth.length) questions.push("Sponsorship and work authorization unspecified");
  else if ((pref?.sponsorship === true || pref?.authorization === "sponsorship") && auth.some(s =>
    /no (?:visa )?sponsorship|(?:cannot|unable to|do not|will not) (?:provide |offer )?(?:visa )?sponsor|without (?:visa )?sponsorship|ビザサポートなし/i.test(s.value))) conflicts.push("Sponsorship needed but excluded");
  else if (pref?.authorization === "unauthorized" && auth.some(s => /must (?:already )?be (?:legally )?authorized|就労資格必須/i.test(s.value))) conflicts.push("Required work authorization unavailable");
  else if (pref?.authorization !== "authorized") questions.push("Verify authorization terms");
  const salary = intern ? pref?.monthlyStipend : (fullTime || grad) ? pref?.annualSalary : undefined;
  const amounts = filter("compensation").map(s => amount(s, intern));
  if (salary && amounts.some(v => v && salary.currency !== v.currency)) questions.push("Different currencies. Verify pay without automatic conversion.");
  const pay = amounts.filter(v => v && (!salary || salary.currency === v.currency));
  if (!pay.length) questions.push(intern ? "Confirm monthly stipend" : fullTime || grad ? "Confirm annual compensation" : "Confirm compensation and pay period");
  else if (salary && pay.every(v => v!.max < salary.amount)) {
    if (salary.hardMinimum) conflicts.push("Published pay below hard minimum");
    else points(-4, "Below compensation target");
  } else if (salary && pay.every(v => v!.min >= salary.amount)) points(4, "Meets compensation preference");
  else if (salary) questions.push("Confirm compensation within range");
  const priorRequired=signals.some(s=>s.kind==="experience"&&/(?:prior|previous) internship/i.test(s.value)&&s.strength==="required"&&!/\bor (?:a )?(?:prior|previous) internship|internships? or |not required/i.test(s.value));
  if(priorRequired&&!person.priorInternship){
    if(goal?.level==="No experience") conflicts.push("Prior internship mandatory");
    else missingRequired.push("Prior internship (unconfirmed)");
    questions.push("Can you document a relevant prior internship?");
  }
  let review = open || restricted || priorRequired || remote || (pref?.relocation === false && job.mode !== "remote") || pref?.authorization === "unauthorized" || providerConflict || questions.includes("Check graduation window") ||
    (years.length > 0 && person.years.size !== 1);
  if (!job.location || job.mode === "unknown") questions.push("Verify work location and arrangement");
  for (const s of signals.filter(s => s.strength === "required")) {
    if (s.kind === "interest") { questions.push("Verify stated interest criteria"); review = true; }
    if (s.kind === "language") {
      const language = /JLPT|Japanese|日本語|N[1-5]/i.test(s.value) ? /Japanese|日本語/i : /English|英語/i.test(s.value) ? /English|英語/i : /Hindi/i;
      questions.push(person.languages.some(l => language.test(l)) ? "Verify language level" : "Required language unconfirmed");
      review = true;
    }
    if (s.kind === "experience" && !(/prior internship/i.test(s.value) && person.priorInternship && !/\d+/.test(s.value))) {
      questions.push("Verify required experience"); review = true;
    }
    if (s.kind === "education") { questions.push("Verify degree, subject and enrollment criteria"); review = true; }
  }
  if (intern && signals.some(s => s.kind === "arrangement" && /onsite|on-site|来社|出社/i.test(s.value))) {
    questions.push("Confirm onsite availability and dates");
  }
  let advanced = false;
  for (const signal of signals) {
    if (signal.strength === "preferred" || signal.strength === "descriptive") continue;
    const text = signal.value;
    if (signal.kind === "experience") {
      const minimum = Number(text.match(/(\d+)(?:\+|[-–]\d+)?\s*(?:years?|yrs?|年)/i)?.[1]);
      if(minimum>0 && signal.strength==="required" && goal?.level==="No experience" && !/up to|less than|or equivalent/i.test(text)) conflicts.push("Mandatory professional experience");
      if (minimum >= 4 && person.workYears < minimum && !/up to|less than/i.test(text)) {
        advanced = true;
        questions.push("No documented " + minimum + " years of relevant experience");
      }
    }
    const masters = /master|m\.?tech|m\.?sc|postgraduate|修士/i.test(text);
    const doctoral = /ph\.?d|doctorate|博士/i.test(text);
    if (signal.kind === "education" && (masters ? !person.postgraduate : doctoral && !person.doctorate)
        && !/bachelor|equivalent|学士/i.test(text)) {
      advanced = true;
      questions.push("Postgraduate qualification unconfirmed");
    }
  }
  if(signals.some(s=>s.kind==="experience"&&s.strength==="required"&&/\b[1-9]\d*\+? (?:years?|yrs?)/i.test(s.value))&&!person.workYears){
    if(!missingRequired.includes("Professional experience (unconfirmed)")) missingRequired.push("Professional experience (unconfirmed)");
  }
  if (advanced) points(-50, "Advanced experience or degree not evidenced");
  const senior = /\b(?:senior|staff|lead|principal|manager|director|sr\.?)\b/i.test(job.title)||/マネージャー|シニア|リーダー/.test(job.title);
  if (senior) points(-25, "Senior role");
  const closed = job.closed || job.metadata.closed === true || job.metadata.status === "closed" || /\[(?:closed|募集終了)\]/i.test(job.title) || job.metadata.isListed === false || /applications (?:are |have )?(?:now )?closed|no longer accepting applications|募集終了|受付終了/i.test(job.description);
  const blocked = job.blocked || job.metadata.blocked === true || job.metadata.fee === true || job.metadata.sensitive_request === true ||
    /(?:must pay|pay a|requires? an?) (?:an? )?(?:application|registration|interview) fee|応募料必須/i.test(job.description);
  const declaredOnly=matches.every(m=>m.records.every(r=>["Declared","Coursework"].includes(r.kind)));
  if(declaredOnly&&matches.length)questions.push("Which example demonstrates this skill in practice?");
  const indirectOnly=matches.length>0&&matches.every(m=>m.records.every(r=>r.inference||r.kind==="Coursework"));
  if(indirectOnly)questions.push("Show direct work before relying on inferred skills");
  if((goal?.level==="No experience"||goal?.level==="Beginner")&&job.stage==="experienced")points(-35,"Experienced opening");
  const decision: Decision = blocked ? "BLOCK" : job.applied ? "ALREADY_APPLIED" : closed || conflicts.length ? "SKIP"
    : senior || advanced || offGoal || questions.includes("Verify worksite before proceeding") || !matches.length ? "WATCHLIST"
    : !inMarket ? (!job.countries.length && practical && (intern || grad) ? "NEEDS_REVIEW" : "WATCHLIST")
    : declaredOnly&&!intern&&!grad&&!missingRequired.length ? "WATCHLIST"
    : indirectOnly&&!missingRequired.length ? "WATCHLIST"
    : missingRequired.length ? "PREPARE_FOR"
    : !practical ? (evidencePoints && (intern || grad) ? "NEEDS_REVIEW" : "WATCHLIST") : review || declaredOnly || (!intern && !grad) ? "NEEDS_REVIEW" : "RECOMMENDED";
  if (!practical) explanations.push("No direct skill evidence beyond context or coursework");
  if (!inMarket) explanations.push("Outside selected markets or location unresolved");
  if (blocked) explanations.push("Safety block");
  if (job.applied) explanations.push("Application recorded");
  if (closed) explanations.push("Closed or unlisted");
  if(offGoal) explanations.push("Outside selected career goal");
  if(decision==="PREPARE_FOR") points(-65,"Preparation needed before applying");
  if (decision === "WATCHLIST"&&!inMarket) points(-90,"Outside location preferences");
  if (decision === "WATCHLIST") points(-150, "Watchlist priority adjustment");
  if (["SKIP","ALREADY_APPLIED","BLOCK"].includes(decision)) points(-300-score, "Excluded from new applications");
  const projects = [...new Set(matches.flatMap(m => m.records.filter(p => p.kind === "Project" || p.kind === "Confirmed GitHub").map(p => p.record)))];
  return { id: job.id, title: job.title, company: job.company, location: job.location, countries: job.countries,
    decision, score, explanations, matches, missingRequired, missingPreferred, projects,
    conflicts, questions: [...new Set(questions)], signals, intern, grad, fullTime, providerConflict };
}
export type Match = ReturnType<typeof assess>;
export function rank(profile: Profile, jobs: Posting[]) {
  const person = candidate(profile);
  return jobs.map(job => assess(job, person)).sort((a,b) =>
    order.indexOf(a.decision) - order.indexOf(b.decision) || b.score - a.score || a.id - b.id);
}
