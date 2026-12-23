import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { deterministic } from "../profile/structured.js";
import { extract, skills, type Posting } from "../matching/requirements.js";
import { benchmarkUsage, gemini, type ExtractionInput, type Provider } from "./provider.js";
import { AnalysisService, limits } from "./service.js";
import {claim,type Claim} from "./claims.js";

// Fixed synthetic data only. The live command has no file, account or URL input.
type Example = ExtractionInput & { labels: string[] };
const examples: Example[] = [
  { kind:"job", text:"Python is required.\nRust is preferred.", labels:["requirement:required:Python","requirement:preferred:Rust"] },
  { kind:"job", text:"Minimum 5 years of experience.\nC++ is required.", labels:["experience:required:5 years","requirement:required:C++"] },
  { kind:"job", text:"Master's degree required.\nEnglish is preferred.", labels:["degree:required:Master's degree","language:preferred:English"] },
  { kind:"job", text:"Graduation in 2027 required.\nInternship lasts 12 weeks.", labels:["graduation:required:2027","duration:descriptive:12 weeks"] },
  { kind:"job", text:"Visa sponsorship unavailable.\nWork authorization required.", labels:["sponsorship:descriptive:Visa sponsorship","authorization:required:Work authorization"] },
  { kind:"job", text:"Possible return offer.\nOur team uses JavaScript.", labels:["conversion:descriptive:return offer"] },
  { kind:"job", text:"必須: C++\n歓迎: Python", labels:["requirement:required:C++","requirement:preferred:Python"] },
  { kind:"candidate", text:"Projects\nMap viewer\nStack: Django, PostgreSQL\n- Built geospatial APIs.", labels:["technology:descriptive:Django","technology:descriptive:PostgreSQL","responsibility:descriptive:Built geospatial APIs"] },
  { kind:"candidate", text:"Technical Skills\nLanguages: Python, C++", labels:["capability:descriptive:Python","capability:descriptive:C++"] },
  { kind:"candidate", text:"Education\nSample University | 2023 - 2027\nB.Tech in Computing", labels:["graduation:inferred:2027"] },
];

function baseline(input: Example) {
  const labels: string[] = [];
  if (input.kind === "candidate") {
    for (const e of deterministic.extract(input.text).entities) {
      if (e.kind === "Skills") for (const value of Object.values(e.details).flat()) labels.push("capability:descriptive:" + value);
      if (e.kind === "Education" && e.details.expectedGraduation) labels.push("graduation:inferred:" + e.details.expectedGraduation);
      if (e.kind === "Projects") {
        for (const t of e.details.technologies ?? []) labels.push("technology:descriptive:" + t);
        for (const r of e.details.description ?? []) labels.push("responsibility:descriptive:" + r.replace(/\.$/,""));
      }
    }
    return labels;
  }
  const job: Posting = { title:"", description:input.text, id:0, company:"", countries:[], location:"",
    departments:[], type:"unknown", stage:"unknown", mode:"unknown", metadata:{}, externalId:"", url:null, requisition:null };
  for (const s of extract(job).signals) {
    if (s.kind === "skill" && ["required","preferred"].includes(s.strength)) labels.push("requirement:" + s.strength + ":" + s.value);
    if (s.kind === "graduation") labels.push("graduation:" + s.strength + ":" + s.value);
    const pattern = ({
      experience: /\d+ years?/, education: /(?:Master's|Bachelor's) degree/, language: /English|Japanese/,
      authorization: /Visa sponsorship|Work authorization/, duration: /\d+ weeks?/, "return offer": /return offer/,
    } as Record<string,RegExp>)[s.kind];
    const phrase = pattern?.exec(s.excerpt)?.[0];
    if (phrase) {
      const category = s.kind === "education" ? "degree" : s.kind === "return offer" ? "conversion"
        : /sponsorship/.test(phrase) ? "sponsorship" : s.kind;
      labels.push([category,s.strength,phrase].join(":"));
    }
  }
  return labels;
}

// A simulated responder, independent of labels, exercises rejection and fallback.
const mock: Provider = {
  name:"mock", model:"offline",
  async generate({text,kind}) {
    const claims: Claim[] = [];
    for (const quote of text.split("\n")) {
      if (kind === "job" && /sponsorship|weeks|return offer/.test(quote)) {
        const value = quote.match(/Visa sponsorship|\d+ weeks|return offer/)?.[0];
        if (value) claims.push({ category: value.includes("weeks") ? "duration" : value.includes("sponsorship") ? "sponsorship" : "conversion",
          strength:"descriptive", quote, value });
      }
      if (kind === "candidate") for (const value of skills(quote)) {
        if (quote.startsWith("Languages:")) claims.push({ category:"capability", strength:"descriptive", quote, value });
      }
    }
    if (claims.length) claims.push({ category:"requirement", strength:"required", quote:"Unsupported assertion", value:"Rust" });
    return { data:{ claims }, tokens:null };
  },
};

export async function benchmark(live: boolean) {
  const usage = live ? benchmarkUsage() : undefined;
  // Override the toggle only in this process-local provider configuration.
  const provider = live ? gemini({...process.env,SHORTLIST_AI_ENABLED:"true"}, usage) : mock;
  if (!provider) throw Error("Missing benchmark configuration");
  return evaluateFixtures(provider, usage);
}

