import {Prepare} from "../../pages/PreparePage";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Match } from "../../../../src/matching/rank";
import { DiscoveryDetailsDrawer } from "./DiscoveryDetailsDrawer";

import type { Analysis } from "../../../../src/analysis/service";

function JobAnalysis({ id, model }: { id: number; model: string }) {
  const [result, setResult] = useState<Analysis>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function analyze() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/analysis/job", { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, confirm: true }) });
      if (!response.ok) throw Error();
      setResult(await response.json());
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2 rounded-lg border border-border p-3">
    <p>Optional · {model}. Sends only the public job title and description to Google. Results are suggestions and do not change your rank.</p>
    <button type="button" disabled={busy} className="text-accent" onClick={analyze}>{busy ? "Analyzing…" : "Analyze this job with Gemini"}</button>
    {failed && <p>Analysis unavailable. Deterministic matching remains active.</p>}
    {result && <p role="status">{result.status} · {result.reason ?? result.claims.length + " suggestions for review"} · {result.rejected} rejected</p>}
    {result?.claims.map((c,i) => <blockquote key={i}><strong>{c.category} · {c.strength} · {c.value}</strong><p>{c.quote}</p></blockquote>)}
  </div>;
}

function Explanation({ item, model }: { item: Match; model: string | null }) {
  const sections = [
    ["Relevant projects", item.projects],
    ["Missing required evidence", item.missingRequired],
    ["Missing preferred evidence", item.missingPreferred],
    ["Conflicts", item.conflicts],
    ["Open questions", item.questions],
    ["Ranking", item.explanations],
  ] as const;
  return <div className="mt-3 space-y-3 border-t border-border pt-3 text-sm">
    <p>{[item.intern && "Internship", item.grad && "Graduate", item.fullTime && "Full-time signal",
      item.providerConflict && "Provider conflict"].filter(Boolean).join(" · ")}</p>
    {sections.map(([label, values]) => values.length > 0 && <p key={label}>
      <strong>{label}</strong> · {values.join(" · ")}</p>)}
    {item.matches.map(m => <div key={m.skill} className="rounded-lg bg-canvas p-3">
      <strong>{m.skill} · {m.requirement.strength}</strong>
      <p>{m.records.map(r => r.kind + " — " + r.record + (r.inference ? " (inferred from " + r.inference + ")" : "")).join(" · ")}</p>
      <blockquote className="mt-1 text-ink-secondary">{m.requirement.excerpt}</blockquote>
    </div>)}
    {model && <JobAnalysis id={item.id} model={model} />}
    <details>
      <summary className="cursor-pointer text-accent">All job evidence ({item.signals.length})</summary>
      {item.signals.map((s, i) => <div key={i} className="mt-3">
        <strong>{s.kind === "skill" ? s.value : s.kind} · {s.strength} · {s.source}</strong>
        <p>{s.excerpt}</p>
      </div>)}
    </details>
  </div>;
}

export function Matches() {
  const [model, setModel] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/analysis/status").then(r => r.json()).then(s => setModel(s.enabled ? s.model : null)).catch(() => setModel(null));
  }, []);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [data, setData] = useState<{ total: number; items: Match[] } | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setData(undefined);
    void fetch("/api/profile/matches?page=" + page, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw Error();
        const result = await response.json();
        if (!controller.signal.aborted) setData(result.data);
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load matches. Check the service and discovery database.");
      });
    return () => controller.abort();
  }, [page]);
  if (error) return <p role="alert">{error}</p>;
  if (data === undefined) return <p role="status">Comparing approved evidence with collected postings…</p>;
  if (data === null) return <p className="rounded-lg border border-border bg-white p-5">
    Save approved entries in <Link className="text-accent" to="/profile">Profile</Link> to see personalized matches.</p>;
  return <section className="space-y-3 text-sm">
    <p className="text-ink-secondary">{data.total} postings · Deterministic ranking · {model ? "AI available on request" : "AI disabled or unavailable"} · Ranked using approved evidence. Coursework alone cannot satisfy a skill requirement. Confirm availability before applying.</p>
    {page===1&&!data.items.some(m=>["RECOMMENDED","NEEDS_REVIEW"].includes(m.decision))&&<p>No current fits confirmed. <Link to="/career" className="text-accent">See alternatives and next steps</Link></p>}
    {data.items.map(item => <article key={item.id} className="space-y-2 break-words rounded-xl border border-border bg-white p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <button className="text-left font-semibold hover:text-accent" onClick={() => setSelected(item.id)}>{item.title}</button>
        <span className="rounded-md bg-canvas px-2 py-1 text-xs font-semibold">{item.decision.replaceAll("_"," ")}</span>
      </div>
      <p>{item.company} · {item.location || item.countries.join(", ") || "Location unknown"}</p>
      <p className="text-ink-secondary">{item.conflicts.join(" · ") || item.matches.map(m => m.skill).join(" · ") || item.explanations.join(" · ")}</p>
      <Prepare job={item.id}/>
      <details><summary className="cursor-pointer text-accent">Why this ranking?</summary><Explanation item={item} model={model} /></details>
    </article>)}
    <div className="flex items-center justify-between">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
    </div>
    {selected !== undefined && <DiscoveryDetailsDrawer postingId={selected} onClose={() => setSelected(undefined)} />}
  </section>;
}
