import {createHash} from "node:crypto";
import {candidate,rank,type Profile} from "./rank.js";
import {explore} from "../hunter/rank.js";
import type {Company} from "../hunter/directory.js";
import type {Posting} from "./requirements.js";
export type Career=NonNullable<Profile["career"]>;
export const defaults:Career={interests:"",goal:"Explore",schedule:"Unknown",level:"Unsure",start:"",minutes:30,immediate:false,unsure:true,progress:{}};

export function plan(profile:Profile,jobs:Posting[],directory:Company[]){
  const goal=profile.career??defaults;
  const person=candidate(profile);
  const ranked=rank(profile,jobs);
  const eligible=ranked.filter(m=>["RECOMMENDED","NEEDS_REVIEW"].includes(m.decision));
  const prepare=ranked.filter(m=>m.decision==="PREPARE_FOR");
  const interests=goal.interests.toLowerCase().split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
  const markets=Object.entries(profile.preferences).filter(([,p])=>p.interested!==false).map(([k])=>k);
  const sample=ranked.filter(m=>!["SKIP","BLOCK","ALREADY_APPLIED"].includes(m.decision)
    &&(!markets.length||markets.some(c=>m.countries.includes(c)))
    &&(goal.goal==="Explore"?eligible.includes(m)||prepare.includes(m)||(!person.evidence.size&&(m.intern||m.grad)):goal.goal==="Internship"?m.intern:goal.goal==="Graduate"?m.grad:!m.intern&&!m.explanations.includes("Outside selected career goal"))
    &&!m.questions.includes("Verify worksite before proceeding")
    &&(!interests.length||interests.some(t=>m.title.toLowerCase().includes(t))));
  const counts=new Map<string,string[]>();
  for(const m of sample){
    const requirements=new Set(m.signals.filter(s=>s.kind==="skill"&&s.strength==="required").map(s=>s.value));
    for(const skill of requirements){
      const sources=counts.get(skill)??[];
      sources.push(m.company+" · "+m.title+" (#"+m.id+")");
      counts.set(skill,sources);
    }
  }
  const frequency=Array.from(counts,([skill,sources])=>{
    const proof=person.evidence.get(skill)??[];
    const status=proof.some(p=>!p.inference&&!["Declared","Coursework"].includes(p.kind))?"Demonstrated":
      person.uncertain.get(skill)==="negated"?"Explicitly missing":proof.length?"Practical evidence needed":"Not documented";
    return {skill,sources,status};
  }).sort((a,b)=>b.sources.length-a.sources.length);
  const strengths=Array.from(person.evidence,([skill,proofs])=>{
    const proof=proofs.find(p=>!p.inference&&!["Declared","Coursework"].includes(p.kind))??proofs[0]!;
    return {skill,source:proof.kind+" · "+proof.record,inference:proof.inference};
  });
  const gaps=frequency.filter(f=>f.status!=="Demonstrated");
  const questions=[...new Set([...(!markets.length?["Where could you work? Set countries and cities in Profile."]:[]),
    ...(!goal.start&&!person.availability?["When could you start?"]:[]),...(goal.schedule==="Unknown"?["Which days and hours are available?"]:[]),
    ...[...eligible,...prepare].slice(0,2).flatMap(m=>m.questions)])];
  const hunter=explore(directory,profile);
  const leads=hunter.items.filter(c=>c.verified&&c.fresh&&!c.countries.every(code=>profile.preferences[code]?.interested===false)&&(!markets.length||c.countries.some(k=>markets.includes(k)))&&
    !markets.some(code=>profile.preferences[code]?.relocation===false&&profile.preferences[code]?.cities?.length&&!profile.preferences[code]?.cities?.some(city=>c.locations.some(l=>l.toLowerCase().includes(city.toLowerCase())))));
  const companies=leads.filter(c=>c.worth||c.early||c.technologies.some(t=>person.evidence.has(t))).slice(0,3)
    .map(c=>({name:c.name,reason:c.evidence[0]??(c.early?"Early-career channel · ":"")+c.focus}));
  const has=(s:string)=>person.evidence.has(s);
  const geo=(has("GIS")||has("Mapping"))&&!/backend|api/i.test(goal.interests), python=has("Python");
  const alternative=geo?"GIS data quality · check whether coordinates and addresses agree":
    python?"QA automation · use Python to reproduce input errors":has("Excel")?"Operations reporting · reconcile spreadsheet records":
    "Operations support · try sorting and verifying records before choosing a specialization";
  const paths=[alternative,...hunter.searches.slice(0,2),...(goal.unsure?["Try QA support · document a repeatable form error and compare this task with record checking."]:[])];
  const project="entities" in profile?profile.entities.find(e=>e.kind==="Projects"&&e.review==="approved"&&e.method!=="inferred"):undefined;
  const projectName=project?.kind==="Projects"?project.details.name:undefined;
  const task=goal.minutes<10?"Write a single example input and expected result for "+(geo?"a bad coordinate":python?"a duplicate ID":"a missing delivery date"):
    geo?"Mark three public stops on a map and label one coordinate error":
    python?"Write a Python check for duplicate IDs in five fictional rows. Save the expected output":
    "Make a five-row fictional order sheet. Flag one duplicate and one missing delivery date";
  const first=eligible[0], gap=gaps[0];
  const why=gap?gap.skill+" is required in "+gap.sources.length+" of "+sample.length+" sampled listings.":"Keep the example verifiable even when the sample is small.";
  const search=goal.interests||first?.title||alternative.split(" · ")[0]!;
  const location=Object.values(profile.preferences).flatMap(p=>p.cities??[]).join(", ")||markets.join(" / ");
  const context=[location,goal.goal==="Explore"?"":goal.goal,goal.schedule==="Unknown"?person.availability:goal.schedule,goal.start].filter(Boolean).join(" · ");
  const source=first?first.company+" · "+first.title:"No suitable vacancy confirmed in this collection";
  const quick=goal.immediate;
  const example=first?.matches.find(a=>a.records.some(r=>!r.inference&&["Employment","Project","Confirmed GitHub"].includes(r.kind)));
  const documented=example?.records.find(r=>!r.inference&&["Employment","Project","Confirmed GitHub"].includes(r.kind));
  const actions=[
    [quick?"Find one open "+search+" listing with a compatible start date. Save its deadline":
      first?"Check "+first.company+"’s posting and write down one unresolved condition":"Save one local "+search+" listing and note its hours",[source,context].filter(Boolean).join(" · ")],
    [quick?"Write a two-line introduction with your available hours and one verified example":task,
      quick?"Make your start date clear before investing in a long application":geo?"Shows spatial accuracy":python?"Produces a reproducible testing example":"Shows careful record handling without requiring code"],
    [gap&&gap.status==="Explicitly missing"?"Find a listing where "+gap.skill+" is optional. Record one alternative requirement":gap?"Check your records for "+gap.skill+". Write one example with an outcome or mark it untried":"Write one example of a problem you solved in class or at work",why],
    [quick?"Compare two openings by start date, pay period and commute. Keep the feasible one":
      projectName?"Add one failing input and its expected result to "+projectName:"Save a before-and-after screenshot of your sample with a caption",
      quick?"Avoid spending time on incompatible shifts":projectName?"Make "+projectName+" verifiable":"Give a reviewer something concrete to inspect"],
    [documented&&example?"Draft a line about "+example.skill+" in "+documented.record+". Include a verifiable result":"Draft two resume lines tied to "+search+". Remove any unsupported tools",source],
    [quick?"Record any reply or follow-up date for the first opening":"Check eligibility and proofread a draft against one listing. Record the next step",questions[0]??"Check before sharing anything"],
    ["Review replies and missing evidence. Keep one search term and try one alternative",alternative]
  ] as const;
  const days=actions.map(([action,reason],i)=>{
    const id=createHash("sha256").update(action).digest("hex").slice(0,16);
    const minutes=Math.min(goal.minutes,[15,35,15,25,20,20,10][i]!);
    return {id,action,reason,minutes,status:goal.progress[id]??"Open"};
  });
  const compact=(m:typeof ranked[number])=>({requirementsKey:createHash("sha256").update(JSON.stringify(m.signals)).digest("hex"),id:m.id,title:m.title,company:m.company,location:m.location,decision:m.decision,
    evidence:m.matches.map(a=>a.skill+" · "+a.records[0]?.record),missing:m.missingRequired,questions:m.questions});
  return {goal,days,strengths,paths,frequency,questions,companies,markets,total:jobs.length,sample:sample.length,
    unknownContracts:goal.goal==="Full-time"?sample.filter(m=>!m.fullTime).length:0,
    coverage:!jobs.length?"No jobs collected. This is a coverage gap.":sample.length<5?"Limited employer coverage. These examples cannot establish market demand.":"Only the selected local sample is counted.",
    opportunities:eligible.slice(0,5).map(compact),aspirations:prepare.slice(0,3).map(compact),
    excluded:ranked.filter(m=>m.decision==="SKIP").length,
    uncertain:Array.from(person.uncertain,([skill,status])=>({skill,status})).filter(s=>!person.evidence.has(s.skill))};
}
export type Plan=ReturnType<typeof plan>;
