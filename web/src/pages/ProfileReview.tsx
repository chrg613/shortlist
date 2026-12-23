import type { GithubEvidence } from "../../../src/profile/signals";
import { useState } from "react";
import type { Claim, Entity, Field, Kind } from "../../../src/profile/model";

type Values = Record<string, string | string[]>;
type Layout = { key: string; list: boolean }[];
export type Layouts = Record<Kind, Layout>;
export interface Row {
  id: string;
  section: Kind | "Contact" | "Previous entries";
  values: Values;
  review: Claim["review"];
  evidence: Entity["evidence"];
  method: Claim["method"];
  claim?: Claim;
  previous?: Row;
}
export const contacts: Field[] = ["Name", "Email", "Phone", "Location", "Professional link", "Availability", "Contributions", "Expected graduation"];
export function rowsFrom(data: { claims: Claim[]; entities?: Entity[] }): Row[] {
  const rows: Row[] = data.claims.map(claim => ({
    id: crypto.randomUUID(), claim, values: { [claim.field]: claim.value },
    section: contacts.includes(claim.field) ? "Contact" : "Previous entries",
    method: claim.method, review: claim.review,
    evidence: [{ source: claim.source === "manual" ? "manual" : "resume", reference: claim.reference,
      ...(claim.supportingText ? { supportingText: claim.supportingText } : {}) }],
  }));
  for (const entity of data.entities ?? []) rows.push({
    id: crypto.randomUUID(), section: entity.kind, values: entity.details as Values,
    method: entity.method, review: entity.review, evidence: entity.evidence,
  });
  return rows;
}
export function cleaned(values: Values): Values {
  const result: Values = {};
  for (const [key, value] of Object.entries(values)) {
    const next = Array.isArray(value) ? value.map(v => v.trim()).filter(Boolean) : value.trim();
    if (next.length) result[key] = next;
  }
  return result;
}
export function serialize(rows: Row[]) {
  const claims: Claim[] = [];
  const entities = [];
  const rejected = new Set(rows.filter(r => r.review === "rejected").flatMap(r => r.evidence.map(e => e.supportingText)));
  for (const row of rows.filter(r => r.review === "approved")) {
    const details = cleaned(row.values);
    if (row.claim) {
      const claim = { ...row.claim, value: String(details[row.claim.field]), method: row.method, review: row.review };
      if (rejected.has(claim.supportingText)) delete claim.supportingText;
      claims.push(claim);
    } else {
      const evidence = row.evidence.map(e => e.source !== "github" && rejected.has(e.supportingText) ? { source: e.source, reference: e.reference } : e);
      entities.push({ kind: row.section, details, evidence, method: row.method, review: row.review,
        basis: "self-reported", sharing: "private" });
    }
  }
  return { claims, entities };
}

export const label = (key: string) => key === "cgpa" ? "CGPA" : key === "coreCS" ? "Core CS" :
  key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
export function title(row: Row) {
  const values = cleaned(row.values);
  if (row.section === "Skills") return Object.values(values).flat().length + " technical skills";
  return Object.values(values).flat().slice(0, row.section === "Experience" ? 2 : 1).join(" · ") || "New entry";
}
export const button = "rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium hover:bg-canvas disabled:opacity-50";
export const primary = "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-40";
const control = "mt-1 w-full min-w-0 rounded-md border border-border bg-white px-3 py-2 text-sm";
function Chips({ items, name, update }: { items: string[]; name: string; update: (list: string[]) => void }) {
  const [draft, setDraft] = useState("");
  function add() {
    const additions = draft.split(",").map(x => x.trim()).filter(Boolean);
    if (additions.length) update([...new Set([...items, ...additions])]);
    setDraft("");
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">{items.map((item, i) =>
      <button type="button" key={i} aria-label={"Remove " + item} onClick={() => update(items.filter((_, j) => i !== j))}
        className="max-w-full break-all rounded-full bg-accent-soft px-3 py-1 text-sm text-accent">{item} ×</button>)}</div>
    <input className={control} aria-label={name} value={draft} placeholder="Add skills, separated by commas"
      onChange={e => setDraft(e.target.value)} onBlur={add} onKeyDown={e => {
        if (e.key === "Enter") { e.preventDefault(); add(); }
      }} />
  </div>;
}

