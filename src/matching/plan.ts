import {deadline,actionId,scheduleActions,type Action} from "./actions.js";
import {progression} from "./progression.js";
import {createHash} from "node:crypto";
import {candidate,rank,type Profile} from "./rank.js";
import {explore} from "../hunter/rank.js";
import type {Company} from "../hunter/directory.js";
import type {Posting} from "./requirements.js";
export type Career=NonNullable<Profile["career"]>;
export const defaults:Career={interests:"",goal:"Explore",schedule:"Unknown",level:"Unsure",start:"",minutes:30,immediate:false,unsure:true,progress:{}};

export function plan(profile:Profile,jobs:Posting[],directory:Company[],now=new Date()){
  const goal=profile.career??defaults;
  const person=candidate(profile);
  const closing=new Map<number,string>();
  const date=now.toISOString().slice(0,10);
  const ranked=rank(profile,jobs.filter(j=>{
    const due=deadline(j);
    if(due)closing.set(j.id,due);
    return !due||due>=date;
  }));
  const eligible=ranked.filter(m=>["RECOMMENDED","NEEDS_REVIEW"].includes(m.decision));
  const prepare=ranked.filter(m=>m.decision==="PREPARE_FOR");
  const interests=goal.interests.toLowerCase().split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
  const markets=Object.entries(profile.preferences).filter(([,p])=>p.interested!==false).map(([k])=>k);
  const sample=ranked.filter(m=>!["SKIP","BLOCK","ALREADY_APPLIED"].includes(m.decision)
    &&(!markets.length||markets.some(c=>m.countries.includes(c)))
    &&(goal.goal==="Explore"?eligible.includes(m)||prepare.includes(m)||(!person.evidence.size&&(m.intern||m.grad)):goal.goal==="Internship"?m.intern:goal.goal==="Graduate"?m.grad:!m.intern&&!m.explanations.includes("Outside selected career goal"))
    &&!m.questions.includes("Verify worksite before proceeding")
    &&(!interests.length||interests.some(t=>m.title.toLowerCase().includes(t)||m.signals.some(s=>s.kind==="skill"&&s.value.toLowerCase()===t))));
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
    const status=proof.some(p=>!p.inference&&["Project","Employment"].includes(p.kind))?"Demonstrated":proof.some(p=>!p.inference&&p.kind==="Confirmed GitHub")?"User-confirmed":
      person.uncertain.get(skill)==="negated"?"Explicitly missing":proof.length?"Practical evidence needed":"Not documented";
    return {skill,sources,status};
  }).sort((a,b)=>b.sources.length-a.sources.length);
  const {strengths,paths,task,reason,title,identity,opening:development}=progression(person,goal,counts);
  const gaps=frequency.filter(f=>!["Demonstrated","User-confirmed"].includes(f.status));
  const questions=[...new Set([...(!markets.length?["Where could you work? Set countries and cities in Profile."]:[]),
    ...(!goal.start&&!person.availability?["When could you start?"]:[]),...(goal.schedule==="Unknown"?["Which days and hours are available?"]:[]),
    ...[...eligible,...prepare].slice(0,2).flatMap(m=>m.questions)])];
  const hunter=explore(directory,profile);
  const leads=hunter.items.filter(c=>c.verified&&c.fresh&&!c.countries.every(code=>profile.preferences[code]?.interested===false)&&(!markets.length||c.countries.some(k=>markets.includes(k)))&&
    !markets.some(code=>profile.preferences[code]?.relocation===false&&profile.preferences[code]?.cities?.length&&!profile.preferences[code]?.cities?.some(city=>c.locations.some(l=>l.toLowerCase().includes(city.toLowerCase())))));
  const companies=leads.filter(c=>c.worth||c.early||c.technologies.some(t=>person.evidence.has(t))).slice(0,3)
    .map(c=>({name:c.name,reason:c.evidence[0]??(c.early?"Early-career channel · ":"")+c.focus}));
  const alternative=paths[1]!;
  const opportunities=sample.filter(m=>eligible.includes(m));
  const byId=new Map(jobs.map(j=>[j.id,j]));
  const scope=(m:typeof ranked[number])=>{
    const j=byId.get(m.id)!;
    return JSON.stringify([j.provider,j.board,j.company,j.externalId||j.id]);
  };
  const pending=opportunities.filter(m=>!goal.progress[actionId("check:"+scope(m))]);
  const urgent=pending.filter(m=>closing.has(m.id)&&Date.parse(closing.get(m.id)!)-Date.parse(date)<=7*86400000).sort((a,b)=>closing.get(a.id)!.localeCompare(closing.get(b.id)!))[0];
  const first=urgent??pending[0]??opportunities[0];
  const gap=gaps.find(g=>!goal.progress[actionId("gap:"+g.skill)])??gaps[0];
  const location=Object.values(profile.preferences).filter(p=>p.interested!==false).flatMap(p=>p.cities??[]).join(", ")||markets.join(" / ");
  const context=[location,goal.goal==="Explore"?"":goal.goal,goal.schedule==="Unknown"?person.availability:goal.schedule,goal.start].filter(Boolean).join(" · ");
  const quick=goal.immediate;
  const search=goal.interests||title;
  const focus=identity;
  const actions:Action[]=[];
  function add(key:string,action:string,reason:string,minutes=15){
    actions.push({key,action,reason,minutes});
  }
  const example=first?.matches.find(a=>a.records.some(r=>!r.inference&&["Employment","Project","Confirmed GitHub"].includes(r.kind)));
  const opening=first?first.company+" · "+first.title:"";
  if(first){
    const due=closing.get(first.id);
    const condition=first.questions[0]??first.missingRequired[0]??"Verify that applications are still open";
    add("check:"+scope(first),"Check "+opening+" — "+condition+". Record the answer and deadline.",
      [due?"Listing gives "+due+" as the deadline. Confirm the time zone before applying.":"Highest ranked remaining fit for your goal.",
      example?"Supported by "+example.skill:"Check eligibility before spending more time",context].filter(Boolean).join(" "));
  }else if(quick){
    add("urgent:"+search+context,"Shortlist one "+search+" opening with compatible hours and record its deadline.",
      "You need work now. Check start date, pay and commute first. "+context);
  }else{
    add("scope:"+focus,development,
      [reason,context,"No suitable posting in this sample. Build evidence you can reuse."].filter(Boolean).join(" · "),10);
  }
  if(quick)add("intro:"+search+context,"Write a two-line introduction with your available hours and one verified example",
    "Make your start date clear for "+(opening||search)+". "+context,10);
  else add("develop:"+focus,task,reason,35);
  if(gap)add("gap:"+gap.skill,gap.status==="Explicitly missing"?"Find one alternative role where "+gap.skill+" is optional":
    "Check your records for "+gap.skill+". Write one example with an outcome or mark it untried.",
    gap.sources[0]+" requires "+gap.skill+". "+gap.status+".");
  else if(quick)add("hours:"+context,"Record your earliest start and two workable shift windows.","Filter out unsuitable schedules. "+context);
  else add("test:"+focus,"List two failure cases for "+title+" and define the expected outcome for each.",reason);
  if(quick)add("compare:"+search+context,"Compare two openings by start date, pay period and commute. Keep the feasible one.","Avoid spending time on incompatible shifts.");
  else add("measure:"+focus,"Record a baseline and one result for the "+title+" example. Save a reproducible test case.",reason,25);
  add("proof:"+(first?scope(first):focus),example?"Draft one "+example.skill+" evidence line for "+opening+". Include a verifiable result.":
    "Write two resume lines tied to "+search+". Remove unsupported tools.",opening||reason,20);
  if(first)add("review:"+scope(first),"Compare your draft with "+opening+" and mark one unresolved condition.",first.questions[0]??"Confirm requirements before sharing.",20);
  else if(quick)add("follow:"+search+context,"Set a follow-up date for one lead or record why you ruled it out.","Track replies without assuming a submission.");
  else add("reproduce:"+focus,"Write three steps for someone else to reproduce your "+title+" result.","Make the evidence independently checkable.",20);
  add("review-path:"+focus,"Compare two directions and keep one next step with a measurable outcome.",alternative,10);
  const {days,today}=scheduleActions(actions,goal);
  const compact=(m:typeof ranked[number])=>({requirementsKey:createHash("sha256").update(JSON.stringify(m.signals)).digest("hex"),id:m.id,title:m.title,company:m.company,location:m.location,decision:m.decision,
    evidence:m.matches.map(a=>a.skill+" · "+a.records[0]?.record),missing:m.missingRequired,questions:m.questions});
  return {goal,days,today,strengths,paths,frequency,questions,companies,markets,total:jobs.length,sample:sample.length,
    unknownContracts:goal.goal==="Full-time"?sample.filter(m=>!m.fullTime).length:0,
    coverage:!jobs.length?"No jobs collected. This is a coverage gap.":sample.length<5?"Limited employer coverage. These examples cannot establish market demand.":"Only the selected employer sample is counted.",
    opportunities:opportunities.slice(0,5).map(compact),aspirations:sample.filter(m=>prepare.includes(m)).slice(0,3).map(compact),
    excluded:ranked.filter(m=>m.decision==="SKIP").length,
    repositorySignals:[...person.repositorySignals].filter(skill=>!person.evidence.has(skill)),
    uncertain:Array.from(person.uncertain,([skill,status])=>({skill,status})).filter(s=>!person.evidence.has(s.skill))};
}
export type Plan=ReturnType<typeof plan>;
