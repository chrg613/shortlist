import { useState } from "react";
import type { Inspection, RepoPage } from "../../../src/profile/github";
import { button, primary, EvidenceSummary, type Row } from "./ProfileReview";
import { matchProject, repoKey, suggestedLogin } from "./githubMatch";

async function github<T>(body: object): Promise<T> {
  const res = await fetch("/api/profile/github", { method: "POST", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = await res.json();
  if (!res.ok) throw Error(payload.error?.message ?? "GitHub unavailable.");
  return payload.data as T;
}
const control = "min-w-0 rounded-lg border border-border bg-white px-3 py-2";
function Repo({ info }: { info: Inspection["info"] }) {
  return <div className="min-w-0 break-words">
    <strong>{info.id}</strong>
    <p>{info.description || "No description"}</p>
    <p className="text-xs text-ink-secondary">{info.language ?? "Language unknown"} · Updated {info.updated.slice(0,10)} · {info.fork ? "Fork" : "Not a fork"} · {info.archived ? "Archived" : "Not archived"}</p>
    <p className="break-all text-xs text-ink-secondary">{info.url}</p>
  </div>;
}

function Proposal({ result, rows, apply, dismiss }: {
  result: Inspection; rows: Row[]; apply: (row: Row) => void; dismiss: () => void;
}) {
  const { info, evidence, warnings } = result;
  const projects = rows.filter(r => r.section === "Projects" && r.review !== "rejected");
  const match = matchProject(info.id, projects.map(p => ({ id: p.id, name: String(p.values.name ?? ""), link: String(p.values.repositoryUrl ?? "") })));
  const [target, setTarget] = useState(match.target);
  const [selected, setSelected] = useState<string[]>([]);
  const existing = projects.find(p => p.id === target);
  const linked = projects.some(p => p.evidence.some(e => e.source === "github" && repoKey(e.reference) === info.id.toLowerCase()));
  const url = String(existing?.values.repositoryUrl ?? "");
  const conflict = !!url && repoKey(url) !== info.id.toLowerCase();
  const current = Array.isArray(existing?.values.technologies) ? existing.values.technologies : [];
  const overlap = [...new Set(evidence.signals.map(s => s.technology))].filter(t =>
    current.some(value => value.toLowerCase() === t.toLowerCase()));
  const name = info.id.split("/")[1]!;
  function stage() {
    const values = { ...(existing?.values ?? { name }) };
    if (!url) values.repositoryUrl = info.url;
    if (selected.length) values.technologies = [...new Set([...current, ...selected])];
    apply({ id: existing?.id ?? crypto.randomUUID(), section: "Projects", review: "unreviewed", method: "corrected",
      values, evidence: [...(existing?.evidence ?? []), { ...evidence, confirmedExperience: selected, addedTechnologies: selected.filter(t => !current.includes(t)) }],
      ...(existing ? { previous: existing } : {}) });
    dismiss();
  }
  return <article className="space-y-3 rounded-lg border border-border p-4">
    <Repo info={info} />
    {warnings.map(w => <p key={w} className="text-amber-800">{w}</p>)}
    <EvidenceSummary evidence={evidence} />
    {linked ? <p>Already linked or pending review.</p> : <>
      <label className="block">Project · {match.reason}
        <select aria-label="Destination project" className={control + " block w-full"} value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">Create project · {name}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.values.name ?? p.values.repositoryUrl ?? "Untitled project"}</option>)}
        </select>
      </label>
      {existing && <div className="break-words rounded-lg bg-canvas p-3"><strong>Existing profile</strong>
        {Object.entries(existing.values).map(([key,value]) => <p key={key}>{key} · {Array.isArray(value) ? value.join(", ") : value}</p>)}</div>}
      {overlap.length > 0 && <p>Also listed on this project · {overlap.join(", ")}</p>}
      {conflict && <p role="alert">Different repository URL. Choose another project or create a new one. The existing URL will be kept.</p>}
      {existing?.previous && <p>Review the pending link first.</p>}
      <p>Proposed additions · {existing ? "Repository evidence" : name + " and repository evidence"}{!url && " · " + info.url}</p>
      <p className="font-semibold">Confirm your own contribution · {selected.length} selected</p>
      <p>Select only technologies you personally used. Leave all unchecked to attach evidence alone.</p>
      <div className="flex flex-wrap gap-2">{[...new Set(evidence.signals.map(s => s.technology))].map(t =>
        <label key={t} className="max-w-full break-all rounded-lg bg-accent-soft px-2 py-1">
          <input type="checkbox" checked={selected.includes(t)} onChange={e => setSelected(e.target.checked ? [...selected,t] : selected.filter(x => x !== t))} /> {t}
        </label>)}</div>
      <button type="button" className={primary} disabled={conflict || !!existing?.previous || (!!target && !existing)}
        onClick={stage}>{existing ? "Link for review" : "Create for review"}</button>
    </>}
    <button type="button" className={button + " ml-2"} onClick={dismiss}>{linked ? "Dismiss" : "Reject suggestion"}</button>
  </article>;
}

export function GithubPanel({ rows, apply }: { rows: Row[]; apply: (row: Row) => void }) {
  const [login, setLogin] = useState("");
  const [user, setUser] = useState<RepoPage["user"]>(null);
  const [repos, setRepos] = useState<RepoPage["repos"]>([]);
  const [next, setNext] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [external, setExternal] = useState("");
  const [results, setResults] = useState<Inspection[]>([]);
  const [progress, setProgress] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const suggestions = [...new Set(rows.filter(r => r.review !== "rejected" && r.claim?.field === "Professional link")
    .map(r => suggestedLogin(String(r.values["Professional link"]))).filter(Boolean))];
  function reset(value: string) {
    setLogin(value); setUser(null); setRepos([]); setSelected([]); setResults([]); setNext(0); setIssues([]); setExternal("");
  }
  async function load(page: number) {
    setIssues([]); setProgress("Loading public repositories · page " + page);
    try {
      const data = await github<RepoPage>({ action: "list", login: login.trim(), page });
      if (data.user) setUser(data.user);
      setRepos(old => [...new Map([...(page === 1 ? [] : old), ...data.repos].map(r => [r.id, r])).values()]);
      setNext(data.more ? page + 1 : 0);
    } catch (err) { setIssues([err instanceof Error ? err.message : "Cannot connect."]); }
    finally { setProgress(""); }
  }
  const ids = [...new Set([...selected, external.trim()].filter(Boolean))];
  async function inspect() {
    setIssues([]);
    for (const [index, id] of ids.entries()) {
      setProgress("Analyzing " + (index + 1) + " of " + ids.length + " · " + id);
      try {
        const result = await github<Inspection>({ action: "inspect", login: login.trim(), id });
        setResults(old => [...old.filter(r => r.info.id !== result.info.id), result]);
        if (result.warnings.some(w => w.includes("Retry after"))) {
          if (index + 1 < ids.length) setIssues(old => [...old, "Limit reached. Skipped " + ids.slice(index + 1).join(", ")]);
          break;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Analysis failed";
        setIssues(old => [...old, id + " · " + message]);
        if (message.includes("Retry after")) break;
      }
    }
    setProgress("");
  }
  return <section className="space-y-3 rounded-xl border border-border bg-white p-5">
    <h2 className="text-lg font-semibold">GitHub · optional</h2>
    <p>Connect to list public repositories. GitHub receives your username and selected repository names. No sign-in or private access.</p>
    <fieldset className="min-w-0 space-y-3" disabled={!!progress}>
      {suggestions.map(s => <button key={s} type="button" className={button} onClick={() => reset(s!)}>Use @{s}</button>)}
      <div className="flex flex-wrap gap-2">
        <input className={control} placeholder="GitHub username" aria-label="GitHub username" value={login} onChange={e => reset(e.target.value)} />
        <button type="button" className={button} disabled={!login.trim()} onClick={() => load(1)}>Connect GitHub</button>
      </div>
      {user && <>
        <p>{user.name ?? user.login} · @{user.login} · {user.public_repos} public repositories</p>
        <div className="max-h-80 overflow-auto">{repos.map(r =>
          <label key={r.id} className="flex items-start gap-3 border-t border-border py-3">
            <input type="checkbox" aria-label={r.id} checked={selected.includes(r.id)}
              onChange={e => setSelected(e.target.checked ? [...selected,r.id] : selected.filter(id => id !== r.id))} />
            <Repo info={r} />
          </label>)}</div>
        {!!next && <button type="button" className={button} onClick={() => load(next)}>Load more</button>}
        <label className="block">Other public contribution repository
          <input className={control + " block w-full"} placeholder="owner/repository" value={external} onChange={e => setExternal(e.target.value)} />
        </label>
        <button type="button" disabled={!ids.length || ids.length > 4} className={primary} onClick={inspect}>Analyze selected ({ids.length})</button>
        <p className="text-xs text-ink-secondary">Select up to four. Each can use up to 14 public API requests. Results may be cached for five minutes.</p>
      </>}
    </fieldset>
    <p role="status">{progress}</p>
    {issues.map(issue => <p role="alert" key={issue}>{issue}</p>)}
    {results.map(result => <Proposal key={result.info.id} result={result} rows={rows} apply={apply}
      dismiss={() => setResults(old => old.filter(r => r !== result))} />)}
  </section>;
}
