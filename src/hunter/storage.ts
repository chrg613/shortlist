import {workspace} from "../hosted/store.js";
import { GithubPublic, Limited } from "../profile/github.js";
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { ApiError } from "../api/errors.js";
import type { Profile } from "../matching/rank.js";
import { directory, domain, organizations } from "./directory.js";
import { explore } from "./rank.js";

const imported = "data/hunter/companies.json";
function read(path:string):unknown {
  if(statSync(path).size>4_000_000) throw Error("Directory too large");
  return JSON.parse(readFileSync(path,"utf8"));
}
function merged(base:ReturnType<typeof directory>,extra:ReturnType<typeof directory>){
  const bySite=new Map(base.map(c=>[domain(c.website),c]));
  for(const row of extra){
    const id=domain(row.website);
    const old=bySite.get(id);
    if(old && old.name!==row.name) throw Error("Domain conflict");
    if(!old || (row.observed>old.observed && (!old.verified || row.verified))) bySite.set(id,row);
  }
  return directory([...bySite.values()]);
}
export function loadDirectory(){
  const base=directory(read("config/companies.json"));
  const extra=existsSync(imported)?directory(read(imported)):[];
  return merged(base,extra);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try {
    const [mode,path,date]=process.argv.slice(2);
    if(!path || !["curated","github","search"].includes(mode??"")) throw Error();
    const base=directory(read("config/companies.json"));
    const rows=existsSync(imported)?directory(read(imported)):[];
    const incoming=mode==="search" ? (await new GithubPublic().findOrganizations(path)).flatMap(raw=>{
      try{return organizations([raw],new Date().toISOString())}catch{return []}
    }) : mode==="github"?organizations(read(path),z.iso.datetime().parse(date)):directory(read(path));
    if(!incoming.length) throw Error();

    for(const company of incoming){
      if(Date.parse(company.observed)>Date.now()) throw Error();
      const index=rows.findIndex(row=>domain(row.website)===domain(company.website));
      const old=rows[index];
      if(!old) rows.push(company);
      else if(company.observed>old.observed && (!old.verified||company.verified) && old.name===company.name) rows[index]=company;
    }
    merged(base,rows);
    const payload=JSON.stringify(rows);
    if(Buffer.byteLength(payload)>4_000_000) throw Error();
    mkdirSync("data/hunter",{recursive:true});
    const temp=imported+"."+process.pid;
    writeFileSync(temp,payload,{flag:"wx"});
    renameSync(temp,imported);
    console.log(rows.length+" imported companies in directory.");
  }catch(error){console.error(error instanceof Limited ? error.message : "Import refused. Check source format, duplicate identities, dates and HTTPS links.");process.exitCode=1;}
}
const state=z.strictObject({status:z.enum(["new","saved","dismissed"]),draft:z.string().max(40000)});
export type State=z.infer<typeof state>;
export function registerHunter(app:FastifyInstance,folder:string,profile:()=>Profile|null,hosted=false){
  const path=join(folder,"leads.sqlite");
  let db:Database.Database|undefined;
  function open(){
    if(!db){
      mkdirSync(folder,{recursive:true,mode:0o700});
      db=new Database(path);
      db.exec("CREATE TABLE IF NOT EXISTS private_leads(domain TEXT PRIMARY KEY, status TEXT NOT NULL, draft TEXT NOT NULL)");
    }
    return db;
  }
  app.addHook("onClose",async()=>db?.close());
  app.get("/api/profile/explore",async()=>{
    const result=explore(loadDirectory(),profile());
    const saved=new Map<string,State>();
    if(hosted)for(const [id,value] of Object.entries(workspace().leads))saved.set(id,value);
    else if(existsSync(path)) for(const row of open().prepare("SELECT * FROM private_leads").all() as (State & {domain:string})[])
      saved.set(row.domain,{status:row.status,draft:row.draft});
    return {...result,items:result.items.map(item=>({...item,state:saved.get(item.id)??{status:"new",draft:""}}))};
  });
  app.put("/api/profile/explore/:id",async request=>{
    const parsed=state.safeParse(request.body);
    const id=(request.params as {id:string}).id;
    if(!parsed.success||!loadDirectory().some(c=>domain(c.website)===id))
      throw new ApiError(400,"BAD_REQUEST","Check company and draft length.");
    if(hosted)workspace().leads[id]=parsed.data;
    else open().prepare("INSERT OR REPLACE INTO private_leads VALUES(?,?,?)").run(id,parsed.data.status,parsed.data.draft);
    return {saved:true};
  });
  return ()=>{if(hosted)workspace().leads={};else if(existsSync(path)) open().exec("DELETE FROM private_leads");};
}
