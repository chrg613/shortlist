import {workspace} from "../hosted/store.js";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { existsSync,mkdirSync } from "node:fs";
import { join } from "node:path";
import type {FastifyInstance} from "fastify";
import {z} from "zod";
import type {DatabaseConnection} from "../db/client.js";
import {ApiError} from "../api/errors.js";
import {getDiscoveryJobDetail} from "../api/services/discovery.js";
import {explore} from "../hunter/rank.js";
import {loadDirectory} from "../hunter/storage.js";
import {domain,publicUrl} from "../hunter/directory.js";
import {rank,type Profile} from "../matching/rank.js";
import {readJobs} from "../matching/storage.js";
import {skills,type Posting} from "../matching/requirements.js";
import {checks,content,generate,reusable,statuses,type Content,type Generated,type Status,type Target} from "./generate.js";
import {PdfBusy,renderPdf} from "./pdf.js";

const short=z.string().trim().min(1).max(240);
const start=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("job"),id:z.number().int().positive()}),
  z.strictObject({kind:z.literal("company"),domain:short}),
  z.strictObject({kind:z.literal("base")}),
  z.strictObject({kind:z.literal("manual"),company:short,role:short,location:z.string().trim().max(240),
    requisition:z.string().trim().max(160),listing:z.union([publicUrl,z.literal("")]),submitted:z.iso.date().optional()})
]);
const change=z.strictObject({version:z.number().int().positive(),documents:content,status:z.enum(statuses),confirm:z.boolean()});
const normalize=(s:string)=>s.trim().normalize("NFKC").toLowerCase().replace(/\s+/g," ");
const key=(...parts:string[])=>JSON.stringify(parts);
const urlKey=(s:string|null)=>{try{const u=new URL(s??"");return u.origin+u.pathname.replace(/\/$/,"")}catch{return ""}};
type Identity=Pick<Target,"identity"|"company"|"role"|"listing"|"requisition"|"kind"|"location">;
export function same(a:Identity,b:Identity){
  if(a.identity===b.identity)return true;
  if([a.kind,b.kind].some(k=>k==="company"||k==="base"))return false;
  if(a.kind==="job"&&b.kind==="job"&&a.identity.startsWith('["job",')&&b.identity.startsWith('["job",'))return false;
  if(normalize(a.company)!==normalize(b.company))return false;
  if(/\/(?:jobs?|positions?|postings?)\/[^/]+$/i.test(urlKey(a.listing))&&urlKey(a.listing)&&urlKey(a.listing)===urlKey(b.listing)&&new URL(a.listing!).pathname!=="/"&&(!a.requisition||!b.requisition||normalize(a.requisition)===normalize(b.requisition)))return true;
  if(a.requisition&&b.requisition)return normalize(a.requisition)===normalize(b.requisition);
  const weak=[a,b].some(x=>x.kind==="manual"&&!x.requisition&&!x.listing);
  return weak&&normalize(a.role)===normalize(b.role)&&normalize(a.location)===normalize(b.location);
}
const posting=(j:Posting):Identity=>({identity:key("job",j.provider??"",j.board??"",j.externalId),company:j.company,role:j.title,location:j.location,
  listing:j.url,requisition:j.requisition??"",kind:"job"});
