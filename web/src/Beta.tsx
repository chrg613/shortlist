import {useEffect,useState} from "react";
import {App} from "./App";

interface Session {tag:string;consent:boolean;repository:string|null;issues:string|null}
const button="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50";
const input="w-full rounded-lg border border-slate-300 p-2";
const card="mx-auto mt-12 max-w-md space-y-4 rounded-2xl border border-border bg-white p-6 text-sm";
const nativeFetch=window.fetch.bind(window);
async function send(path:string,body:object={},method="POST"){
  const response=await fetch(path,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error"});
  if(!response.ok)throw Error();
  return response.json();
}
function loginChanged(){
  const channel=new BroadcastChannel("shortlist-auth");
  channel.postMessage("changed");
  channel.close();
  location.replace("/");
}
function Login(){
  const [email,setEmail]=useState("");
  const [verify,setVerify]=useState(false);
  const [busy,wait]=useState(false);
  const [message,show]=useState(location.search.includes("login=failed")?"Sign-in failed. Check your invitation.":"");
  async function run(fn:()=>Promise<void>){
    wait(true);show("");
    try{await fn()}catch{show("Could not sign in. Check your invitation or code and retry later.")}
    finally{wait(false)}
  }
  return <main className={card}>
    <h1 className="text-2xl font-semibold">Shortlist</h1>
    <p>College beta · Sign in with your invited email address.</p>
    <button className={button+" w-full"} disabled={busy} onClick={()=>void run(async()=>{
      const result=await send("/auth/google");location.assign(result.url);
    })}>Continue with Google</button>
    {document.querySelector('meta[name="shortlist-email"]')&&<form className="space-y-3" onSubmit={event=>{
      event.preventDefault();
      const token=new FormData(event.currentTarget).get("token");
      void run(async()=>{
        if(verify){await send("/auth/verify",{email,token});loginChanged();}
        else{await send("/auth/email",{email});setVerify(true);}
      });
    }}>
      <label>Email<input className={input} autoComplete="email" type="email" required value={email} onChange={e=>{setEmail(e.target.value);setVerify(false)}}/></label>
      {verify&&<label>If invited, enter your email code<input name="token" required className={input} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"/></label>}
      <button className={button} disabled={busy}>{verify?"Verify code":"Email me a code"}</button>
    </form>}
    {verify&&<button onClick={()=>setVerify(false)}>Request another code</button>}
    <p role="status">{message}</p>
  </main>;
}
function Privacy(){
  return <p>Shortlist stores your approved profile, preferences, progress, drafts, document history and feedback in Supabase until account deletion. The operator can access stored data. Railway processes uploaded resumes for extraction. The file is not retained, but saved evidence may include excerpts. Deleting your account removes live data and login access. Backups and provider logs may persist under provider retention policies. Optional GitHub queries send public account and repository identifiers to GitHub. If enabled, confirmed AI checks send public posting data to Gemini. No applications are sent. Export or delete your account at any time.</p>;
}
export function Beta(){
  const [session,set]=useState<Session|null>();
  const [open,toggle]=useState(false);
  const [message,show]=useState("");
  useEffect(()=>{
    let active=true;
    const channel=new BroadcastChannel("shortlist-auth");
    channel.onmessage=()=>location.reload();
    async function check(){
      const response=await nativeFetch("/auth/session",{cache:"no-store"});
      if(!response.ok){if(active)set(null);return;}
      const data:Session=await response.json();
      if(!active)return;
      // Bind all existing API clients to this tab's session, including PDF downloads.
      window.fetch=async(resource,init)=>{
        const url=new URL(resource instanceof Request?resource.url:String(resource),location.href);
        if(url.origin!==location.origin||!url.pathname.startsWith("/api/"))return nativeFetch(resource,init);
        const headers=new Headers(init?.headers??(resource instanceof Request?resource.headers:undefined));
        headers.set("X-Shortlist-Session",data.tag);
        const res=await nativeFetch(resource,{...init,headers,redirect:"error",cache:"no-store"});
        if(res.status===401)location.replace("/");
        return res;
      };
      set(data);
    }
    void check().catch(()=>{if(active)show("Session check failed. Reload to retry.")});
    const watch=setInterval(async()=>{
      if(!active)return;
      try{
        const r=await nativeFetch("/auth/session",{cache:"no-store"});
        if(active&&r.status===401&&document.querySelector("[data-session]"))location.replace("/");
      }catch{/* Offline. Protected requests still require a live session. */}
    },60000);
    const restore=(event:PageTransitionEvent)=>{if(event.persisted)location.reload()};
    window.addEventListener("pageshow",restore);
    return ()=>{active=false;clearInterval(watch);channel.close();window.fetch=nativeFetch;window.removeEventListener("pageshow",restore)};
  },[]);
  if(session===undefined)return <p className={card}>{message||"Checking session…"}</p>;
  if(!session)return <Login/>;
  async function run(action:()=>Promise<void>){
    show("");
    try{await action()}catch{show("Request failed. Please retry.");}
  }
  const logout=<button onClick={()=>void run(async()=>{await send("/auth/logout");loginChanged()})}>Sign out</button>;
  const remove=<button className="text-red-700" onClick={()=>void run(async()=>{
    if(prompt("Delete this account, invitation and all private records? Type DELETE to confirm.")==="DELETE"){
      await send("/api/account",{confirm:"DELETE"},"DELETE");loginChanged();
    }
  })}>Delete account</button>;
  if(!session.consent)return <main className={card}>
    <h1 className="text-xl font-semibold">Before you begin</h1><Privacy/>
    <button className={button} onClick={()=>void run(async()=>{await send("/api/account/consent",{agree:true},"PUT");location.reload()})}>Agree and continue</button>
    <div className="flex justify-between">{logout}{remove}</div><p role="status">{message}</p>
  </main>;
  return <>
    <header data-session="active" className="flex flex-wrap justify-end gap-5 border-b border-border bg-white px-5 py-2 text-sm">
      <button className="text-blue-700" onClick={()=>{toggle(!open);show("")}}>{open?"Close":"Feedback & privacy"}</button>{logout}
    </header>
    {open&&<section className={card+" mb-6"}>
      <h2 className="text-lg font-semibold">Private beta feedback</h2>
      <form className="space-y-3" onSubmit={e=>{
        e.preventDefault();const form=e.currentTarget;
        void run(async()=>{await send("/api/feedback",Object.fromEntries(new FormData(form)));form.reset();show("Feedback saved privately.")});
      }}>
        <select name="category" aria-label="Feedback category" className={input}>
          <option value="match">Incorrect match</option><option value="extraction">Incorrect extraction</option>
          <option value="advice">Unhelpful advice</option><option value="bug">Bug</option><option value="feature">Suggestion</option>
        </select>
        <textarea name="message" required maxLength={2000} aria-label="Feedback" className={input} placeholder="Describe what happened without personal details."/>
        <button className={button}>Submit feedback</button>
      </form>
      {(session.repository||session.issues)&&<p>Public links · Never include resumes or personal details.{" "}
        {session.repository&&<a rel="noreferrer" href={session.repository}>Repository </a>}
        {session.issues&&<a rel="noreferrer" href={session.issues}>Report a public issue</a>}</p>}
      <Privacy/>
      <div className="flex justify-between"><button onClick={()=>void run(async()=>{
        const r=await fetch("/api/account/export");if(!r.ok)throw Error();
        const a=document.createElement("a");a.href=URL.createObjectURL(await r.blob());a.download="shortlist-export.json";a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),5000);
      })}>Export my data</button>{remove}</div>
      <p role="status">{message}</p>
    </section>}
    {!open&&message&&<p role="alert">{message}</p>}
    <App/>
  </>;
}
