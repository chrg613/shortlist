import {useEffect,useState} from "react";
import {App} from "./App";

import {queryClient} from "./api/queries";
const tabKey="shortlist-session-fingerprint";
function notifyTabs(message:string){
  if(!window.BroadcastChannel)return;
  const channel=new BroadcastChannel("shortlist-auth");
  channel.postMessage(message);
  channel.close();
}
function bind(fingerprint:string){
  if(!/^[a-f0-9]{64}$/.test(fingerprint))throw Error("Invalid sign-in");
  sessionStorage.setItem(tabKey,fingerprint);
  notifyTabs("changed");
}
const callback=document.querySelector("meta[name=shortlist-hosted]")&&location.hash.match(/^#signed-in=([a-f0-9]{64})$/);
if(callback){
  history.replaceState(null,"","/");
  bind(callback[1]!);
}
if(location.search.includes("login=failed"))sessionStorage.removeItem(tabKey);
interface Session {fingerprint:string;tag:string;consent:boolean;repository:string|null;issues:string|null}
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
  sessionStorage.removeItem(tabKey);
  notifyTabs("changed");
  location.replace("/");
}
function Login(){
  const [email,setEmail]=useState("");
  const [verify,setVerify]=useState(false);
  const [busy,wait]=useState(false);
  const [message,show]=useState(location.search.includes("reason=expired")?"Sign-in expired. Start again in one tab.":
    location.search.includes("reason=provider")?"Google sign-in could not be verified. Retry in one tab.":
    location.search.includes("reason=service")?"Sign-in temporarily unavailable. Try again shortly.":
    location.search.includes("login=failed")?"Sign-in failed. Choose your invited Google account and retry in this tab.":location.search.includes("session=changed")?"Session changed or expired. Sign in again in this tab.":"");
  async function run(fn:()=>Promise<void>){
    wait(true);show("");
    try{await fn()}catch{show("Could not sign in. Check your invitation or code and retry later.")}
    finally{wait(false)}
  }
  return <main className={card}>
    <h1 className="text-2xl font-semibold">Shortlist</h1>
    <p>College beta · Choose your invited account. Switching accounts signs out other Shortlist tabs in this browser.</p>
    <button className={button+" w-full"} disabled={busy} onClick={()=>void run(async()=>{
      const result=await send("/auth/google");location.assign(result.url);
    })}>Continue with Google</button>
    {document.querySelector('meta[name="shortlist-email"]')&&<form className="space-y-3" onSubmit={event=>{
      event.preventDefault();
      const token=new FormData(event.currentTarget).get("token");
      void run(async()=>{
        if(verify){const result=await send("/auth/verify",{email,token});bind(result.fingerprint);location.replace("/");}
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
  const [leaving,leave]=useState<"pending"|"failed"|null>(null);
  async function signOut(){
    if(!session)return;
    leave("pending");
    sessionStorage.removeItem(tabKey);
    queryClient.clear();
    notifyTabs("logout:"+session.fingerprint);
    try{
      const result=await nativeFetch("/auth/logout",{method:"POST",body:"{}",keepalive:true,
        headers:{"Content-Type":"application/json","X-Shortlist-Session":session.tag},
        cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
      if(!result.ok&&result.status!==401)throw Error();
      history.replaceState(null,"","/");
      set(null);
      leave(null);
    }catch{leave("failed")}
  }
  useEffect(()=>{
    if(leaving){document.getElementById("root")!.hidden=false;return;}
    let active=true;
    const pinned=sessionStorage.getItem(tabKey);
    if(!pinned){set(null);return;}
    let locked=false;
    const channel=window.BroadcastChannel?new BroadcastChannel("shortlist-auth"):null;
    const root=document.getElementById("root")!;
    function lock(){
      if(!active||locked)return;
      locked=true;
      root.hidden=true;
      sessionStorage.removeItem(tabKey);
      queryClient.clear();
      location.replace("/?session=changed");
    }
    let sequence=0;
    async function check(){
      const seq=++sequence;
      try{
        const response=await nativeFetch("/auth/session",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
        if(!active||locked||seq!==sequence)return;
        if(response.status===401){lock();return;}
        if(!response.ok)throw Error();
        const data:Session=await response.json();
        if(!active||locked||seq!==sequence)return;
        if(data.fingerprint!==pinned){lock();return;}
        window.fetch=async(resource,init)=>{
          const url=new URL(resource instanceof Request?resource.url:String(resource),location.href);
          if(url.origin!==location.origin||(!url.pathname.startsWith("/api/")&&url.pathname!=="/auth/logout"))return nativeFetch(resource,init);
          if(locked||!active)throw Error("Session changed");
          const headers=new Headers(init?.headers??(resource instanceof Request?resource.headers:undefined));
          headers.set("X-Shortlist-Session",data.tag);
          const res=await nativeFetch(resource,{...init,headers,redirect:"error",cache:"no-store"});
          if(res.status===401)lock();
          if(locked||!active)throw Error("Session changed");
          return res;
        };
        set(data);
        root.hidden=document.hidden;
      }catch{
        if(active&&!locked&&seq===sequence){
          root.hidden=false;
          queryClient.clear();
          set(undefined);
          show("Unable to verify this session. Refresh to retry.");
        }
      }
    }
    const conceal=()=>{root.hidden=true};
    const restore=()=>{if(document.hidden)conceal();else void check()};
    if(channel)channel.onmessage=event=>{if(event.data==="logout:"+pinned)return lock();conceal();void check()};
    window.addEventListener("pagehide",conceal);
    window.addEventListener("pageshow",restore);
    window.addEventListener("focus",restore);
    document.addEventListener("visibilitychange",restore);
    const watch=setInterval(()=>{if(!document.hidden)void check()},60000);
    void check();
    return ()=>{
      active=false;clearInterval(watch);channel?.close();window.fetch=nativeFetch;
      window.removeEventListener("pagehide",conceal);
      window.removeEventListener("pageshow",restore);
      window.removeEventListener("focus",restore);
      document.removeEventListener("visibilitychange",restore);
    };
  },[leaving]);
  if(leaving)return <main className={card} role="status">{leaving==="pending"?"Signing out…":<>
    Workspace hidden. Server sign-out was not confirmed. <button className={button} onClick={()=>void signOut()}>Retry sign out</button>
  </>}</main>;
  if(session===undefined)return <p className={card}>{message||"Checking session…"}</p>;
  if(!session)return <Login/>;
  async function run(action:()=>Promise<void>){
    show("");
    try{await action()}catch{show("Request failed. Please retry.");}
  }
  const logout=<><button onClick={()=>void signOut()}>Sign out</button>
    <button onClick={()=>void signOut()}>Switch account</button></>;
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
