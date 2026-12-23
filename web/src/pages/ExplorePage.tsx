import {Prepare,useTracking} from "./PreparePage";
import {useEffect,useRef,useState} from "react";
import {Bookmark,ArrowUpRight,MapPin,Search,X,Radar,ArrowRight} from "lucide-react";
import type {Lead,explore} from "../../../src/hunter/rank";
import type {State} from "../../../src/hunter/storage";
import {formatMarket} from "../lib/format";
import {Link} from "react-router-dom";

type Item=Lead & {state:State};
type Data=Omit<ReturnType<typeof explore>,"items"> & {items:Item[]};
const tabs=["Worth approaching","Actively hiring","Exploratory","Saved","Dismissed","All companies"];
const button="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-medium hover:bg-blue-50";
const primary="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800";
const heading="font-semibold text-sm mb-2";
function Source({url,label}:{url:string;label:string}){
  return <a className="inline-flex items-center gap-1 text-blue-700 hover:underline" rel="noopener noreferrer" referrerPolicy="no-referrer" href={url} target="_blank">{label}<ArrowUpRight size={14}/></a>;
}
function Badge({item}:{item:Item}){
  return <span className={"rounded-full px-2.5 py-1 text-xs font-medium "+(item.active?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-900")}>
    {item.intake?"Early-career listing":item.active?"Hiring evidence":"Exploratory"}</span>;
}
function Brief({item,close,save}:{item:Item;close:()=>void;save:(s:State)=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState(item.state.draft||item.brief);
  const [message,setMessage]=useState("");
  const [writing,setWriting]=useState(false);
  useEffect(()=>{dialog.current?.showModal()},[]);
  return <dialog ref={dialog} onClose={close} aria-label="Opportunity brief" className="m-auto max-h-[92dvh] w-[94vw] max-w-2xl rounded-2xl bg-white text-sm text-neutral-800 backdrop:bg-slate-900/35">
    <header className="sticky top-0 flex items-center justify-between border-b border-border bg-white p-5">
      <div><div className="text-xs text-blue-700">Opportunity brief</div><h2 className="text-xl font-semibold">{item.name}</h2></div>
      <button aria-label="Close brief" onClick={()=>dialog.current?.close()}><X size={20}/></button>
    </header>
    <div className="space-y-5 break-words p-5 leading-relaxed">
      <div className="flex flex-wrap items-center gap-3"><Badge item={item}/>{item.verified?<Source url={item.website} label="Website"/>:<span>Unverified website · {item.id}</span>}
        {item.verified&&item.careers&&<Source url={item.careers} label="Official careers"/>}</div>
      {item.verified&&<Prepare company={item.id}/>}
      <p>{item.focus}. {item.locations.join(" · ")}</p>
      <p className="text-xs text-slate-600">{[...new Set([...item.domains,...item.technologies])].join(" · ")}</p>
      <section className="rounded-xl bg-blue-50 p-4"><h3 className={heading}>What you could contribute</h3><p>{item.contribution}</p><p className="text-sm">{item.reasons.join(" · ")}</p>
        {item.evidence.map(e=><p key={e} className="mt-1 text-xs text-slate-600">{e}</p>)}</section>
      <section><h3 className={heading}>What we know</h3>
        {item.signals.map((s,i)=><div key={i} className="mb-3 border-l-2 border-slate-200 pl-3">
          <div className="text-xs text-slate-600">{s.type} · {s.confidence} · {s.current?"Review by ":"Expired "}{s.expires.slice(0,10)}</div>
          <p>{s.excerpt}</p>{s.countries?.length&&<p className="text-xs">{s.countries.map(formatMarket).join(" · ")}</p>}<Source url={s.source} label={"Observed "+s.observed.slice(0,10)}/>{s.published&&" · Published "+s.published}</div>)}
        {!item.signals.length&&<p>No hiring signal recorded. Openings are unknown.</p>}
        <div className="mt-2 flex flex-wrap gap-3 text-xs">{item.sources.map((s,i)=><Source key={s} url={s} label={"Source "+(i+1)+" · "+new URL(s).hostname}/>)}</div>
      </section>
      <section><h3 className={heading}>Check before reaching out</h3><ul className="list-disc pl-5">{item.uncertainties.map(u=><li key={u}>{u}</li>)}</ul></section>
      <section><h3 className={heading}>Suggested approach</h3>{item.approach}<p className="mt-2"><strong>Optional demo · </strong>{item.demo}</p></section>
      <section><h3 className={heading}>Introduction draft</h3><p className="whitespace-pre-line">{item.intro}</p></section>
      <label className="block font-semibold">Edit your brief and introduction
        <textarea className="mt-2 w-full rounded-lg border border-slate-300 p-3 font-normal" rows={10} maxLength={40000} value={draft} onChange={e=>{setDraft(e.target.value);setMessage("")}}/></label>
      <p className="text-xs text-slate-600">Private working copy. Check every claim before sharing. Nothing is sent. Saved drafts keep their original evidence until you edit them.</p>
      <div className="flex flex-wrap items-center gap-3"><button className={primary} disabled={writing} onClick={async()=>{
        setWriting(true);
        try{await save({status:"saved",draft});setMessage(document.querySelector("meta[name=shortlist-hosted]")?"Brief saved to your account.":"Brief saved locally.");}catch{setMessage("Could not save draft.");}finally{setWriting(false)}
      }}>Save brief</button><span role="status">{message}</span></div>
    </div>
  </dialog>;
}
export function ExplorePage(){
  const tracking=useTracking();
  const [data,setData]=useState<Data>();
  const [error,setError]=useState("");
  const [tab,setTab]=useState(0);
  const [country,setCountry]=useState("");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    void fetch("/api/profile/explore",{cache:"no-store",redirect:"error"}).then(async r=>{
      if(!r.ok)throw Error();
      const result:Data=await r.json();
      setData(result);
      if(!result.items.some(i=>i.worth&&i.state.status!=="dismissed"))setTab(5);
    }).catch(()=>setError("Could not load the company directory. Check the service."));
  },[]);
  if(!data)return <p role="status">{error||"Finding companies…"}</p>;
  const current=data.items.find(i=>i.id===selected);
  const countries=[...new Set(data.items.flatMap(i=>i.countries))].sort((a,b)=>formatMarket(a).localeCompare(formatMarket(b)));
  const rows=data.items.filter(i=>(!country||i.countries.includes(country))&&[i.name,i.industry,i.focus,...i.domains,...i.technologies,...i.locations].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const lists=tabs.map((_,idx)=>rows.filter(i=>i.state.status==="dismissed"?idx===4:[i.worth,i.active,!i.active,i.state.status==="saved",false,true][idx]));
  async function update(id:string,state:State){
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/profile/explore/"+encodeURIComponent(id),{method:"PUT",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(state)});
      if(!r.ok)throw Error();
      setData(prev=>prev&&({...prev,items:prev.items.map(i=>i.id===id?{...i,state}:i)}));
    }catch{setError("Could not save changes.");throw Error()}finally{setBusy(false)}
  }
  return <div className="space-y-5 text-sm">
    <header className="space-y-2"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-blue-700"><Radar size={17}/>Opportunity Hunter</div>
      <h1 className="text-2xl font-semibold tracking-tight">Explore Companies</h1>
      <p className="text-slate-600">Find teams where your work could help. Hiring evidence can include senior roles and other locations.</p></header>
    {data.searches.length?<details className="rounded-xl border border-blue-100 bg-blue-50 p-4">
      <summary className="cursor-pointer font-medium text-blue-900">Search directions from your work · {data.searches.length}</summary>
      {data.searches.map(s=><p key={s} className="mt-2">{s}</p>)}
    </details>:<Link className="block text-blue-700" to="/profile">Review project evidence in Profile to personalize your search →</Link>}
    <div className="flex flex-wrap gap-2"><label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-white px-3"><Search size={16}/><input type="search" aria-label="Search companies" className="min-w-0 flex-1 py-2" placeholder="Search companies, products or skills" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select className="max-w-full rounded-lg border border-border bg-white p-2" aria-label="Company country" value={country} onChange={e=>setCountry(e.target.value)}><option value="">All countries</option>{countries.map(c=><option key={c} value={c}>{formatMarket(c)}</option>)}</select></div>
    <nav aria-label="Company lists" className="flex flex-wrap gap-2">{tabs.map((t,i)=><button key={t} className={tab===i?primary:button} aria-pressed={tab===i} onClick={()=>setTab(i)}>{t} <span>{lists[i]?.length}</span></button>)}</nav>
    {error&&<p role="alert">{error}</p>}
    {!lists[tab]?.length&&<p>No companies in this view. Try another list or country.</p>}
    <div className="grid gap-4 xl:grid-cols-2">{lists[tab]?.map(i=>{
      const change=(status:State["status"])=>void update(i.id,{...i.state,status}).catch(()=>{});
      return <article key={i.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 break-words"><h2 className="text-lg font-semibold">{i.name}</h2><p className="text-xs text-slate-500">{i.industry}</p></div><Badge item={i}/></div>
        {tracking?.items.some(p=>p.company===i.name&&p.submitted)&&<p className="text-xs font-medium text-blue-700">Previously submitted a role here · check Applications</p>}
        {tracking?.items.some(p=>p.company===i.name&&p.status==="Contacted")&&<p className="text-xs font-medium text-blue-700">Contact already recorded</p>}
        <p>{i.focus}</p>
        <p className="flex items-center gap-1 text-xs text-slate-600"><MapPin size={14}/>{i.countries.map(formatMarket).join(" · ")||"Location unknown"}</p>
        <div className="flex flex-wrap gap-2">{i.reasons.slice(0,3).map(r=><span key={r} className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-900">{r}</span>)}</div>
        <p className="text-xs text-slate-600">{i.location} · {i.verified?(i.fresh?"Verified":"Needs recheck"):"Unverified"} {i.observed.slice(0,10)}</p>
        <p className="border-l-2 border-slate-200 pl-3 text-sm">{i.signals.find(s=>s.hiring)?.excerpt??(i.early?"Previous internship activity. Check the next intake.":"Openings unknown. Explore the company’s work.")}</p>
        <div className="mt-auto flex flex-wrap gap-2 pt-2"><button className={primary} onClick={()=>setSelected(i.id)}>Prepare approach <ArrowRight size={14}/></button>
          {i.state.status!=="dismissed"&&<button disabled={busy} className={button} onClick={()=>change(i.state.status==="saved"?"new":"saved")}><Bookmark size={14}/>{i.state.status==="saved"?"Unsave":"Save"}</button>}
          <button disabled={busy} className={button} onClick={()=>change(i.state.status==="dismissed"?"new":"dismissed")}>{i.state.status==="dismissed"?"Restore":"Dismiss"}</button></div>
      </article>;
    })}</div>
    {current&&<Brief item={current} close={()=>setSelected("")} save={s=>update(current.id,s)}/>}
  </div>;
}