function merge(first: Row, second: Row): Row {
  const values = { ...first.values };
  for (const [key, value] of Object.entries(second.values)) {
    const original = values[key];
    values[key] = Array.isArray(value) ? [...new Set([...(Array.isArray(original) ? original : []), ...value])]
      : original && original !== value ? original + " / " + value : value;
  }
  return { ...first, values, method: first.method==="inferred"||second.method==="inferred"?"inferred":"corrected", review: "unreviewed", evidence: [...new Map([...first.evidence, ...second.evidence].map(e => [e.reference, e])).values()] };
}

export function EvidenceSummary({ evidence }: { evidence: GithubEvidence }) {
  return <div className="space-y-2 break-words text-sm">
    <p>Commit attribution for @{evidence.login} · {evidence.attribution}</p>
    <details><summary className="cursor-pointer text-accent">Repository sources and technical details</summary>
    <p className="break-all">{evidence.reference} · {evidence.retrievedAt}</p>
    <p>{evidence.fork ? "Fork" : "Not a fork"}{evidence.parent && " of " + evidence.parent}
      {evidence.archived && " · Archived"} · {evidence.reference.split("/")[3]?.toLowerCase() === evidence.login.toLowerCase() ? "Account repository" : "External owner"}</p>

    <p className="text-xs text-ink-secondary">Only commits attributed by GitHub are counted ({evidence.commits.length} sampled). The default branch sample may omit contributions. Ownership and author matches do not prove sole authorship, specific features or proficiency.</p>
    {evidence.commits.length > 0 && <details><summary>Commit references</summary>
      {evidence.commits.map(c => <p key={c.sha} className="break-all">{evidence.reference}/commit/{c.sha} {c.date}</p>)}
    </details>}
    {[...new Set(evidence.signals.map(s => s.file))].map(file => {
      const signals = evidence.signals.filter(s => s.file === file);
      return <p key={file}><strong>{file} · {signals[0]?.type}</strong> · {signals.map(s =>
        s.technology + (s.bytes === undefined ? "" : " (" + s.bytes + " bytes)")).join(", ")}</p>;
    })}
    </details>
    {!!evidence.confirmedExperience.length && <p>Candidate confirmed · {evidence.confirmedExperience.join(", ")}</p>}
  </div>;
}

