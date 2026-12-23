import { getDocumentProxy } from "unpdf";
import { randomUUID } from "node:crypto";
import type { Claim, Field } from "./model.js";

const headings: Record<string, Field> = {
  education: "Education", academics: "Education", 学歴: "Education",
  experience: "Employment", employment: "Employment", "work experience": "Employment",
  "professional experience": "Employment", 職歴: "Employment",
  internship: "Internships", internships: "Internships", "internship experience": "Internships",
  projects: "Projects", "personal projects": "Projects", "selected projects": "Projects",
  "open source contributions": "Contributions", contributions: "Contributions", "open source": "Contributions",
  skills: "Technical skills", "technical skills": "Technical skills",
  technologies: "Technical skills", スキル: "Technical skills",
  languages: "Languages", 言語: "Languages", awards: "Achievements",
  achievements: "Achievements", certifications: "Achievements",
  "full name": "Name", name: "Name", location: "Location", availability: "Availability",
  "expected graduation": "Expected graduation",
};

export function compactHeading(label:string){
  const compact=label.replace(/\s/g,"").toLowerCase();
  return Object.keys(headings).find(h=>h.replaceAll(" ","")===compact)??label;
}
export function extractClaims(text: string, ref: string = randomUUID()): Claim[] {
  const claims: Claim[] = [];
  let section: Field | undefined;
  let first = true;
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    if (raw.length > 2000) throw Error("Line too long");
    let line = raw.trim().replace(/^[•*-]\s+/, "");
    if (!line) continue;
    const add = (field: Field, value: string, method: Claim["method"] = "pattern") => {
      if (!value.trim()) return;
      claims.push({ field, value: value.trim(), method, source: "resume",
        reference: ref + " · line " + (index + 1), supportingText: raw,
        basis: "self-reported", review: "unreviewed", sharing: "private" });
      if (claims.length > 300) throw Error("Too many claims");
    };
    const [label] = line.split(/[:：]/);
    const key = compactHeading(label?.trim().toLowerCase() ?? "");
    const heading = Object.hasOwn(headings, key) ? headings[key] : undefined;
    const isFirst = first;
    first = false;
    if (heading) {
      section = heading;
      line = line.slice(label?.length).replace(/^[:：]/, "").trim();
      if (!line) continue;
    }
    if (!heading && /^(?:summary|objective|profile|contact(?: information)?|interests|references|hobbies|resume|curriculum vitae)$/i.test(key)) {
      section = undefined;
      continue;
    }
    const before = claims.length;
    for (const email of line.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []) add("Email", email);
    for (const url of line.match(/(?:https?:\/\/|(?:github|linkedin)\.com\/)[^\s|]+/gi) ?? []) add("Professional link", url);
    const phone = line.replace(/^(?:phone|mobile|tel)\s*:?\s*/i, "").match(/(?:^|[|:]\s*)(\+?\d[\d ()-]{7,20}\d)(?:$|\s*\|)/)?.[1];
    if (phone && phone.replace(/\D/g, "").length >= 10) add("Phone", phone);
    if (isFirst && before !== claims.length && !heading) {
      const prefix = line.split(/[|•]/)[0]?.trim();
      if (prefix && /^[\p{L}\p{M} .’'-]{2,80}$/u.test(prefix)) add("Name", prefix, "inferred");
    }
    const grad = line.match(/(?:expected(?: graduation)?|graduating|卒業予定)\s*[:,-]?\s*((?:[A-Za-z]+\s+)?20\d{2})/i)?.[1];
    if (grad && section !== "Expected graduation") add("Expected graduation", grad);
    if (section === "Employment" && /\bintern(?:ship)?\b|インターン/i.test(line)) {
      add("Internships", line, "inferred");
    } else if (section === "Technical skills" || section === "Languages") {
      for (const item of line.split(/[,;|、]/)) add(section, item, "section");
    } else if (section && (before === claims.length || grad || section === "Projects")) {
      add(section, line, "section");
      if (["Expected graduation", "Name", "Location", "Availability"].includes(section)) section = undefined;
    } else if (isFirst && before === claims.length && /^[\p{L}\p{M} .’'-]{2,80}$/u.test(line)) {
      add("Name", line, "inferred");
    }
  }
  return claims;
}

export async function readResume(bytes: Buffer, kind: "pdf" | "txt"): Promise<string> {
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw Error("Invalid size");
  const pdf = bytes.subarray(0, 5).toString() === "%PDF-";
  if (pdf !== (kind === "pdf")) throw Error("Wrong format");
  let text = "";
  if (!pdf) {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } else {
    const doc = await getDocumentProxy(Uint8Array.from(bytes), { verbosity: 0, useSystemFonts: false });
    try {
      if (doc.numPages > 20) throw Error("Too many pages");
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        let previous: { end: number; y: number } | undefined;
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const x = Number(item.transform[4]);
          const y = Number(item.transform[5]);
          if (previous && item.str) {
            const gap = x - previous.end;
            if (Math.abs(previous.y - y) > Math.max(2, item.height * 0.55)) text += "\n";
            else if (gap > item.height * 2) text += "  ";
            else if (gap > item.height * 0.15 && !text.endsWith(" ")) text += " ";
          }
          text += item.str;
          previous = { end: x + item.width, y };
          if (item.hasEOL) {
            text += "\n";
            previous = undefined;
          }
          if (text.length > 100000) throw Error("Too much text");
        }
        text += "\n";
      }
    } finally { await doc.loadingTask.destroy(); }
  }
  if (text.length > 100000 || /[\x00-\x08\x0e-\x1f]/.test(text) || !/\p{L}/u.test(text)) {
    throw Error("No usable text");
  }
  return text;
}