export async function evaluateFixtures(provider: Provider, usage?: ReturnType<typeof benchmarkUsage>) {
  const settings = limits(usage ? process.env : {});
  let unsupported=0,returnedClaims=0;
  const monitored:Provider={name:provider.name,model:provider.model,async generate(input,signal){
    const response=await provider.generate(input,signal);
    const items=(response.data as {claims?:unknown}|null)?.claims;
    if(Array.isArray(items))for(const item of items){
      returnedClaims++;
      const parsed=claim.safeParse(item);
      if(parsed.success&&(!input.text.includes(parsed.data.quote)||!parsed.data.quote.includes(parsed.data.value)))unsupported++;
    }
    return response;
  }};
  const service = new AnalysisService(monitored,usage ? "data/analysis" : ":memory:",
    { ...settings, concurrency:1, retries:0 });
  let rejected = 0, failures = 0, successful = 0;
  const errors:{fixture:number;reason:string;status:number|null}[]=[];
  const metrics = () => ({ tp:0, fp:0, fn:0, ms:0 });
  const local = metrics(), paired = metrics(), assisted = metrics(), providerOnly = metrics();
  function measure(stats: ReturnType<typeof metrics>, values: string[], expected: string[], elapsed: number) {
    const unique = new Set(values.map(v => v.toLowerCase()));
    const gold = expected.map(v => v.toLowerCase());
    const hits = gold.filter(v => unique.has(v)).length;
    stats.tp += hits;
    stats.fp += unique.size - hits;
    stats.fn += gold.length - hits;
    stats.ms += elapsed;
  }
  const fixtures = examples.slice(0,10);
  const startRun = performance.now();
  try {
    for (const [index,sample] of fixtures.entries()) {
      const start = performance.now();
      const base = baseline(sample);
      const elapsed = performance.now()-start;
      measure(local,base,sample.labels,elapsed);
      if (usage?.stopped){
        errors.push({fixture:index+1,reason:"provider_stopped",status:null});
        continue;
      }
      const before = service.requestAttempts;
      const priorFailure=usage?.failure??null;
      if(usage)usage.failure=null;
      const result = await service.sample({ kind: sample.kind, text: sample.text });
      rejected += result.rejected;
      if (result.status !== "validated" || (result.rejected && !result.claims.length)) {
        const attempted=service.requestAttempts>before;
        if(attempted)failures++;
        const reason=result.status==="validated"?"all_claims_rejected":usage?.failure??
          (result.reason?.includes("budget")?"budget_exhausted":result.reason?.includes("cooling")?"cooldown":attempted?"analysis_failed":"not_attempted");
        errors.push({fixture:index+1,reason,status:attempted?usage?.httpStatus??null:null});
        if(usage)usage.failure??=priorFailure;
        continue;
      }
      if(usage)usage.failure??=priorFailure;
      successful++;
      const additions = result.claims.map(c => [c.category,c.strength,c.value].join(":"));
      const total = performance.now()-start;
      measure(paired,base,sample.labels,elapsed);
      measure(providerOnly,additions,sample.labels,total-elapsed);
      measure(assisted,[...base,...additions],sample.labels,total);
    }
  } finally { service.close(); }
  const report = (s: ReturnType<typeof metrics>) => ({
    precision:s.tp+s.fp ? s.tp/(s.tp+s.fp) : null, recall:s.tp+s.fn ? s.tp/(s.tp+s.fn) : null,
    exactMatches:s.tp,falsePositives:s.fp, missed:s.fn, totalMs:Number(s.ms.toFixed(2)) });
  const price = Number(process.env.SHORTLIST_ESTIMATE_USD_PER_MILLION);
  return { provider:provider.name, model:provider.model, examples:fixtures.length, successful,
    attempts:service.requestAttempts, errors, failures, fallbacks:fixtures.length-successful,
    skipped:fixtures.length-service.requestAttempts, rejected, unsupported, returnedClaims,
    totalMs:Number((performance.now()-startRun).toFixed(2)),
    deterministic:report(local), pairedDeterministic:successful ? report(paired) : null,
    providerOnly:successful ? report(providerOnly) : null, assisted:successful ? report(assisted) : null,
    validation:usage?.validation??[],reasons:usage?.reasons??[],quotas:usage?.quotas??[],retryMs:usage?.retryMs??0,
    httpStatus:usage?.httpStatus??null, providerFailure:usage?.failure??null, apiRequests:usage?.requests ?? 0, responses:usage?.responses ?? 0, meteredRequests:usage?.metered ?? 0,
    tokens:usage?.metered ? usage.tokens : null, promptTokens:usage?.metered ? usage.inputTokens : null,
    candidateTokens:usage?.metered ? usage.outputTokens : null,
    estimatedUSD: !usage || !usage.requests ? 0 : usage.metered === usage.requests && Number.isFinite(price) && price > 0
      ? usage.tokens*price/1e6 : null };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  benchmark(process.argv[2] === "--live").then(result => {
    console.log(JSON.stringify(result,null,2));
    if (result.fallbacks) process.exitCode=1;
  }).catch(() => {
    console.error("Benchmark unavailable. Check GEMINI_API_KEY, model and local configuration.");
    process.exitCode=1;
  });
}