export function Review({ rows, layouts, change }: { rows: Row[]; layouts: Layouts; change: (rows: Row[]) => void }) {
  const [open, setOpen] = useState<string[]>([]);
  const [selection, setSelection] = useState("Name");
  const [mergeFrom, setMergeFrom] = useState("");
  const kinds = Object.keys(layouts) as Kind[];
  function add() {
    const id = crypto.randomUUID();
    const isField = contacts.includes(selection as Field);
    const row: Row = { id, section: isField ? "Contact" : selection as Kind,
      review: "unreviewed", method: "manual", values: {},
      evidence: [{ source: "manual", reference: "Manual entry" }] };
    if (isField) row.claim = { field: selection as Field, value: "", method: "manual", reference: "Manual entry",
      review: "unreviewed", source: "manual", basis: "self-reported", sharing: "private" };
    change([...rows, row]);
    setOpen([...open, id]);
  }
  const missing = kinds.filter(k => !rows.some(row => row.section === k && row.review !== "rejected"));
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <select className={button} aria-label="New entry section" value={selection} onChange={e => setSelection(e.target.value)}>
        {[...contacts, ...kinds].map(k => <option key={k}>{k}</option>)}
      </select>
      <button type="button" className={button} onClick={add}>Add entry</button>
      <span className="text-xs text-ink-secondary">Blank fields stay unknown. All sections are optional.</span>
    </div>
    {missing.length > 0 && <p className="text-ink-secondary">No entries yet · {missing.join(", ")}</p>}
    {(["Contact", ...kinds, "Previous entries"] as Row["section"][]).map(section => {
      const group = rows.filter(r => r.section === section);
      if (!group.length) return null;
      const pending = group.filter(r => r.review === "unreviewed");
      const valid = (r: Row) => Object.keys(cleaned(r.values)).length > 0;
      return <section key={section} aria-label={section} className="rounded-xl border border-border bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">{section} <span className="ml-1 text-sm font-normal text-ink-muted">{group.length}</span></h2>
          <button type="button" className="font-medium text-accent disabled:text-ink-muted"
            disabled={!pending.length || !pending.every(valid)} onClick={() => change(rows.map(r =>
              pending.includes(r) ? { ...r, review: "approved" } : r))}>Approve section</button>
        </header>
        {section === "Previous entries" && <p className="p-4">Saved in the original format. These entries remain separate from structured records.</p>}
        {group.map(row => {
          const expanded = open.includes(row.id);
          const replace = (patch: Partial<Row>) => change(rows.map(r => r === row ? { ...r, ...patch } : r));
          const edit = (key: string, value: string | string[]) => replace({ values: { ...row.values, [key]: value },
            method: row.method === "manual" ? "manual" : row.method==="inferred"&&section==="Education"&&key!=="expectedGraduation"?"inferred":"corrected", review: "unreviewed" });
          const fields = row.claim ? [{ key: row.claim.field, list: false }] : layouts[section as Kind];
          return <article key={row.id} className="border-b border-border-subtle p-4 last:border-0">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" aria-expanded={expanded} className="min-w-0 flex-[1_1_230px] break-words text-left font-medium"
                onClick={() => setOpen(expanded ? open.filter(id => id !== row.id) : [...open, row.id])}>
                <span className="mr-2 text-accent">{expanded ? "−" : "+"}</span>
                {row.claim && row.claim.field + " · "}{title(row)}
                <span className="mt-1 block text-xs font-normal text-ink-secondary">
                  {["degree","expectedGraduation","employmentType","workMode","startDate","endDate","year","status","organization","technologies","proficiency"]
                    .map(k => row.values[k]).filter(x => x?.length).flat().join(" · ")}
                </span>
              </button>
              {row.previous && <span className="text-xs text-accent">Reject to restore original</span>}
              <span className={row.review === "approved" ? "text-emerald-700" : "text-ink-muted"}>{row.review}</span>
              {row.method==="inferred"&&section==="Education"&&row.values.expectedGraduation&&
                <button type="button" className={button} onClick={()=>replace({method:"corrected",review:"approved"})}>Confirm graduation {row.values.expectedGraduation} and approve</button>}
              <button type="button" className={button} disabled={!valid(row) || row.review === "approved"} onClick={() => replace({ review: "approved" })}>Approve</button>
              <button type="button" className="text-red-700 disabled:opacity-40" disabled={row.review === "rejected"} onClick={() => row.previous ? change(rows.map(r => r === row ? row.previous! : r)) : replace({ review: "rejected" })}>Reject</button>
            </div>
            {expanded && <div className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">{fields.map(({ key, list }) => {
                const value = row.values[key];
                const items = Array.isArray(value) ? value : [];
                return <div key={key} className={list ? "sm:col-span-2" : ""}>
                  <div className="text-xs font-medium text-ink-secondary">{label(key)}{list && section !== "Skills" && " · one per line"}</div>
                  {section === "Skills" ? <Chips name={label(key)} items={items} update={v => edit(key, v)} /> :
                    <textarea aria-label={label(key)} className={control} placeholder="Unknown" rows={list ? Math.max(2, items.length) : 1}
                      value={list ? items.join("\n") : value ?? ""} onChange={e => edit(key, list ? e.target.value.split("\n") : e.target.value)} />}
                </div>;
              })}</div>
              {row.method === "inferred" && <p>The inferred graduation year is excluded from resumes and eligibility until you confirm or correct it.</p>}
              {row.evidence.map((source,i) => source.source === "github" && <fieldset key={i} className="min-w-0 rounded-lg border border-border p-3">
                <legend className="text-sm font-medium">GitHub · confirm your own experience</legend>
                <p className="break-all">{source.reference}</p>
                <p className="text-xs text-ink-secondary">Select only what you personally used. Unchecking removes GitHub credit and technologies added by this import. Check older project fields separately.</p>
                <div className="mt-2 flex flex-wrap gap-2">{[...new Set([...source.confirmedExperience, ...source.signals.map(s => s.technology)])].map(tech =>
                  <label key={tech} className="max-w-full break-all rounded-lg bg-accent-soft p-2">
                    <input type="checkbox" checked={source.confirmedExperience.includes(tech)} onChange={event => {
                      const confirmedExperience = event.target.checked ? [...source.confirmedExperience,tech] : source.confirmedExperience.filter(x => x !== tech);
                      const current = Array.isArray(row.values.technologies) ? row.values.technologies : [];
                      const added = new Set(source.addedTechnologies);
                      let technologies = current;
                      if (event.target.checked && !current.includes(tech)) {
                        added.add(tech);
                        technologies = [...current,tech];
                      } else if (!event.target.checked && added.delete(tech)) {
                        technologies = current.filter(t => t !== tech);
                      }
                      replace({ values: { ...row.values, technologies },
                        evidence: row.evidence.map((item,j) => j === i ? { ...source, confirmedExperience, addedTechnologies: [...added] } : item),
                        review: "unreviewed", method: "corrected" });
                    }} /> {tech}
                  </label>)}</div>
              </fieldset>)}
              <details className="rounded-lg bg-canvas p-3 text-xs text-ink-secondary">
                <summary>Source evidence · {row.method}</summary>
                {row.evidence.map((e,i) => e.source === "github" ? <EvidenceSummary key={i} evidence={e} /> : <p key={i} className="mt-2 whitespace-pre-wrap break-words">{e.source} · {e.reference.split(" · ").at(-1)}{"\n"}{e.supportingText}</p>)}
              </details>
              {!row.claim && !group.some(r => r.previous) && <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={button} onClick={() => {
                  const id = crypto.randomUUID();
                  const copy: Row = { ...row, id, review: "unreviewed", method: row.method==="inferred"?"inferred":"corrected" };
                  const values = { ...row.values };
                  const rest: Values = {};
                  for (const [key, value] of Object.entries(values)) {
                    if (Array.isArray(value) && value.length > 1) {
                      values[key] = value.slice(0, 1);
                      rest[key] = value.slice(1);
                    }
                  }
                  change(rows.flatMap(r => r !== row ? [r] : [{ ...copy, id: row.id, values }, { ...copy, values: rest }]));
                  setOpen([...open, id]);
                }}>Split into two</button>
                {group.length > 1 && <><select aria-label="Merge with" className={button + " max-w-full"} value={mergeFrom}
                  onChange={e => setMergeFrom(e.target.value)}>
                  <option value="">Merge with…</option>
                  {group.filter(r => r !== row).map(r => <option key={r.id} value={r.id}>{title(r)}</option>)}
                </select>
                <button type="button" className={button} disabled={!group.some(r => r !== row && r.id === mergeFrom)}
                  onClick={() => {
                    const other = group.find(r => r.id === mergeFrom)!;
                    change(rows.filter(r => r !== other).map(r => r === row ? merge(row, other) : r));
                    setMergeFrom("");
                  }}>Merge</button></>}
                <p className="text-xs text-ink-muted">Splitting moves extra list items into a second card. Edit both before approving.</p>
              </div>}
            </div>}
          </article>;
        })}
      </section>;
    })}
  </div>;
}
