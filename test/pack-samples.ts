import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {extractText} from "unpdf";
import {synthetic} from "./synthetic-matching.js";
import {profileSchema} from "../src/profile/model.js";
import {buildApp} from "../src/api/app.js";
import {openDatabase,openReadonlyDatabase,runMigrations} from "../src/db/client.js";
import {readJobs} from "../src/matching/storage.js";
import type {Detail} from "../src/preparation/routes.js";

assert.ok("entities" in synthetic);
export const student=profileSchema.parse({...synthetic,
  claims:[["Name","Avery Rao"],["Email","avery.rao@example.org"],["Location","Bengaluru, India"],["Professional link","https://example.org/avery"],["Availability","June to August 2027"]]
    .map(([field,value])=>({field,value,reference:"Synthetic example",source:"manual",method:"manual",review:"approved",sharing:"private",basis:"self-reported"})),
  entities:[{...synthetic.entities[2],kind:"Projects",details:{name:"Queue Notes",technologies:["Python","Backend","API"],description:["Implemented a backend API to collect and search issue reports.","Added validation tests for empty payloads and duplicate reports."]}},...synthetic.entities.map(e=>{
    if(e.kind==="Projects")return {...e,details:{...e.details,description:e.details.name==="Street Atlas"?
      ["Built a map viewer for public street data and added location search.","Tested coordinate transformations against a small set of known landmarks."]:
      ["Tracked objects across video frames and reviewed tracking failures in low light."]}};
    if(e.kind==="Experience")return {...e,details:{...e.details,startDate:"June 2026",endDate:"August 2026",
      responsibilities:["Debugged backend services and wrote Python tests for API input validation.","Reviewed PostgreSQL queries and documented local setup with Docker."]}};
    return e;
  })]
});
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const folder=mkdtempSync(join(tmpdir(),"shortlist-packs-"));
  const db=openDatabase(":memory:");
  runMigrations(db.db);
  const discoveryDb=openReadonlyDatabase("data/shortlist-discovery.db");
  const app=buildApp({db,discoveryDb,profileDirectory:folder});
  try{
    const jobs=readJobs(discoveryDb);
    const saved=await app.inject({method:"PUT",url:"/api/profile",payload:{profile:student,revision:null}});
    assert.equal(saved.statusCode,200);
    mkdirSync("output/pdf",{recursive:true});
    for(const [label,title] of [["backend","[Backend, Onsite] Software Engineering Intern"],["mapping","Software Engineer - Mapping and Localization"],["outreach",""]] as const){
      const payload=title?{kind:"job",id:jobs.find(j=>j.title===title)!.id}:{kind:"company",domain:"pixxel.space"};
      const create=await app.inject({method:"POST",url:"/api/preparation",payload});
      assert.equal(create.statusCode,200,create.body);
      const p:Detail=(await app.inject("/api/preparation/"+create.json().id)).json();
      console.log(label,p.company,p.generated.relevant.map(b=>b.section),p.target.blocked);
      const notes=["# Synthetic example · "+p.company+" · "+p.role,"Fictional candidate. No contact or application made.",p.target.source,p.target.listing??"",
        "## Check before use",...p.target.questions,...p.target.requirements,"## Resume",p.documents.resume,"## Cover letter",p.documents.letter,"## Short introduction",p.documents.intro,
        "## Answers",...p.documents.answers.map(a=>a.question+" — "+(a.answer||"Unanswered")),"## Checklist","- [ ] Confirm eligibility and opportunity status","- [ ] Verify claims and answers","- [ ] Confirm the destination and review privacy","## History","Draft created locally."];
      writeFileSync("output/pdf/"+label+".md",notes.join("\n\n"));
      for(const key of ["resume",label==="outreach"?"intro":"letter"] as const){
        const res=await app.inject({method:"POST",url:"/api/preparation-pdf",payload:{resume:key==="resume",text:p.documents[key]}});
        assert.equal(res.statusCode,200);
        const {text,totalPages}=await extractText(new Uint8Array(res.rawPayload),{mergePages:true});
        assert.equal(totalPages,1);
        const normalize=(s:string)=>s.replace(/\s/g,"").normalize("NFKC");
        assert.equal(normalize(text),normalize(p.documents[key]));
        writeFileSync("output/pdf/"+label+"-"+key+".pdf",res.rawPayload);
        console.log(key,totalPages,text.length);
      }
    }
    const long=["Avery Rao","EXPERIENCE",...Array.from({length:130},(_,i)=>"• Synthetic task "+(i+1)+" for the multi-page text preservation check.")].join("\n");
    const result=await app.inject({method:"POST",url:"/api/preparation-pdf",payload:{resume:true,text:long}});
    assert.equal(result.statusCode,200);
    const multi=await extractText(new Uint8Array(result.rawPayload),{mergePages:true});
    assert.ok(multi.totalPages>1);
    assert.equal(multi.text.replace(/\s/g,""),long.replace(/\s/g,""));
    console.log("All 130 lines preserved across",multi.totalPages,"pages");
  }finally{await app.close();db.close();discoveryDb.close();rmSync(folder,{recursive:true,force:true})}
}
