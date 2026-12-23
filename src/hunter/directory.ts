import { skills } from "../matching/requirements.js";
import { z } from "zod";
import { countryCodes } from "../profile/countries.js";

const label = z.string().trim().min(1).max(260).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const labels = z.array(label).max(25);
export const publicUrl = z.string().max(1024).refine(raw => {
  try {
    const u = new URL(raw);
    return /^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(raw) && !/[\s\\<>]|%0[ad]/i.test(raw)
      && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname)
      && !/\.(?:local|internal|localhost|home|lan)$/.test(u.hostname)
      && !u.username && !u.password && !u.port && !u.search && !u.hash;
  } catch { return false; }
});
export const domain = (url:string) => new URL(url).hostname.replace(/^www\./,"");
const signal = z.strictObject({
  countries:z.array(z.string().refine(c=>countryCodes.has(c))).max(249).optional(),
  level:z.enum(["Internship","Graduate","Experienced"]).optional(),
  type:z.enum(["Hiring","Internship","Vacancy","Expansion","Launch","Engineering","Open source","Funding"]),
  source:publicUrl, observed:z.iso.datetime(), expires:z.iso.datetime(), excerpt:label,
  confidence:z.enum(["Official","Reported"]), published:z.iso.date().optional(),
}).refine(s=>Date.parse(s.observed)<Date.parse(s.expires) && (!s.published || s.published<=s.observed.slice(0,10)));
export const record = z.strictObject({
  name:label, website:publicUrl, careers:publicUrl.optional(), industry:label,
  focus:label, domains:labels, technologies:labels,
  countries:z.array(z.string().refine(c=>countryCodes.has(c))).max(249),
  locations:labels, sources:z.array(publicUrl).min(1).max(16), observed:z.iso.datetime(),
  verified:z.boolean(), signals:z.array(signal).max(40),
}).refine(c=>{
  const official = (s:string)=>domain(s)===domain(c.website)||domain(s).endsWith("."+domain(c.website));
  return (!c.careers || official(c.careers)) && (!c.verified || c.sources.some(official))
    && c.signals.every(s=>Date.parse(s.observed)<=Date.parse(c.observed) && (s.confidence!=="Official" || official(s.source)));
});
export type Company = z.infer<typeof record>;
export function directory(input:unknown) {
  const rows = z.array(record).max(500).parse(input);
  const names = new Set<string>(), sites = new Set<string>();
  for(const row of rows){
    const name = row.name.normalize("NFKC").toLowerCase();
    const host = domain(row.website);
    if(names.has(name)||sites.has(host)) throw Error("Duplicate company");
    names.add(name);
    sites.add(host);
  }
  return rows;
}

// Accept public organization snapshots from GET /orgs/{org}. No account or contributor data.
export function organizations(input:unknown, observed:string) {
  const org = z.object({login:z.string().regex(/^[a-z0-9-]{1,39}$/i),type:z.literal("Organization"),
    name:label.refine(v=>!v.includes("@")).nullish(),blog:publicUrl.refine(v=>!v.includes("@")),description:label.refine(v=>!v.includes("@")).nullish()});
  return directory(z.array(org).max(100).parse(input).map(o=>({
    name:o.name||o.login, website:o.blog, observed, verified:false, industry:"Unclassified",
    focus:o.description||"Review organization and products", sources:["https://github.com/"+o.login],
    domains:skills(o.description??"").slice(0,25), technologies:[], countries:[], locations:[], signals:[],
  })));
}
