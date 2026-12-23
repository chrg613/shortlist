import { candidate, type Profile } from "../matching/rank.js";
import { domain, type Company } from "./directory.js";

const paths = [
  ["GIS,Mapping", "Geospatial software", "Earth observation", "Map public points and compare lookup times across two zoom levels."],
  ["3D Gaussian Splatting,Computer vision,3D reconstruction,Computer graphics,3D graphics,OpenCV", "Spatial computing", "3D graphics,3D reconstruction,Simulation,Robotics,Earth observation,Design", "Compare reconstruction quality and latency on two openly licensed sample scenes."],
  ["Backend,API,Django,FastAPI,PostgreSQL,MongoDB,SQL", "Developer tools", "Backend,API,Testing,Developer tools,Cloud,Search,Observability,Business software", "Publish a small local API with a repeatable load test and a latency chart."],
  ["PyTorch,Machine learning,Deep learning,LLM,CUDA", "AI systems", "AI infrastructure,Machine learning,LLM", "Compare inference latency on a small public dataset using an existing model."],
  ["Distributed systems,Networking,Docker,Kubernetes", "Cloud services", "Data infrastructure,Networking,Cloud,Observability", "Document recovery from a simulated outage in a local test service."],
] as const;
const uniq = (values:string[])=>[...new Set(values)];
const day = 86400000;
export function explore(companies:Company[],profile:Profile|null,now=Date.now()) {
  const person = profile ? candidate(profile) : null;
  const capabilities = Array.from(person?.evidence ?? []).flatMap(([skill,proofs])=>proofs.map(proof=>({
    skill, ...proof, demonstrated:!proof.inference && !["Declared","Coursework"].includes(proof.kind)
  })));
  const directions = paths.flatMap(([terms,industry,related,demo])=>{
    const work = capabilities.filter(p=>p.demonstrated && terms.split(",").includes(p.skill));
    return work.length ? [{industry,work,related:related.split(","),demo}] : [];
  });
  const markets = Object.entries(profile?.preferences??{}).filter(([,p])=>p.interested!==false)
    .sort(([,a],[,b])=>(a.priority??250)-(b.priority??250));
  const places = markets.map(([code,p])=>p.cities?.length?code+" ("+p.cities.join(", ")+")":code);
  if(profile?.worldwideRemote) places.push("remote eligibility to check");
  const searches = directions.map(d=>d.work[0]!.skill+" · "+d.industry+" · "+(places.join(", ")||"location open")+" · internship or junior engineering");
  const items = companies.map(c=>{
    const id = domain(c.website);
    const age = (now-Date.parse(c.observed))/day;
    const fresh = age>=0 && age<=90;
    const trusted = fresh && c.verified;
    const signals = c.signals.map(s=>{
      const elapsed = (now-Date.parse(s.observed))/day;
      const current = elapsed>=0 && now<Date.parse(s.expires);
      const hiring = trusted && current && elapsed<=14 && s.confidence==="Official" && ["Vacancy","Hiring"].includes(s.type);
      return {...s,current,hiring,elapsed};
    });
    const active = signals.some(s=>s.hiring);
    const localSignals = signals.filter(s=>s.hiring && (!markets.length || !s.countries?.length || s.countries.some(code=>markets.some(([m])=>m===code))));
    const intake = localSignals.some(s=>s.level==="Internship"||s.level==="Graduate");
    const early = intake || signals.some(s=>s.current && s.confidence==="Official" && s.type==="Internship");
    const tags = uniq([...c.domains,...c.technologies]);
    const direct = capabilities.filter(p=>tags.includes(p.skill));
    const work = direct.filter(p=>p.demonstrated);
    const adjacent = directions.filter(d=>d.related.some(t=>tags.includes(t) && !work.some(w=>w.skill===t)) || d.industry===c.industry);
    const related = adjacent.flatMap(d=>d.work);
    const projects = uniq([...work,...related].filter(p=>["Project","Confirmed GitHub"].includes(p.kind)).map(p=>p.record));
    const index = markets.findIndex(([code])=>c.countries.includes(code));
    const pref = markets[index];
    const excluded = c.countries.length>0 && c.countries.every(code=>profile?.preferences[code]?.interested===false);
    const authorized = pref?.[1].authorization==="authorized";
    const sponsor = pref?.[1].sponsorship || pref?.[1].authorization==="sponsorship";
    const marketNotes = markets.filter(([code])=>c.countries.includes(code)).map(([code,p])=>code+" · "+(p.sponsorship||p.authorization==="sponsorship"?"check sponsorship":p.authorization==="authorized"?"authorization reported":p.authorization==="unauthorized"?"authorization needed":"verify work rights"));
    const location = pref ? marketNotes.join(" / ")
      : excluded?"Outside selected preferences":profile?.worldwideRemote?"Check remote eligibility":"No target location confirmed";
    const skills = uniq(work.map(p=>p.skill));
    const reasons = [
      skills.length ? "Demonstrated · "+skills.join(", ") : "",
      ...adjacent.map(d=>"Transferable · "+d.work[0]!.skill+" → "+(d.related.find(t=>tags.includes(t)&&!work.some(w=>w.skill===t))??d.industry)),
      ...direct.filter(p=>!p.demonstrated).map(p=>(p.inference?"Inferred":p.kind)+" · "+p.skill),
    ].filter(Boolean);
    const relevance = Math.min(4,skills.length)*5 + Math.min(2,projects.length)*3 + Math.min(2,adjacent.length)*3
      + Math.min(3,direct.filter(p=>!p.demonstrated).length);
    const hiringPoints = Math.max(0,...localSignals.map(s=>s.level==="Experienced"?1:(s.type==="Vacancy"?5:3)+(s.elapsed<7?2:0)));
    const score = relevance + hiringPoints + (intake ? 11 : early && trusted ? 4:0) + (trusted?2:0) + (trusted && c.careers?1:0)
      + (excluded?-25:pref?Math.max(2,6-index)+(authorized&&!sponsor?2:0)-(pref[1].authorization==="unauthorized"?3:0):0);
    const example = work.find(w=>w.kind==="Project")??work[0]??related[0];
    const topic = example?.skill==="API"?"APIs":example?.skill==="Backend"?"backend development":
      example && ["Computer vision","Machine learning","Mapping","Deep learning"].includes(example.skill)?example.skill.toLowerCase():example?.skill;
    const contribution = !example ? "I would like to learn more about your engineering work."
      : example.kind==="Employment" ? "My experience includes "+topic+" ("+example.record+")."
      : "My project "+example.record+" involved "+topic+".";
    const uncertainties = [location,...(active&&!localSignals.length?["The hiring evidence is outside the selected countries."]:[]),
      ...(localSignals.some(s=>s.level==="Experienced")?["The observed role calls for experience. Look for a separate early-career intake."]:[]),active?"Confirm the listing is still open and check seniority.":"Vacancy status unknown.",
      early?"Verify intake dates and student eligibility.":"Internship availability unknown.",
      "Office locations do not guarantee local hiring or international remote work.",
      ...(!trusted?["Verify the company and channel before contact."]:[])];
    const approach = !trusted || !c.careers ? "Verify an official recruiting channel before sharing anything."
      : early?"Check the internship page for current dates and eligibility. Match one project to the stated work before applying."
      : active?"Check the official role requirements first. Follow the published process if eligible."
      :"Check the careers page for an early-career route. Only introduce yourself if inquiries are invited.";
    const demo = directions.find(d=>example && d.work.includes(example))?.demo ?? adjacent[0]?.demo ?? "Write a short reproducible walkthrough of a relevant project using public data.";
    const intro = "Hello "+c.name+" team,\n\nI’m interested in "+c.name+"’s work in "+c.industry.replace(/^[A-Z](?=[a-z])/,s=>s.toLowerCase())+". "+contribution+
      (example?" I could "+demo[0]!.toLowerCase()+demo.slice(1):"")+
      (intake?" Would this kind of work sample be useful alongside an internship application?":" Is there a public route for internship or junior engineering inquiries?")+"\n\nThank you.";

    const evidence = uniq([...direct,...related].map(p=>p.skill+" · "+p.kind+" · "+p.record+(p.inference?" · inferred from "+p.inference:"")));
    const brief = [c.name+" — "+c.focus,contribution,...reasons,...evidence,approach,"Portfolio idea — "+demo,...uncertainties,
      ...signals.map(s=>s.type+" · "+s.excerpt+" ("+s.observed.slice(0,10)+(s.current?"":", expired")+")"),...uniq([...c.sources,...signals.map(s=>s.source)]),intro].join("\n\n");
    return {...c,id,fresh,signals,active,early,intake,projects,reasons:uniq(reasons),score,location,approach,uncertainties,demo,intro,brief,evidence,
      worth:!!example && !excluded && trusted && (work.length>0 || (index>=0 && (early || active || projects.length>0))),contribution};
  }).sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name));
  return {searches,items,capabilities};
}
export type Lead = ReturnType<typeof explore>["items"][number];
