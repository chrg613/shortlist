import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openDatabase,runMigrations} from "../src/db/client.js";
import {buildApp} from "../src/api/app.js";
import {generate,type Target} from "../src/preparation/generate.js";
import {same,type Detail} from "../src/preparation/routes.js";
import {printable,PdfQueue,PdfBusy} from "../src/preparation/pdf.js";

test("PDF queue preserves order and isolation across failure and overflow",async()=>{
  const queue=new PdfQueue();
  let release!:()=>void;
  const first=queue.run(()=>new Promise<void>(resolve=>{release=resolve}));
  const seen:number[]=[];
  const jobs=[1,2,3,4].map(i=>queue.run(async()=>{
    seen.push(i);
    if(i===2)throw Error("fixture");
    return i;
  }).catch(()=>-1));
  await assert.rejects(queue.run(async()=>0),PdfBusy);
  assert.deepEqual(seen,[]);
  release();
  await first;
  assert.deepEqual(await Promise.all(jobs),[1,-1,3,4]);
  assert.deepEqual(seen,[1,2,3,4]);
});

test("expired PDF work never starts",async()=>{
  const queue=new PdfQueue(5);
  let release!:()=>void;
  const first=queue.run(()=>new Promise<void>(resolve=>{release=resolve}));
  let ran=false;
  await assert.rejects(queue.run(async()=>{ran=true}),PdfBusy);
  release();
  await first;
  await queue.run(async()=>{});
  assert.equal(ran,false);
});
import {student} from "./pack-samples.js";

const target:Target={kind:"job",identity:"job-1",company:"Example",role:"Mapping intern",location:"Tokyo",
  countries:["JP"],requisition:"",listing:null,source:"fixture",focus:"mapping",topics:["Mapping","GIS","SQL"],
  requirements:["Must hold a PhD with 10 years of Java"],questions:[],blocked:false};
test("approved evidence orders projects and skills without importing qualifications",()=>{
  const before=JSON.stringify(student);
  const g=generate(student,target);
  assert.ok(g.base.indexOf("Queue Notes")<g.base.indexOf("Street Atlas"));
  assert.ok(g.documents.resume.indexOf("Queue Notes")>g.documents.resume.indexOf("Street Atlas"));
  assert.match(g.documents.resume,/TECHNICAL SKILLS\nSQL/);
  assert.match(g.documents.letter,/Street Atlas/);
  assert.doesNotMatch(JSON.stringify(g.documents),/PhD|10 years|Java/);
  assert.ok(g.ordered.every(b=>b.ref.includes("Synthetic")));
  for(const key of ["Work authorization","Sponsorship required","Consent declarations","Notice period"])
    assert.equal(g.documents.answers.find(a=>a.question===key)?.answer,"");
  assert.equal(JSON.stringify(student),before);
  assert.equal(generate(null,target).documents.resume,"");
  assert.ok("entities" in student);
  const pending=structuredClone(student);
  Object.assign(pending.entities.find(e=>e.kind==="Projects")!,{review:"unreviewed"});
  assert.doesNotMatch(generate(pending,target).base,/Queue Notes/);
});
test("PDF content is inert even with markup or remote image references",()=>{
  const html=printable('<script>alert(1)</script>\n<img src="https://example.org">',true);
  assert.ok(!html.includes("<script")&&!html.includes("<img"));
  assert.match(html,/default-src 'none'/);
});
test("identity requires source board or reliable corroborating evidence",()=>{
  const other={...target,identity:"different-board-1"};
  assert.ok(!same(target,other));
  assert.ok(same(target,{...target,role:"Updated title"}));
  assert.ok(same({...target,requisition:"ABC"}, {...other,requisition:"abc"}));
  assert.ok(!same({...target,requisition:"ABC"}, {...other,requisition:"DEF"}));
  assert.ok(!same({...target,requisition:"ABC"}, {...other,requisition:"ABC",company:"Elsewhere"}));
  assert.ok(same({...target,listing:"https://example.org/jobs/1?ref=test"}, {...other,listing:"https://example.org/jobs/1"}));
});
test("private versions, answer isolation, submission confirmation and reopening",async()=>{
  const folder=mkdtempSync(join(tmpdir(),"private-packs-"));
  const db=openDatabase(":memory:");
  runMigrations(db.db);
  const make=()=>buildApp({db,profileDirectory:folder});
  let app=make();
  const url="/api/preparation";
  const create=(role:string)=>app.inject({method:"POST",url,payload:{kind:"manual",company:"Example",role,location:"",listing:"",requisition:""}});
  try{
    const saved=(await app.inject({method:"PUT",url:"/api/profile",payload:{revision:null,profile:student}})).json().data;
    const {id}=(await create("Engineer")).json();
    assert.ok(id);
    assert.equal((await create(" engineer ")).json().id,id);
    const read=async(suffix=""):Promise<Detail>=>(await app.inject(url+"/"+id+suffix)).json();
    const p=await read();
    const docs={...p.documents,resume:"Private edit"};
    const update=(status:string,version:number,confirm=false)=>app.inject({method:"PUT",url:url+"/"+id,payload:{version,documents:docs,status,confirm}});
    assert.equal((await update("Ready for review",1)).statusCode,400);
    assert.equal((await update("Submitted",1)).statusCode,400);
    assert.equal((await update("Draft",1)).statusCode,200);
    assert.equal((await update("Draft",1)).statusCode,409);
    assert.equal((await update("Submitted",2,true)).statusCode,200);
    assert.equal((await update("Interview",3)).statusCode,200);
    assert.equal((await update("Draft",4)).statusCode,400);
    assert.equal((await app.inject({method:"PUT",url:url+"-bank",payload:{question:"Work authorization",answer:"Yes"}})).statusCode,400);
    assert.equal((await app.inject({method:"PUT",url:url+"-bank",payload:{question:"Notice period",answer:"Four weeks"}})).statusCode,200);
    const other=(await create("Designer")).json();
    assert.notEqual(other.id,id);
    const copy:Detail=(await app.inject(url+"/"+other.id)).json();
    assert.equal(copy.documents.answers.find(a=>a.question==="Notice period")?.answer,"Four weeks");
    assert.equal((await read()).documents.answers.find(a=>a.question==="Notice period")?.answer,"");
    await app.close();app=make();
    assert.equal((await read()).history.length,4);
    assert.equal((await read()).documents.resume,"Private edit");
    assert.notEqual((await read("?version=1")).documents.resume,"Private edit");
    assert.equal((await app.inject("/api/profile")).json().data.revision,saved.revision);
    for(const endpoint of [url,"/api/applications","/api/profile/explore"])
      assert.doesNotMatch((await app.inject(endpoint)).body,/Private edit/);
    assert.equal((await app.inject({method:"DELETE",url:"/api/profile",payload:{revision:saved.revision,confirm:true}})).statusCode,200);
    assert.equal((await app.inject(url)).json().items.length,0);
  }finally{await app.close();db.close();rmSync(folder,{recursive:true,force:true})}
});

test("role-specific experience bullets link back to source and actual requirements",()=>{
  const g=generate(student,{...target,topics:["PostgreSQL"],requirements:["Required: PostgreSQL"]});
  assert.match(g.documents.resume,/Reviewed PostgreSQL/);
  assert.doesNotMatch(g.documents.resume,/Debugged backend/);
  assert.match(g.documents.letter,/reviewing PostgreSQL/);
  assert.ok(g.references.some(r=>r.refs.some(ref=>ref.includes("Required: PostgreSQL"))));
});