type Snapshot={revision:string|null;profile:Profile|null};
export interface Summary extends Identity{id:string;status:Status;version:number;submitted:string|null;date:string}
export interface Pack extends Summary{target:Target;generated:Generated;documents:Content;revision:string|null}
export interface Detail extends Pack{history:{version:number;date:string;status:Status}[];stale:boolean}
const invalid=(message:string):never=>{throw new ApiError(400,"VALIDATION_ERROR",message)};
export function registerPreparation(app:FastifyInstance,folder:string,discovery:DatabaseConnection|null,current:()=>Snapshot,hosted=false){
  const path=join(folder,"preparation.sqlite");
  const owner="local";
  let conn:Database.Database|undefined;
  function atomic<T>(fn:()=>T){return hosted?fn():db().transaction(fn).immediate();}
  function db(){
    if(hosted)throw Error("Local database unavailable");
    if(!conn){
      mkdirSync(folder,{recursive:true,mode:0o700});
      conn=new Database(path);
      conn.exec("CREATE TABLE IF NOT EXISTS packs(owner TEXT,id TEXT,version INTEGER,summary TEXT,payload TEXT,PRIMARY KEY(owner,id,version)); CREATE TABLE IF NOT EXISTS answers(owner TEXT,question TEXT,answer TEXT, PRIMARY KEY(owner,question))");
    }
    return conn;
  }
  app.addHook("onClose",async()=>conn?.close());
  function list():Summary[]{
    if(hosted){
      const latest=new Map<string,Pack>();
      for(const p of workspace().packs)latest.set(p.id,p);
      return [...latest.values()].sort((a,b)=>b.date.localeCompare(a.date));
    }
    if(!existsSync(path))return [];
    const rows=db().prepare("SELECT summary FROM packs p WHERE owner=? AND version=(SELECT MAX(version) FROM packs WHERE owner=p.owner AND id=p.id) ORDER BY rowid DESC").pluck().all(owner) as string[];
    return rows.map(s=>JSON.parse(s) as Summary);
  }
  function mark(jobs:Posting[]){
    const rows=list().filter(r=>r.submitted);
    for(const job of jobs)if(rows.some(r=>same(r,posting(job))))job.applied=true;
    return jobs;
  }
  function read(id:string,version?:number):Pack{
    if(hosted){
      const pack=workspace().packs.slice().reverse().find(p=>p.id===id&&(version===undefined||p.version===version));
      if(!pack)throw new ApiError(404,"NOT_FOUND","Private pack unavailable.");
      return structuredClone(pack);
    }
    const data=db().prepare("SELECT payload FROM packs WHERE owner=? AND id=? AND (? IS NULL OR version=?) ORDER BY version DESC LIMIT 1").pluck().get(owner,id,version??null,version??null);
    if(typeof data!=="string")throw new ApiError(404,"NOT_FOUND","Private pack unavailable.");
    return JSON.parse(data) as Pack;
  }
  function write(p:Pack){
    if(hosted){workspace().packs.push(p);return;}
    const {id,company,role,location,kind,identity,listing,requisition,version,date,status,submitted}=p;
    const summary:Summary={id,company,role,location,kind,identity,listing,requisition,version,date,status,submitted};
    db().prepare("INSERT INTO packs VALUES(?,?,?,?,?)").run(owner,p.id,p.version,JSON.stringify(summary),JSON.stringify(p));
  }
  function bank(){
    if(hosted)return workspace().answers;
    return Object.fromEntries((db().prepare("SELECT question,answer FROM answers WHERE owner=?").all(owner) as {question:string;answer:string}[]).map(r=>[r.question,r.answer])) as Record<string,string>;
  }
  function targetFor(input:z.infer<typeof start>,profile:Profile|null):Target{
    const defaults={blocked:false,questions:[] as string[],requirements:[] as string[],topics:[] as string[],countries:[] as string[],source:"",focus:"",listing:null,location:"",requisition:""};
    if(input.kind==="base")return {...defaults,identity:"base",kind:"base",company:"General",role:"Base resume"};
    if(input.kind==="manual"){
      const {company,role,requisition,location,listing}=input;
      return {...defaults,kind:"manual",company,role,requisition,location,listing:listing||null,
        identity:key("manual",normalize(company),normalize(role),normalize(location),normalize(requisition),listing),topics:skills(role),
        source:"User-entered role",questions:["Confirm the original listing, requirements and work eligibility."]};
    }
    if(input.kind==="company"){
      const c=loadDirectory().find(c=>domain(c.website)===input.domain);
      if(!c||!c.verified)return invalid("Verify the company before preparing outreach.");
      const lead=explore([c],profile).items[0]!;
      return {...defaults,kind:"company",company:c.name,role:"Exploratory introduction",location:c.locations.join(", "),
        identity:key("company",input.domain),countries:c.countries,listing:c.careers??c.website,topics:[...c.domains,...c.technologies],projects:lead.projects,
        source:c.sources.join("\n")+"\nObserved "+c.observed.slice(0,10),focus:c.focus,
        questions:["No specific vacancy selected. Verify whether inquiries are welcome.",lead.location,"Check local eligibility, work rights and intake dates."],
        requirements:c.signals.map(s=>s.type+" · "+s.excerpt+" · "+s.source+" · review by "+s.expires.slice(0,10))};
    }
    const d=getDiscoveryJobDetail(discovery,input.id);
    const job=discovery&&readJobs(discovery).find(j=>j.id===input.id);
    if(!job)return invalid("Posting unavailable.");
    const match=rank(profile??{claims:[],preferences:{}},[job])[0]!;
    const topics=[...new Set([...skills(job.title),...match.signals.filter(s=>s.kind==="skill"&&s.strength!=="descriptive").map(s=>s.value)])];
    const focus=job.description.match(/mapping and localization|serverless architectures|distributed systems|graphics programming|computer vision|data infrastructure|developer tools|machine learning|game development|embedded systems|cloud infrastructure/i)?.[0]??"";
    return {...posting(job),listing:d.safeExternalUrl,countries:job.countries,topics,
      source:d.company.provider+" · "+d.company.boardToken+" · "+d.externalPostingId+" · observed "+d.retrievedAt.slice(0,10),
      focus,projects:match.projects,blocked:["BLOCK","SKIP"].includes(match.decision),
      questions:[...match.conflicts,...match.questions,...(!d.safeExternalUrl?["No verified listing link. Confirm the official application route."]:[]),...match.missingRequired.map(s=>"Missing required evidence · "+s)],
      requirements:[...new Set(match.signals.filter(s=>s.strength==="required"||s.strength==="preferred"||
        ["experience","authorization","language","graduation","education"].includes(s.kind)).map(s=>s.strength+" · "+s.excerpt))]};
  }
  app.get("/api/preparation",async()=>{
    const rows=list();
    const items=rows.map(({id,company,role,kind,status,submitted,date})=>({id,company,role,kind,status,submitted,date}));
    const jobs=discovery&&rows.some(r=>r.submitted)?readJobs(discovery):[];
    return {items,applied:jobs.filter(j=>rows.some(i=>i.submitted&&same(i,posting(j)))).map(j=>j.id)};
  });
  app.post("/api/preparation",async req=>{
    const input=start.safeParse(req.body);
    if(!input.success)return invalid("Check employer, role and a clean HTTPS listing URL.");
    const {revision,profile}=current();
    const t=targetFor(input.data,profile);
    const submitted=input.data.kind==="manual"?input.data.submitted??null:null;
    if(submitted&&submitted>new Date().toISOString().slice(0,10))return invalid("Choose a past or current date.");
    return atomic(()=>{
      const existing=list().find(row=>same(row,t));
      if(existing)return {id:existing.id,existing:true};
      const generated=generate(profile,t,bank());
      const id=randomUUID();
      write({...t,id,version:1,revision,target:t,generated,documents:generated.documents,date:new Date().toISOString(),status:submitted?"Submitted":"Draft",submitted});
      return {id,existing:false};
    });
  });
  app.get("/api/preparation/:id",async req=>{
    const {id}=req.params as {id:string};
    const {version}=req.query as {version?:string};
    const pack=read(id,version?Number(version):undefined);
    const base=list().find(i=>i.kind==="base");
    if(base && pack.kind!=="base"){
      const saved=read(base.id);
      if(saved.revision===pack.revision)pack.generated.base=saved.documents.resume;
    }
    const history=hosted?workspace().packs.filter(p=>p.id===id).reverse().map(({version,status,date})=>({version,status,date})):(db().prepare("SELECT summary FROM packs WHERE owner=? AND id=? ORDER BY version DESC").pluck().all(owner,id) as string[]).map(s=>{
      const {version,status,date}=JSON.parse(s) as Summary;return {version,status,date};
    });
    return {...pack,history,stale:current().revision!==pack.revision};
  });
  app.put("/api/preparation/:id",{bodyLimit:1024*1024},async req=>{
    const {id}=req.params as {id:string};
    const parsed=change.safeParse(req.body);
    if(!parsed.success)return invalid("Check document and answer lengths.");
    const {status,version,documents,confirm}=parsed.data;
    return atomic(()=>{
      const p=read(id);
      if(p.version!==version)throw new ApiError(409,"CONFLICT","This pack changed. Reload before saving.");
      const company=p.kind==="company";
      if(status!==p.status){
        if(p.status==="Interview"&&status==="Assessment"||p.status==="Offer"&&["Assessment","Interview"].includes(status))return invalid("Choose a later stage.");
        if(p.kind==="base"||p.status==="Contacted"||["Rejected","Withdrawn"].includes(p.status))return invalid("This transition is unavailable.");
        if(status==="Ready for review"&&(p.target.blocked||current().revision!==p.revision||!documents.resume.trim()||
          !checks.every((_,i)=>documents.checked.includes(i))))return invalid("Review eligibility, profile changes and the checklist first.");
        if(company&&!["Draft","Ready for review","Contacted"].includes(status))return invalid("Outreach is separate from applications.");
        if(status==="Contacted"&&!company)return invalid("Select a valid application stage.");
        if(p.submitted&&["Draft","Ready for review","Submitted"].includes(status))return invalid("Already submitted.");
        if(!p.submitted&&!["Draft","Ready for review","Submitted","Contacted"].includes(status))return invalid("Record submission first.");
        if(["Submitted","Contacted"].includes(status)&&!confirm)return invalid("Confirm the action already happened outside Shortlist.");
      }
      if(status==="Ready for review"&&p.status===status&&JSON.stringify(documents)!==JSON.stringify(p.documents))return invalid("Move back to draft before editing.");
      const date=new Date().toISOString();
      write({...p,documents,status,date,version:version+1,submitted:p.submitted??(status==="Submitted"?date.slice(0,10):null)});
      return {saved:true};
    });
  });
  app.post("/api/preparation/:id/regenerate",async req=>{
    const id=(req.params as {id:string}).id;
    const p=read(id);
    const input=z.strictObject({version:z.literal(p.version),confirm:z.literal(true)}).safeParse(req.body);
    if(!input.success||p.status!=="Draft")return invalid("Reload the latest draft before regenerating.");
    const {profile,revision}=current();
    let target=p.target;
    if(discovery&&p.kind==="job"){
      const job=readJobs(discovery).find(j=>posting(j).identity===p.identity);
      if(job)target=targetFor({kind:"job",id:job.id},profile);
    }
    if(p.kind==="company") target=targetFor({kind:"company",domain:JSON.parse(p.identity)[1]},profile);
    const generated=generate(profile,target,bank());
    write({...p,target,version:p.version+1,generated,documents:generated.documents,revision,date:new Date().toISOString()});
    return {saved:true};
  });
  app.put("/api/preparation-bank",async req=>{
    const data=z.strictObject({question:z.enum(reusable as [string,...string[]]),answer:z.string().max(30000)}).safeParse(req.body);
    if(!data.success)return invalid("Choose a reusable question.");
    if(hosted){
      const {question,answer}=data.data;
      if(answer.trim())workspace().answers[question]=answer;
      else delete workspace().answers[question];
    }else if(data.data.answer.trim())db().prepare("INSERT OR REPLACE INTO answers VALUES(?,?,?)").run(owner,data.data.question,data.data.answer);
    else db().prepare("DELETE FROM answers WHERE owner=? AND question=?").run(owner,data.data.question);
    return {saved:true};
  });
  app.post("/api/preparation-pdf",{bodyLimit:512000},async(req,reply)=>{
    const input=z.strictObject({text:z.string().trim().min(1).max(120000),resume:z.boolean()}).safeParse(req.body);
    if(!input.success)return invalid("Add text before downloading.");
    try{
      const pdf=await renderPdf(input.data.text,input.data.resume);
      return reply.type("application/pdf").header("Content-Disposition","attachment; filename=shortlist.pdf").send(pdf);
    }catch(error){
      if(error instanceof PdfBusy){
        reply.header("Retry-After","5");
        throw new ApiError(503,"INTERNAL_ERROR","PDF queue busy. Retry in five seconds.");
      }
      throw new ApiError(503,"INTERNAL_ERROR","PDF export unavailable. Please retry.");
    }
  });
  return {mark,clear(){if(hosted){workspace().packs=[];workspace().answers={};return;}if(existsSync(path))db().transaction(()=>{
    db().prepare("DELETE FROM packs WHERE owner=?").run(owner);
    db().prepare("DELETE FROM answers WHERE owner=?").run(owner);
  }).immediate()}};
}
