import {Prepare} from "./PreparePage";
import { useEffect, useState } from "react";
import { GithubPanel } from "./GithubPanel";
import { Review, cleaned, rowsFrom, serialize, title, primary, type Layouts, type Row } from "./ProfileReview";
import type { Claim, Entity, Preferences } from "../../../src/profile/model";

interface Snapshot {
  countries: { code: string; name: string }[];
  revision: string | null;
  layouts: Layouts;
  profile: { career?:unknown; worldwideRemote?: boolean; entities?: Entity[]; claims: Claim[]; preferences: Preferences } | null;
}

async function request<T>(method: string, body?: unknown, path = ""): Promise<T> {
  const response = await fetch("/api/profile" + path, {
    method, redirect: "error", cache: "no-store",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error?.message ?? "Profile unavailable.");
  return result.data as T;
}

const card = "rounded-xl border border-border bg-white p-5 space-y-4";
const input = "min-w-0 w-full rounded-md border border-border bg-white px-3 py-2 text-sm";
const button = "rounded-md border border-border px-3 py-2 font-medium bg-white hover:bg-canvas";
const region = new Intl.DisplayNames("en", { type: "region" });
const currencies: Record<string,string> = {
  US:"USD", JP:"JPY", IN:"INR", GB:"GBP", CA:"CAD", AU:"AUD", SG:"SGD", CH:"CHF", CN:"CNY", KR:"KRW",
  ...Object.fromEntries("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ").map(code => [code,"EUR"])),
};
function warnings(prefs: Preferences) {
  const issues: string[] = [];
  for (const [code, pref] of Object.entries(prefs)) {
    if (pref.authorization === "authorized" && (pref.sponsorship || Object.values(prefs).filter(p => p.authorization === "authorized").length > 1))
      issues.push("Verify work authorization for " + region.of(code) + ".");
    if (pref.authorization === "sponsorship" && pref.sponsorship === false)
      issues.push("Check conflicting sponsorship settings for " + region.of(code) + ".");
    for (const money of [pref.monthlyStipend, pref.annualSalary]) {
      if (money && currencies[code] && currencies[code] !== money.currency)
        issues.push(region.of(code) + " uses " + money.currency + " in your preferences. Check currency. No conversion is applied.");
    }
  }
  return [...new Set(issues)];
}
const amounts = ["monthlyStipend", "annualSalary"] as const;

function readPreferences(form: FormData): Preferences {
  const preferences: Preferences = {};
  const markets = form.getAll("country").map(String);
  for (const market of markets) {
    const value = (key: string) => String(form.get(market + key) ?? "").trim();
    const entry: Preferences[string] = { priority: markets.indexOf(market) + 1 };
    preferences[market] = entry;
    const cities = value("cities").split(",").map(c => c.trim()).filter(Boolean);
    if (cities.length) entry.cities = cities;
    for (const key of ["interested", "relocation", "sponsorship"] as const) {
      if (value(key)) entry[key] = value(key) === "yes";
    }
    const auth = value("authorization");
    if (auth === "authorized" || auth === "sponsorship" || auth === "unauthorized") entry.authorization = auth;
    for (const key of amounts) {
      const currency = value(key + "Currency").toUpperCase();
      if (currency || value(key)) {
        if (!currency || !value(key)) throw Error("Enter both amount and currency or leave both blank.");
        entry[key] = { amount: Number(value(key)), currency, hardMinimum: form.has(market + key + "Minimum") };
      }
    }
  }
  return preferences;
}

