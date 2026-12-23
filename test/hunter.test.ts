import {test} from "node:test";
import assert from "node:assert/strict";
import {directory,organizations,publicUrl,type Company} from "../src/hunter/directory.js";
import {explore} from "../src/hunter/rank.js";
import {synthetic} from "./synthetic-matching.js";

const observed="2026-01-01T00:00:00Z", now=Date.parse(observed);
const website="https://sample.example/";
const company:Company={name:"Sample",website,careers:website+"careers",observed,verified:true,
  industry:"Maps",focus:"Spatial processing",domains:["GIS","Mapping"],technologies:["Python"],
  countries:["IN"],locations:[],sources:[website],signals:[]};
const event={type:"Hiring",confidence:"Official",observed,source:website,
  expires:"2026-02-01T00:00:00Z",excerpt:"Hiring engineers"} as const;
test("unknown vacancies, expired evidence, reported news and funding never establish hiring",()=>{
  for(const signals of [[],[{...event,type:"Funding" as const}],[{...event,confidence:"Reported" as const}]]){
    const result=explore([{...company,signals}],synthetic,now).items[0]!;
    assert.ok(result.worth&&!result.active);
    assert.match(result.brief,/Street Atlas/);
  }
  const c={...company,signals:[event]};
  assert.equal(explore([c],null,now).items[0]?.active,true);
  for(const offset of [-1,15,40])assert.equal(explore([c],null,now+offset*86400000).items[0]?.active,false);
  assert.equal(explore([{...c,verified:false}],null,now).items[0]?.active,false);
});
test("directory validates links, company identity, location and attribution",()=>{
  for(const s of ["http://site.org","https://site.org@other.com","javascript:alert(1)","https://localhost/","https://127.0.0.1/","https://site.org/?token=x","https://site.org\\x"])
    assert.ok(!publicUrl.safeParse(s).success);
  assert.throws(()=>directory([company,{...company,name:"Other",website:"https://www.sample.example/"}]));
  assert.throws(()=>directory([{...company,countries:["XX"]}]));
  assert.throws(()=>directory([{...company,signals:[{...event,source:"https://sample.example.other.com/"}]}]));
  assert.throws(()=>directory([{...company,name:"<script>"}]));
  assert.equal(directory([company]).length,1);
});
test("organization export ignores personal fields and remains unverified",()=>{
  const org={login:"sample",blog:website,email:"private",type:"Organization"};
  const rows=organizations([org],observed);
  assert.equal(rows[0]?.verified,false);
  assert.ok(!JSON.stringify(rows).includes("private"));
  assert.throws(()=>organizations([{...org,type:"User"}],observed));
});
test("evidence categories, transferable work, preferences and project references stay separate",()=>{
  const result=explore([company,{...company,name:"Other",domains:["Earth observation"],technologies:[],countries:["JP"]}],synthetic,now);
  assert.equal(result.items[0]?.name,"Sample");
  assert.ok(result.items[1]?.reasons.some(r=>r.startsWith("Transferable")));
  assert.match(result.items[1]!.location,/sponsorship/);
  assert.ok(result.searches.some(s=>s.includes("IN, JP")));
  for(const kind of ["Coursework","Declared"])assert.ok(result.capabilities.some(c=>c.kind===kind&&!c.demonstrated));
  assert.equal(explore([company],null,now).items[0]?.worth,false);
});

import {GithubPublic,Limited} from "../src/profile/github.js";
test("public searches are constrained and stop on quota exhaustion",async()=>{
  const calls:string[]=[];
  const client=new GithubPublic(async(url,options)=>{
    calls.push(String(url));
    assert.equal(options?.redirect,"error");
    if(calls.length===1)return Response.json({items:[{login:"atlas"},{login:"maps"}]});
    return new Response("",{status:429,headers:{"retry-after":"60"}});
  });
  await assert.rejects(client.findOrganizations("private arbitrary phrase"));
  assert.equal(calls.length,0);
  await assert.rejects(client.findOrganizations("mapping"),Limited);
  await assert.rejects(client.findOrganizations("mapping"),Limited);
  assert.equal(calls.length,2);
  assert.equal(calls[1],"https://api.github.com/orgs/atlas");
});

test("recent local internship evidence outranks experienced or out-of-market signals",()=>{
  const items=explore(["Experienced","Internship","Overseas"].map(name=>({...company,name,
    signals:[{...event,type:"Vacancy",countries:name==="Overseas"?["BR"]:["IN"],level:name==="Experienced"?"Experienced":"Internship"}]})),synthetic,now).items;
  assert.equal(items[0]?.name,"Internship");
  assert.equal(items[2]?.name,"Overseas");
  assert.ok(!items[2]?.intake);
  assert.ok(items[2]?.uncertainties.some(u=>u.includes("outside")));
});
