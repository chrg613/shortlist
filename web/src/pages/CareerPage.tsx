import {useState,useEffect,useRef} from "react";
import {Link} from "react-router-dom";
import {ArrowUpRight,CalendarDays,CheckCircle2,Compass} from "lucide-react";
import type {Career,Plan} from "../../../src/matching/plan";
import type {Analysis} from "../../../src/analysis/service";
import {DiscoveryDetailsDrawer} from "../features/discovery/DiscoveryDetailsDrawer";

type Snapshot=Plan & {revision:string};
type PlanResponse=Snapshot|{revision:null;goal:Career};
const card="rounded-2xl border border-border bg-white p-5 space-y-3 min-w-0";
const field="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm";
const button="rounded-lg px-4 py-2 bg-blue-700 text-white font-medium disabled:opacity-50";
const link="text-blue-700 hover:underline font-medium";
const path="/api/profile/plan";
async function load():Promise<PlanResponse>{
  const response=await fetch(path,{cache:"no-store"});
  if(!response.ok)throw Error();
  return response.json();
}
function GoalForm({goal,save}:{goal:Career;save:(g:Career)=>void}){
  const options={goal:["Explore","Internship","Graduate","Full-time"],level:["Unsure","No experience","Beginner","Experienced"],schedule:["Unknown","Full-time","Part-time only","Weekends only"]};
  return <form className="mt-4 grid gap-4 sm:grid-cols-3" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    save({...goal,...Object.fromEntries(data),minutes:Number(data.get("minutes")),immediate:data.has("immediate"),unsure:data.has("unsure")});
  }}>
    <label className="sm:col-span-3">Roles or interests, separated by commas<input name="interests" maxLength={200} className={field} defaultValue={goal.interests} placeholder="Backend, mapping, data analyst"/></label>
    {(["goal","level","schedule"] as const).map((key,i)=><label key={key}>{["Goal","Experience","Availability"][i]}<select className={field} name={key} defaultValue={goal[key]}>{options[key].map(v=><option key={v}>{v}</option>)}</select></label>)}
    <label>Earliest start<input className={field} type="month" name="start" defaultValue={goal.start}/></label>
    <label>Minutes per day<input className={field} type="number" name="minutes" min={5} max={480} defaultValue={goal.minutes} required/></label>
    <div className="space-y-2"><label className="block"><input type="checkbox" name="immediate" defaultChecked={goal.immediate}/> I need work now</label>
      <label><input type="checkbox" name="unsure" defaultChecked={goal.unsure}/> Unsure about direction</label></div>
    <button className={button}>Save goal</button>
  </form>;
}
function Interpret({p,model}:{p:Snapshot;model:string}){
  const [message,set]=useState("");
  const cache=useRef(new Map<string,string>());
  const job=p.opportunities[0]??p.aspirations[0];
  if(!job)return null;
  return <div><button className={link} disabled={message==="Checking…"} onClick={async()=>{
    const key=JSON.stringify([p.revision,job.id,job.requirementsKey,model]);
    const cached=cache.current.get(key);
    if(cached){set(cached);return;}
    if(!confirm("Send only skill and requirement terms from the public posting to Gemini? Your profile is excluded from this request."))return;
    set("Checking…");
    try{
      const response=await fetch("/api/analysis/job",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:job.id,confirm:true,career:true})});
      if(!response.ok)throw Error();
      const result:Analysis=await response.json();
      if(!["validated","cached"].includes(result.status))throw Error();
      const claim=result.claims.find(c=>c.category==="requirement"&&["required","preferred"].includes(c.strength));
      if(!claim)throw Error();
      const proof=p.strengths.find(s=>!s.inference&&s.skill.toLowerCase()===claim.value.toLowerCase());
      const suggestion=model+" · "+result.status+" · "+job.company+" · “"+claim.quote+"” — "+(proof?"Check whether "+proof.source+" demonstrates this requirement.":"Find a verified example before claiming this requirement.");
      cache.current.set(key,suggestion);
      set(suggestion);
    }catch{set("No validated AI suggestion. Your existing plan is unchanged.");}
  }}>Interpret one public listing with Gemini</button><p role="status">{message}</p></div>;
}
export function CareerPage(){
  const [p,set]=useState<PlanResponse>();
  const [busy,wait]=useState(false);
  const [error,show]=useState("");
  const [edit,toggle]=useState(false);
  const [selected,select]=useState<number>();
  const [model,setModel]=useState("");
  useEffect(()=>{
    void load().then(set).catch(()=>show("Could not load your plan. Check the career service."));
    void fetch("/api/analysis/status").then(r=>r.json()).then(a=>{if(a.careerEnabled)setModel(a.model)}).catch(()=>setModel(""));
  },[]);
  if(!p)return <p role="status">{error||"Comparing approved evidence and openings…"}</p>;
  const {goal}=p;
  const save=async(career:Career)=>{
    wait(true);show("");
    try{
      const response=await fetch(path,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({career,revision:p.revision})});
      if(!response.ok)throw Error();
      set(await load());toggle(false);
    }catch{show("Could not save. Check the fields or reload if your profile changed.");}
    finally{wait(false);}
  };
  if(p.revision===null)return <div className="mx-auto max-w-6xl space-y-5">
    <h1 className="text-2xl font-semibold tracking-tight">Career Plan</h1>
    <section className={card}>
      <h2 className="text-lg font-semibold">Start your plan</h2>
      <p>Save your skills, projects or experience to get personal recommendations. You can also start with a goal alone.</p>
      <Link className={link} to="/profile">Set up my profile</Link>
      <button className={link+" ml-4"} onClick={()=>toggle(!edit)}>{edit?"Cancel":"Edit goal"}</button>
      {error&&<p role="alert">{error}</p>}
      {edit&&<fieldset disabled={busy}><GoalForm goal={goal} save={save}/></fieldset>}
    </section>
  </div>;

  const {days}=p;
  const done=days.filter(d=>d.status==="Done").length;
  const next=p.today;
  return <div className="mx-auto max-w-6xl space-y-5 break-words text-sm leading-relaxed">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold tracking-tight">Career Plan</h1>
      <Link className={link} to="/profile">Profile & location preferences ↗</Link></header>
    {error&&<p role="alert">{error}</p>}
    <div className={card}><div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-xs font-medium uppercase tracking-wider text-slate-500">Current goal</p>
        <h2 className="text-lg font-semibold">{goal.goal} · {goal.interests|| (goal.unsure?"Find my direction":"Open to roles")}</h2>
        <p>{p.markets.join(", ")||"Location open"} · {goal.minutes} min/day {goal.immediate?" · Need work now":""} {goal.start&&" · From "+goal.start}</p></div>
      <button className={link} onClick={()=>toggle(!edit)}>{edit?"Cancel":"Edit goal"}</button></div>
      {edit&&<fieldset disabled={busy}><GoalForm goal={goal} save={save}/></fieldset>}
    </div>
    <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
      <div className="min-w-0 space-y-5">
        <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5 text-blue-950">
          <h2 className="flex items-center gap-2 font-semibold"><CalendarDays size={17}/> Today’s action</h2>
          <p className="my-2 text-lg font-medium">{next?.action??"All current actions reviewed. Update your goal or add evidence to plan the next step."}</p>
          {next&&<><p>{next.minutes} min · {next.reason}</p>
            <button disabled={busy||edit} className={link+" mt-3"} onClick={()=>void save({...goal,progress:{...goal.progress,[next.id]:"Done"}})}>Mark today’s action done</button></>}
        </section>
        <section className={card}><h2 className="flex justify-between font-semibold">Seven-day plan <span className="font-normal text-slate-500">{done} of 7 completed</span></h2>
          {days.map((d,i)=><div key={d.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-3">
            <div className="min-w-44 flex-1"><p className="flex items-center gap-1 text-xs text-slate-500">{d.status==="Done"&&<CheckCircle2 size={14}/>}Day {i+1} · {d.minutes} min</p>
              <p className="font-medium">{d.action}</p><p className="text-xs text-slate-600">{d.reason}</p></div>
            <select aria-label={"Day "+(i+1)+" status"} disabled={busy||edit} value={d.status} className="rounded-lg border border-border p-1 text-xs" onChange={e=>{
              const progress={...goal.progress};
              if(e.target.value==="Open")delete progress[d.id];else progress[d.id]=e.target.value as Career["progress"][string];
              void save({...goal,progress});
            }}>{["Open","Done","Unsuitable","Irrelevant"].map(v=><option key={v}>{v}</option>)}</select>
          </div>)}
        </section>
      </div>
      <div className="min-w-0 space-y-5">
        <section className={card}><h2 className="font-semibold">Your skill evidence</h2>
          {!p.strengths.length&&<p>Start with a class exercise or a task you helped someone finish. Add it manually in Profile. No resume or GitHub account needed.</p>}
          <div className="flex flex-wrap gap-2">{p.strengths.map(s=><span key={s.skill} className="rounded-md bg-slate-100 px-2 py-1 text-xs">{s.skill} · {s.context}</span>)}</div>
          {!!p.strengths.length&&<details><summary className={link}>View evidence and transferable skills</summary>{p.strengths.map(s=><p key={s.skill}>{s.skill} — {s.source} {s.inference&&" · "+s.inference}</p>)}</details>}
        </section>
        {!!p.repositorySignals.length&&<details className={card}><summary className={link}>Unconfirmed repository technologies</summary>
          <p>{p.repositorySignals.join(", ")}</p><p>These describe a repository, not your contributions or weaknesses. Confirm tools you used in Profile.</p></details>}
        <section className={card}><h2 className="font-semibold">Employer requirements and evidence gaps</h2>
          <p>Required skills in {p.sample} relevant postings out of {p.total} collected. {p.coverage} {p.unknownContracts>0&&p.unknownContracts+" have unknown contract hours."}</p>
          {p.frequency.slice(0,6).map(f=><details key={f.skill}><summary className="cursor-pointer">{f.skill} · {f.sources.length}/{p.sample} · {f.status}</summary>{f.sources.map(s=><p key={s}>{s}</p>)}</details>)}
          {p.uncertain.map(u=><p key={u.skill}>{u.skill} · {u.status}</p>)}
          <details><summary className={link}>Eligibility and questions to resolve</summary>{p.questions.map(q=><p key={q}>{q}</p>)}</details>
        </section>
        <section className={card}><h2 className="font-semibold">Opportunities worth pursuing</h2>
          {!p.opportunities.length&&<p>No suitable openings confirmed. Try the directions below or check new postings. {p.excluded} excluded.</p>}
          {[...p.opportunities.slice(0,3),...p.aspirations.slice(0,2)].map(j=><div key={j.id}>
            <button className={link+" text-left"} onClick={()=>select(j.id)}>{j.company} · {j.title} <ArrowUpRight className="inline" size={14}/></button>
            <p>{j.location} · {j.decision==="PREPARE_FOR"?"Aspirational":j.decision==="NEEDS_REVIEW"?"Verify eligibility":"Potential fit"}</p>
            <details><summary>Why this role?</summary>{[...j.evidence,...j.missing.map(s=>"Needs evidence · "+s),...j.questions].map(s=><p key={s}>{s}</p>)}</details></div>)}
          {model&&<Interpret key={p.revision} p={p} model={model}/>}
        </section>
        <section className={card}><h2 className="flex gap-2 font-semibold"><Compass size={18}/>Career directions and evidence</h2>
          {p.paths.map(s=><p key={s}>{s}</p>)}{p.companies.map(c=><p key={c.name}>Explore {c.name} · {c.reason}</p>)}
          <Link className={link} to="/explore">Explore companies · openings unconfirmed ↗</Link>
        </section>
      </div>
    </div>
    {selected!==undefined&&<DiscoveryDetailsDrawer postingId={selected} onClose={()=>select(undefined)}/>}
  </div>;
}