function Markets({ initial, countries, remote }: { initial: Preferences; countries: Snapshot["countries"]; remote: boolean }) {
  const [markets, setMarkets] = useState(() => Object.keys(initial).sort((a,b) => (initial[a]?.priority ?? 250) - (initial[b]?.priority ?? 250)));
  const [query, setQuery] = useState("");
  const choices = countries.filter(c => !markets.includes(c.code) && (c.name.toLowerCase().includes(query.trim().toLowerCase()) || c.code === query.trim().toUpperCase()));
  function move(index: number, by: number) {
    const next = [...markets];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setMarkets(next);
  }
  return <section className={card}>
    <h2 className="text-lg font-semibold">Preferences</h2>
    <label className="block"><input type="checkbox" name="worldwideRemote" defaultChecked={remote} /> Consider remote roles worldwide</label>
    <p className="text-ink-secondary">Remote roles may still restrict work location. The first country has the highest priority.</p>
    <input className={input} type="search" aria-label="Search countries" placeholder="Search country or ISO code" value={query} onChange={e => setQuery(e.target.value)} />
    {query.trim() && <div className="flex max-h-40 flex-wrap gap-2 overflow-auto">
      {choices.map(c => <button type="button" className={button} key={c.code} onClick={() => { setMarkets([...markets,c.code]); setQuery(""); }}>Add {c.name} ({c.code})</button>)}
      {!choices.length && "No additional countries found"}
    </div>}
    {warnings(initial).map(w => <p key={w} className="text-amber-800">{w}</p>)}
    <div className="grid gap-6 md:grid-cols-2">{markets.map((market,index) => {
      const pref = initial?.[market];
      return <fieldset key={market} className="min-w-0 space-y-3">
        <legend className="font-semibold">{index + 1}. {region.of(market)} ({market})</legend>
        <input name="country" type="hidden" value={market} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!index} onClick={() => move(index,-1)}>Move up</button>
          <button type="button" className={button} disabled={index === markets.length-1} onClick={() => move(index,1)}>Move down</button>
          <button type="button" className={button} onClick={() => setMarkets(markets.filter(m => m !== market))}>Remove</button>
        </div>
        <label className="block">Preferred cities<input name={market + "cities"} className={input} placeholder="Comma separated" defaultValue={pref?.cities?.join(", ")} /></label>
        {(["interested", "relocation", "sponsorship"] as const).map(key =>
          <label key={key} className="block">{key === "interested" ? "Interested in roles" : key === "sponsorship" ? "Require sponsorship" : "Willing to relocate"}
            <select name={market + key} className={input} defaultValue={pref?.[key] === undefined ? "" : pref[key] ? "yes" : "no"}>
              <option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>)}
        <label className="block">Work authorization
          <select className={input} name={market + "authorization"} defaultValue={pref?.authorization ?? ""}>
            <option value="">Unknown</option><option value="authorized">Authorized</option>
            <option value="sponsorship">Need sponsorship</option><option value="unauthorized">Not authorized</option>
          </select>
        </label>
        {amounts.map(key => <div key={key}>
          <label htmlFor={market + key}>{key === "monthlyStipend" ? "Monthly internship stipend" : "Annual full-time compensation"}</label>
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <input id={market + key} className={input} name={market + key} type="number" min="0" step="0.01" placeholder="Amount" defaultValue={pref?.[key]?.amount} />
            <input aria-label={market + " " + key + " currency"} className={input} name={market + key + "Currency"} placeholder="Currency" pattern="[a-zA-Z]{3}" title="Three-letter currency code, e.g. INR or JPY" defaultValue={pref?.[key]?.currency} />
          </div>
          <label className="text-xs"><input type="checkbox" name={market + key + "Minimum"} defaultChecked={pref?.[key]?.hardMinimum} /> Hard minimum (otherwise a target)</label>
        </div>)}
      </fieldset>;
    })}</div>
  </section>;
}

