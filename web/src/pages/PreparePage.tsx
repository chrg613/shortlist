import {useState,useEffect} from "react";
import {Link,useNavigate,useParams} from "react-router-dom";
import type {Detail,Summary} from "../../../src/preparation/routes";
import type {Content} from "../../../src/preparation/generate";
import {compose,checks,reusable,type Status} from "../../../src/preparation/shared";
import {ArrowLeft,Download,FileText} from "lucide-react";

const button="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-medium hover:bg-blue-50";
const primary="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50";
const input="min-w-0 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm";
const card="space-y-3 rounded-xl border border-border bg-white p-4 text-sm";
const path="/api/preparation";
async function api<T>(suffix="",body?:unknown,method="POST"):Promise<T>{
  const res=await fetch(path+suffix,{cache:"no-store",redirect:"error",...(body===undefined?{}:{method,body:JSON.stringify(body),headers:{"Content-Type":"application/json"}})});
  const result=await res.json();
  if(!res.ok)throw Error(result.error?.message??"Action unavailable");
  return result as T;
}
type List={items:Pick<Summary,"id"|"company"|"role"|"kind"|"status"|"submitted"|"date">[];applied:number[]};
export function useTracking(){
  const [data,set]=useState<List>();
  useEffect(()=>{void api<List>().then(set).catch(()=>set(undefined))},[]);
  return data;
}
export function Prepare({job,company,base}:{job?:number;company?:string;base?:boolean}){
  const navigate=useNavigate();
  const [error,set]=useState("");
  return <span className="inline-flex flex-wrap items-center gap-2"><button type="button" className={primary} onClick={async()=>{
    try{
      const result=await api<{id:string}>("",base?{kind:"base"}:company?{kind:"company",domain:company}:{kind:"job",id:job});
      navigate("/prepare/"+result.id);
    }catch{set("Could not prepare. Check the service and source.")}
  }}><FileText size={14}/>{base?"Base resume":company?"Prepare Application · outreach":"Prepare Application"}</button>{error}</span>;
}
export function PrivateApplications(){
  const data=useTracking();
  const nav=useNavigate();
  const [msg,set]=useState("");
  return <section className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Private drafts & outreach</h2><Prepare base/></div>
    <details><summary className="cursor-pointer text-blue-700">Record an outside application</summary>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
        e.preventDefault();
        const f=new FormData(e.currentTarget);
        if(!f.get("submitted"))f.delete("submitted");
        if(f.has("submitted")&&!confirm("Confirm you already submitted this application outside Shortlist."))return;
        try{const r=await api<{id:string;existing:boolean}>("",{kind:"manual",...Object.fromEntries(f)});
          if(r.existing)set("Existing record found. Open it below to update its status.");
          else nav("/prepare/"+r.id);
        }catch(err){set(String(err))}
      }}>
        {["company","role","location","requisition","listing","submitted"].map((key,i)=><label key={key}>{["Employer","Role","Location","Requisition ID","Clean HTTPS listing URL","Already submitted on (blank for draft)"][i]}
          <input name={key} className={input} required={i<2} type={i===5?"date":i===4?"url":"text"}/></label>)}
        <button className={primary}>Create private record</button><p role="status">{msg}</p>
      </form>
    </details>
    {!data?.items.length&&<p className="text-slate-500">Prepare a role from Discovery or start an introduction in Explore Companies.</p>}
    {data?.items.map(i=><Link className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 hover:text-blue-700" key={i.id} to={"/prepare/"+i.id}>
      <span className="min-w-0 break-words">{i.company} · {i.role} {i.kind==="company"?"(outreach)":""}</span>
      <span className="text-xs font-medium text-blue-800">{i.status} · {i.submitted??i.date.slice(0,10)}</span></Link>)}
  </section>;
}
function Preview({text}:{text:string}){
  return <div className="min-w-0 space-y-1 break-words rounded-lg border border-border bg-white p-5 font-sans text-xs leading-relaxed shadow-sm">
    {text.split("\n").map((s,i)=><p key={i} className={!i?"text-xl font-semibold":/^(EDUCATION|TECHNICAL SKILLS|PROJECTS|EXPERIENCE|LANGUAGES|ACHIEVEMENTS|AVAILABILITY)$/.test(s)?"mt-4 border-b border-blue-200 pb-1 font-semibold tracking-wide text-blue-900":""}>{s}</p>)}
  </div>;
}
function Builder({pack,put}:{pack:Detail;put:(text:string)=>void}){
  const [rows,set]=useState(()=>pack.generated.ordered.map(b=>({...b,include:true})));
  return <details className="rounded-lg bg-slate-50 p-3">
    <summary className="cursor-pointer font-medium">Select projects, skills and experience bullets</summary>
    <p className="my-2 text-xs">Start from generated evidence. Applying replaces the resume editor only.</p>
    {rows.map((row,i)=>["Projects","Technical skills"].includes(row.section)||row.text.startsWith("• ")?<div key={i} className="flex items-center justify-between gap-2 py-1">
      <label className="min-w-0 break-words"><input type="checkbox" checked={row.include} onChange={()=>set(rows.map((b,k)=>k===i?{...b,include:!b.include}:b))}/> {row.text.split("\n")[0]}</label>
      {row.section!=="Experience"&&rows[i-1]?.section===row.section&&<button className={button} onClick={()=>{const a=[...rows];a.splice(i,1);a.splice(i-1,0,row);set(a)}}>Up</button>}
    </div>:null)}
    <button className={button} onClick={()=>{if(confirm("Replace the resume editor with this selection?"))put(compose(rows.filter(b=>b.include)))}}>Apply selection</button>
  </details>;
}
export function PreparePage(){
  const {id}=useParams();
  const [pack,setPack]=useState<Detail>();
  const [docs,setDocs]=useState<Content>();
  const [tab,setTab]=useState("Resume");
  const [message,set]=useState("");
  const [busy,wait]=useState(false);
  const [compare,toggle]=useState(false);
  async function load(version?:number){
    const p=await api<Detail>("/"+id+(version?"?version="+version:""));
    setPack(p);setDocs(p.documents);
  }
  useEffect(()=>{setPack(undefined);setDocs(undefined);void load().catch(()=>set("Cannot load this private pack."))},[id]);
  if(!pack||!docs)return <p>{message||"Loading workspace…"}</p>;
  const {target:t,generated:g}=pack;
  const base=t.kind==="base",outreach=t.kind==="company";
  const past=pack.version!==pack.history[0]?.version;
  const dirty=JSON.stringify(docs)!==JSON.stringify(pack.documents);
  const key=tab==="Resume"?"resume":tab==="Cover letter"?"letter":"intro";
  const select=(patch:Partial<Content>)=>{set("");setDocs({...docs,...patch,checked:patch.checked??[]})};
  const run=async(fn:()=>Promise<void>)=>{wait(true);set("");try{await fn()}catch(e){set(e instanceof Error?e.message:"Action failed.")}finally{wait(false)}};
  const save=(status:Status)=>run(async()=>{
    const action=status!==pack.status&&["Submitted","Contacted"].includes(status);
    if(action&&!confirm(outreach?"Confirm you already contacted this company outside Shortlist.":"Confirm you already submitted this application outside Shortlist."))return;
    await api("/"+id,{documents:docs,status,confirm:action,version:pack.version},"PUT");
    await load();set("Saved privately.");
  });
  const download=(pdf:boolean)=>run(async()=>{
    const text=docs[key];
    let blob=new Blob([text],{type:"text/plain"});
    if(pdf){
      const result=await fetch(path+"-pdf",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({text,resume:key==="resume"})});
      if(!result.ok)throw Error("Could not export PDF. Check Chromium and retry.");
      blob=await result.blob();
    }
    const a=document.createElement("a");a.download=key+(pdf?".pdf":".txt");a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  });
  const canReady=!past&&!t.blocked&&!pack.stale&&!!docs.resume.trim()&&checks.every((_,i)=>docs.checked.includes(i));
  const ready=pack.status==="Ready for review";
  const stages:Status[]=pack.status==="Offer"?["Withdrawn","Rejected"]:pack.status==="Interview"?["Offer","Rejected","Withdrawn"]:pack.status==="Assessment"?["Interview","Offer","Rejected","Withdrawn"]:["Assessment","Interview","Offer","Rejected","Withdrawn"];
  const warning=[...g.missing,...t.questions];
  return <div className="min-w-0 space-y-4 break-words text-sm">
    <Link className="inline-flex items-center gap-1 text-blue-700" to="/applications"><ArrowLeft size={15}/>Applications</Link>
    <header className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-blue-700">{outreach?"Exploratory outreach":base?"Resume library":"Application workspace"} · {pack.status}</p>
        <h1 className="mt-1 text-xl font-semibold">{t.company} · {t.role}</h1><p className="text-slate-500">{t.location}{pack.submitted&&" · Submitted "+pack.submitted}</p></div>
        {!past&&!ready&&<button className={primary} disabled={busy} onClick={()=>save(pack.status)}>Save version</button>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {t.listing&&!t.blocked&&<a href={t.listing} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="text-blue-700">{outreach?"Company careers":t.kind==="manual"?"User-provided listing":"Original listing"} ↗</a>}
        {t.source.split("\n").map((line,i)=>t.kind==="company"&&line.startsWith("https://")?<a key={line} className="text-blue-700" href={line} rel="noopener noreferrer" target="_blank" referrerPolicy="no-referrer">Source {i+1} ↗</a>:<span key={i}>{line}</span>)}<span>· Version {pack.version}{past?" · Read only":dirty?" · Unsaved":""}</span>
      </div>
      {!base&&(docs.resume!==g.documents.resume||docs.letter!==g.documents.letter||docs.intro!==g.documents.intro||docs.answers.some((a,i)=>a.answer!==g.documents.answers[i]?.answer))&&<p role="alert">Application content changed. Your resume, letter, answers or introduction may be outdated. Recheck each claim before using them.</p>}
      {!!g.references?.length&&<details><summary>Sources for generated sentences</summary>{g.references.map(r=><p key={r.sentence}>{r.sentence} — {r.refs.join(", ")}</p>)}</details>}
      {pack.stale&&<p>Approved profile changed. Regenerate a draft before review.</p>}
      {g.missing.length>0&&<p className="text-amber-900">Check your <Link to="/profile" className="underline">profile</Link> · {g.missing.join(", ")}</p>}
      {ready&&!past&&<button className={button} onClick={()=>save("Draft")}>Return to draft to edit</button>}
      {message&&<p role="status" className="text-blue-800">{message}</p>}
    </header>
    <nav className="flex flex-wrap gap-2">{(base?["Resume","History"]:["Resume","Cover letter","Introduction","Answers","Review & track","History"]).map(s=><button key={s} className={tab===s?primary:button} onClick={()=>setTab(s)}>{s}</button>)}</nav>
    {tab==="History"?<section className={card}><h2 className="font-semibold">Application history</h2>
      {pack.history.map(h=><button key={h.version} className="block text-blue-700" onClick={()=>{if(!dirty||confirm("Discard unsaved changes?"))void run(()=>load(h.version))}}>Version {h.version} · {h.status} · {new Date(h.date).toLocaleString()}</button>)}
    </section>:tab==="Review & track"?<section className={card}>
      <h2 className="font-semibold">Before you proceed</h2>
      {!!t.requirements.length&&<details><summary className="cursor-pointer font-medium">Source requirements and evidence</summary>{t.requirements.map((r,i)=><p className="mt-2" key={i}>{r}</p>)}</details>}
      {warning.map((w,i)=><p key={i} className="text-amber-900">{w}</p>)}
      <p>Unanswered · {docs.answers.filter(a=>!a.answer.trim()).map(a=>a.question).join(", ")||"None"}</p>
      {t.blocked&&<p role="alert">Safety or eligibility conflict. Readiness is blocked.</p>}
      {checks.map((c,i)=><label key={c} className="block"><input type="checkbox" disabled={past||ready||!!pack.submitted} checked={docs.checked.includes(i)} onChange={e=>select({checked:e.target.checked?[...docs.checked,i]:docs.checked.filter(n=>n!==i)})}/> {c}</label>)}
      <div className="flex flex-wrap gap-2">
        {!past&&pack.status==="Draft"&&<button className={primary} disabled={!canReady||busy} onClick={()=>save("Ready for review")}>Mark ready for review</button>}
        {!past&&!pack.submitted&&pack.status!=="Contacted"&&<button className={button} disabled={busy} onClick={()=>save(outreach?"Contacted":"Submitted")}>{outreach?"Record previous contact":"Record external submission"}</button>}
        {!past&&pack.submitted&&!(["Rejected","Withdrawn"].includes(pack.status))&&stages.map(s=><button className={button} key={s} disabled={busy} onClick={()=>save(s)}>{s}</button>)}
      </div>
      <p>Shortlist never sends or submits. Opening a listing does not change your status.</p>
    </section>:<fieldset disabled={busy||past||ready} className={card}>
      {tab==="Answers"?<>
        <p>Edits stay in this pack. Reuse a confirmed answer only for future drafts. Answer legal and consent questions yourself each time.</p>
        {docs.answers.map((a,i)=><div key={i} className="space-y-1">
          {i>=g.documents.answers.length?<input aria-label="Employer question" className={input} value={a.question} onChange={e=>select({answers:docs.answers.map((v,j)=>i===j?{...v,question:e.target.value}:v)})}/>:<p className="font-medium">{a.question}</p>}
          <textarea rows={2} className={input} aria-label={a.question||"Custom answer"} placeholder="Unanswered" value={a.answer} onChange={e=>select({answers:docs.answers.map((v,j)=>i===j?{...v,answer:e.target.value}:v)})}/>
          {i>=g.documents.answers.length&&<button className={button} onClick={()=>select({answers:docs.answers.filter((_,j)=>i!==j)})}>Remove question</button>}
          {reusable.includes(a.question)&&i<g.documents.answers.length&&<button className={button} onClick={()=>run(async()=>{await api("-bank",a,"PUT");set(a.answer?"Reusable answer updated.":"Reusable answer removed.")})}>{a.answer?"Use in future drafts":"Clear reusable answer"}</button>}
        </div>)}
        <button className={button} onClick={()=>select({answers:[...docs.answers,{question:"",answer:""}]})}>Add employer question</button>
      </>:<>
        <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold">{tab}</h2>
          {!base&&key==="resume"&&<button className={button} onClick={()=>toggle(!compare)}>Compare with base</button>}
        </div>
        {key==="resume"&&<Builder key={pack.version} pack={pack} put={resume=>select({resume})}/>}
        {docs[key]!==g.documents[key]&&<p className="text-amber-900">Edited draft. Check changes against approved evidence before sharing.</p>}
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          <div className="min-w-0"><p className="mb-2 text-xs text-slate-500">Editable draft</p>
            <textarea className={input+" min-h-80"} aria-label={tab+" editor"} rows={key==="resume"?23:14} value={docs[key]} placeholder="Add approved evidence in Profile or write your own draft." onChange={e=>select({[key]:e.target.value})}/></div>
          <div className="min-w-0"><p className="mb-2 text-xs text-slate-500">{compare&&key==="resume"?"Base resume":"Live preview"}</p>
            {key==="resume"?<Preview text={compare?g.base:docs.resume}/>:<p className="whitespace-pre-wrap">{docs[key]}</p>}</div>
        </div>
      </>}
    </fieldset>}
    {["Resume","Introduction","Cover letter"].includes(tab)&&<div className="flex flex-wrap gap-2">
      <button className={primary} disabled={!docs[key]||busy} onClick={()=>download(true)}><Download size={15}/>Download PDF</button>
      <button className={button} onClick={()=>download(false)}>Download text</button>
      <button className={button} onClick={()=>run(async()=>{await navigator.clipboard.writeText(docs[key]);set("Copied.")})}>Copy</button>
    </div>}
    <section className={card}>
      {!base&&tab!=="Review & track"&&<details><summary className="cursor-pointer font-semibold">Eligibility, research and questions · {warning.length} checks</summary>
        {[...warning,...t.requirements].map((r,i)=><p className="mt-2" key={i}>{r}</p>)}</details>}
      <details><summary className="cursor-pointer font-semibold">Approved evidence{!base&&" · "+g.relevant.length+" relevant entries"}</summary>
        <p className="my-2 text-xs">Entries refer to the version of your profile used for this draft. Compensation and relocation come from saved country preferences. Personal edits require your own review.</p>
        {g.ordered.map((b,i)=><div className="my-2 border-l-2 border-blue-200 pl-2" key={i}><p className="text-xs text-slate-500">{b.priority>0?"Relevant · ":""}{b.ref}</p>{b.text}</div>)}</details>
      {pack.status==="Draft"&&!past&&<button className={button} onClick={()=>run(async()=>{
        if(!confirm("Regenerate from the current profile? Unsaved edits will be lost. Saved versions remain available."))return;
        await api("/"+id+"/regenerate",{version:pack.version,confirm:true});await load();
      })}>Regenerate from approved profile</button>}
    </section>
  </div>;
}