const hosted=!!document.querySelector("meta[name=shortlist-hosted]");
export function ProfilePage() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [rows, setRows] = useState<Row[]>([]);
  const [step, setStep] = useState(0);
  const [prefs, setPrefs] = useState<Preferences>({});
  const [remote, setRemote] = useState(false);
  const [message, setMessage] = useState("");
  const [clearCount, setClearCount] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void request<Snapshot>("GET").then(data => {
      if (active) { setSnapshot(data); setRows(data.profile ? rowsFrom(data.profile) : []); setPrefs(data.profile?.preferences ?? {}); setRemote(data.profile?.worldwideRemote ?? false); }
    }).catch(() => setMessage("Cannot load profile. Check the profile service and reload."));
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Profile unavailable."); }
    finally { setBusy(false); }
  }
  async function preview(file: File) {
    const kind = file.name.split(".").pop()?.toLowerCase();
    if (!["txt", "pdf"].includes(kind ?? "") || file.size > 2097152) throw Error("Select a PDF or TXT up to 2 MiB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const extracted = await request<{ claims: Claim[]; entities: Entity[] }>("POST",
      { kind, content: btoa(binary), version: 2 }, "/preview");
    const combined = [...rows];
    for (const item of rowsFrom(extracted)) {
      if (!combined.some(row => row.section === item.section &&
        JSON.stringify(cleaned(row.values)) === JSON.stringify(cleaned(item.values)) && row.review !== "rejected")) combined.push(item);
    }
    setRows(combined);
    setStep(1);
    setMessage((combined.length - rows.length) + " new suggestions. Existing entries kept.");
  }
  if (!snapshot) return <p role="status">{message || "Loading profile…"}</p>;
  const pending = rows.filter(row => row.review === "unreviewed").length;
  const approved = rows.filter(row => row.review === "approved");
  const steps = ["Import", "Review profile", "Preferences", "Confirm"];
  function navigate(next: number, form: HTMLFormElement) {
    try {
      if (step === 2) {
        if (!form.reportValidity()) return;
        setPrefs(readPreferences(new FormData(form)));
        setRemote(new FormData(form).has("worldwideRemote"));
      }
      setMessage("");
      setStep(next);
      window.scrollTo(0, 0);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Check preferences."); }
  }

  return <form autoComplete="off" className="mx-auto max-w-4xl space-y-5 text-sm" onSubmit={e => e.preventDefault()}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
      {snapshot.profile&&<Prepare base/>}
      <span className="text-ink-secondary">{hosted?"Private · saved to your hosted account":"Private · stored on this device"}</span>
    </div>
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <nav aria-label="Profile steps" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-white p-1 sm:grid-cols-4">
        {steps.map((name, i) => <button key={name} type="button" aria-current={step === i ? "step" : undefined}
          disabled={i === 3 && pending > 0} onClick={e => navigate(i, e.currentTarget.form!)}
          className={"rounded-lg p-3 text-left font-medium disabled:opacity-50 " + (step === i ? "bg-accent-soft text-accent" : "text-ink-secondary")}>
          {i + 1}. {name}</button>)}
      </nav>
      <div role="status" className="break-words text-ink-secondary empty:hidden">{busy ? "Working…" : message}</div>
      {step === 0 && <section className={card}>
        <h2 className="text-lg font-semibold">{rows.length ? "Your profile · " + approved.length + " approved" : "Start your profile"}</h2>
        <p className="text-ink-secondary">Import a resume to preview new suggestions alongside your entries. Nothing is saved until you confirm.</p>
        <label className="block rounded-lg border border-dashed border-border bg-canvas p-5">Resume · text PDF or UTF-8 TXT · up to 2 MiB
          <input type="file" accept=".txt,.pdf" className="mt-3 block w-full file:mr-3 file:rounded-md file:bg-white file:px-3 file:py-2 file:text-accent" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void run(() => preview(file));
          }} />
        </label>
        <button type="button" className={button} onClick={() => setStep(1)}>Enter manually</button>
      </section>}
      <div hidden={step !== 0}>
        <GithubPanel key={String(snapshot.revision) + clearCount} rows={rows} apply={proposal => {
          setRows(old => old.some(r => r.id === proposal.id)
            ? old.map(r => r.id === proposal.id ? proposal : r) : [...old, proposal]);
          setStep(1);
          setMessage("GitHub proposal ready. Expand the project to check evidence, then approve or reject.");
        }} />
      </div>
      <div hidden={step !== 1} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Review profile</h2>
          <span>{rows.length - pending} of {rows.length} reviewed · {pending} pending</span>
        </div>
        <progress className="h-1.5 w-full accent-accent" value={rows.length - pending} max={rows.length || 1} />
        <Review rows={rows} layouts={snapshot.layouts} change={next => { setRows(next); setMessage(""); }} />
      </div>
      <div hidden={step !== 2}>
        <Markets key={String(snapshot.revision) + clearCount} countries={snapshot.countries} remote={remote} initial={prefs} />
      </div>
      {step === 3 && <section className={card}>
        <h2 className="text-lg font-semibold">{hosted?"Confirm account profile":"Confirm local profile"}</h2>
        <p>{approved.length} approved · {rows.length - approved.length} rejected</p>
        <p className="text-ink-secondary">Saving removes rejected entries. Approved records may include original source text. Nothing is shared externally.</p>
        {approved.map(row => <div key={row.id} className="break-words border-t border-border pt-2"><strong>{row.claim?.field ?? row.section}</strong> · {title(row)}</div>)}
        {remote && <p>Worldwide remote · verify eligibility</p>}
        {warnings(prefs).map(w => <p key={w} className="text-amber-800">{w}</p>)}
        {Object.entries(prefs).map(([market,pref]) => <p key={market}><strong>{region.of(market)}</strong> · {Object.entries(pref).map(([key, value]) =>
          key + " " + (Array.isArray(value) ? value.join(", ") : typeof value === "object" ? value.amount + " " + value.currency + (value.hardMinimum ? " minimum" : " target") : String(value))).join(" · ") || "Unknown"}</p>)}
      </section>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-white p-4 shadow-sm">
        {step > 0 && <button type="button" className={button} onClick={e => navigate(step - 1, e.currentTarget.form!)}>Back</button>}
        {step < 3 ? <button type="button" className={primary} disabled={step === 2 && pending > 0}
          onClick={e => navigate(step + 1, e.currentTarget.form!)}>Continue to {steps[step + 1]}</button> :
          <button type="button" className={primary} disabled={pending > 0} onClick={() => void run(async () => {
            const profile = { version: 2, career:snapshot.profile?.career, ...serialize(rows), preferences: prefs, worldwideRemote: remote };
            await request("PUT", { revision: snapshot.revision, profile });
            const saved = await request<Snapshot>("GET");
            setSnapshot(saved);
            setRows(saved.profile ? rowsFrom(saved.profile) : []);
            setStep(0);
            setMessage(hosted?"Profile saved to your account.":"Profile saved locally.");
          })}>Save approved profile</button>}
        {step === 2 && pending > 0 && <span>Review pending entries before confirming.</span>}
        <button type="button" className="ml-auto text-red-700" onClick={event => {
          if (!window.confirm("Delete the profile, preferences, saved leads, private application packs, tracking history, reusable answers and unsaved entries?")) return;
          const form = event.currentTarget.form;
          void run(async () => {
            await request("DELETE", { revision: snapshot.revision, confirm: true });
            form?.reset();
            setClearCount(c => c + 1);
            setRows([]);
            setPrefs({}); setRemote(false);
            setSnapshot({ ...snapshot, revision: null, profile: null });
            setStep(0);
            setMessage("Profile cleared.");
          });
        }}>Clear profile</button>
      </div>
    </fieldset>
  </form>;
}
