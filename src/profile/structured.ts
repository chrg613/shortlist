import { randomUUID } from "node:crypto";
import { compactHeading,extractClaims } from "./import.js";
import { entitySchema, type Claim, type Entity, type Kind } from "./model.js";

export interface ExtractionProvider {
  extract(text: string): { claims: Claim[]; entities: Entity[] };
}

interface Line { raw: string; value: string; number: number }
const sections: [Kind, RegExp][] = [
  ["Education", /^(?:education(?:al qualifications)?|academics|学歴)$/i],
  ["Experience", /^(?:(?:professional|work|relevant|industry|internship|research) )?(?:experience|employment|internships?|職歴)$/i],
  ["Projects", /^(?:(?:selected|academic|personal|technical|key) )?projects?$/i],
  ["Achievements", /^(?:achievements?|awards?|certifications?|honors?)(?: (?:&|and) (?:achievements|awards|certifications|honors))?$/i],
  ["Skills", /^(?:(?:technical|programming) )?(?:skills|proficiencies|スキル)$/i],
  ["Languages", /^(?:(?:spoken|human|natural) )?(?:languages|言語)$/i],
];
const bullet = /^(?:[•●◦▪‣◆➢\uf0b7]|[-*–]\s+|\d+[.)]\s+)\s*/;
const date = /(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s,/-]+|(?:0?[1-9]|1[0-2])[/.-])?(?:19|20)\d{2}/i;
const range = new RegExp("(" + date.source +
  ")\\s*(?:[-–—−]|to)\\s*(" + date.source + "|present|current|ongoing)", "i");
const tech = /^(?:tech(?:nologies)?(?: stack)?|tools(?: used)?|stack|built with|skills used|technologies used|tech stack used|languages? used)\s*[:：-]\s*/i;
const year = /\b(?:19|20)\d{2}\b/;
const status = /\b(?:in[- ]progress|ongoing|under development|completed)\b/i;
const institution = /\b(?:university|institute|college|school|polytechnic)\b/i;
const role = /\b(?:intern(?:ship)?|engineer|developer|analyst|designer|researcher|assistant|consultant|manager|trainee)\b/i;
const human = /^(english|hindi|japanese|mandarin|chinese|korean|french|german|spanish|portuguese|arabic|italian|russian|tamil|telugu|kannada|marathi|gujarati|bengali|malayalam|punjabi|urdu|odia|assamese|nepali|日本語|英語)(?=$|[\s(:–—-])/i;
const split = (s: string) => s.split(/[,;|、•]/).map(v => v.trim()).filter(Boolean);
const clean = (s: string) => s.replace(/^[\s|,:()–—-]+|[\s|,:()–—-]+$/g, "").trim();
const labels: [string, RegExp][] = [
  ["programmingLanguages", /^(?:programming(?: languages?)?|coding languages?|languages?)$/i],
  ["frameworks", /framework|librar|web development/i],
  ["databases", /database|dbms|data stores/i],
  ["machineLearning", /machine learning|deep learning|\bml\b|\bai\b|data science/i],
  ["developerTools", /developer tools|tools|platform|devops|cloud|version control/i],
  ["coreCS", /core (?:cs|subjects)|cs fundamentals|computer science|concepts/i],
  ["other", /^other/i],
];
function skillGroup(label: string, value: string) {
  const category = labels.find(([, re]) => re.test(label))?.[0];
  if (category && category !== "programmingLanguages") return category;
  if (/tensorflow|keras|pytorch|nlp|scikit|pandas|numpy|machine learning/i.test(value)) return "machineLearning";
  if (/react|angular|vue|express|django|flask|spring|next\.?js|node\.?js|framework/i.test(value)) return "frameworks";
  if (/mysql|postgres|mongodb|redis|sqlite/i.test(value)) return "databases";
  if (/^(?:git|docker|linux|aws|vscode|github)$/i.test(value)) return "developerTools";
  return category ?? (/^(?:c\+\+|c#|c|sql|python|java|javascript|typescript|rust|go|ruby|kotlin)$/i.test(value) ? "programmingLanguages" : "other");
}

function technologyRow(value: string) {
  const tokens = split(value);
  return tech.test(value) || (tokens.length > 1 && !year.test(value) &&
    tokens.every(token => token.length < 32) && tokens.some(token => skillGroup("", token) !== "other"));
}

function groups(kind: Kind, lines: Line[]): Line[][] {
  const result: Line[][] = [];
  let body = false;
  for (const [i, line] of lines.entries()) {
    const v = line.value;
    const next = lines[i + 1]?.value ?? "";
    const last = result.at(-1);
    const prev = lines[i - 1];
    const gap = prev && line.number > prev.number + 1;
    const title = !bullet.test(v) && !tech.test(v) && !(kind === "Projects" && technologyRow(v)) && !/^https?:|^(?:organization|repository|status|result|role|company|location)\s*:/i.test(v)
      && v.length < 145 && !/[.;,]$/.test(v) && !/^[a-z]+\s*$/.test(v);
    let boundary = !last;
    if (kind === "Projects" && title) {
      boundary ||= /^project\s*\d*\s*:/i.test(v) || technologyRow(next) && body ||
        body && (!!gap || /[|–—]| \- /.test(v) || year.test(v) || status.test(v) || bullet.test(next) && /^[A-Z]/.test(v));
    }
    if (kind === "Experience" && title && body) {
      boundary ||= range.test(v) || range.test(next) || role.test(v) && (!!gap || role.test(next)) || /^company:/i.test(v);
    }
    if (kind === "Education" && last && institution.test(v)) {
      boundary ||= last.some(l => institution.test(l.value)) && (!!gap || range.test(v));
    }
    if (kind === "Achievements") {
      boundary ||= bullet.test(v) || !!gap || title && /[|–—]/.test(v) && year.test(v)
        || /^(?:winner|finalist|ranked|secured|awarded|won|achieved|selected|qualified|received|placed)\b/i.test(v)
        || !!prev && /[.!]$/.test(prev.value) && /^[A-Z]/.test(v);
    }
    if (boundary || !last) {
      result.push([line]);
      body = false;
    } else last.push(line);
    body ||= bullet.test(v) || tech.test(v) || kind === "Projects" && (technologyRow(v) || /[|]/.test(v));
  }
  return result;
}

function parseRecord(kind: Kind, lines: Line[], internship: boolean) {
  const head: string[] = [];
  const bullets: string[] = [];
  const technologies: string[] = [];
  let inBody = false;
  for (const { value } of lines) {
    if (tech.test(value) || (kind === "Projects" && head.length && !bullet.test(value) && technologyRow(value))) {
      technologies.push(...split(value.replace(tech, "")));
    } else if (bullet.test(value) && (kind !== "Achievements" || head.length > 0)) {
      bullets.push(value.replace(bullet, ""));
      inBody = true;
    } else if (inBody && kind==="Experience" && range.test(value)) { head.push(value);
    } else if (inBody) {
      bullets[bullets.length - 1] += " " + value;
    } else if (kind === "Achievements" && head.length && !/^(?:organization|result):/i.test(value)) {
      head[head.length - 1] += " " + value;
    } else head.push(value.replace(bullet, ""));
  }
  const header = head.join(" ");
  const sharedYear=header.match(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)\s*[-–—−]\s*((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)\s+(20\d{2})/i);
  const dates = header.match(range) ?? (sharedYear?[sharedYear[0],sharedYear[1]+" "+sharedYear[3],sharedYear[2]+" "+sharedYear[3]]:undefined);
  const parts = head.flatMap(line => line.replace(sharedYear?.[0]??range, "").split(/\s*[|•]\s*|\s+[-–—]\s+|\s{2,}/)).map(clean).filter(Boolean);
  if (kind === "Education") {
    const full = lines.map(l => l.value.replace(bullet, "")).join(" ");
    const [main, courses] = full.split(/(?:relevant |key )?coursework\s*[:：-]?\s*/i);
    const degree = main?.match(/\b(?:[bm]\.?\s?(?:tech|sc|eng|s|e|ca)\b\.?|bachelor(?:'s)?(?: of (?:technology|science|engineering))?|master(?:'s)?(?: of (?:technology|science|engineering))?|ph\.?d\.?)/i);
    const specialization = degree && main?.slice((degree.index ?? 0) + degree[0].length)
      .match(/^\s*(?:in\s+|[-–—,(|:]\s*)?(.+?)(?=\s*(?:[|)]|cgpa|gpa|expected|graduat|(?:19|20)\d\d|$))/i)?.[1];
    const school = parts.find(p => institution.test(p)) ?? parts[0];
    return { institution: school?.replace(/\s+(?:expected|cgpa|gpa)\b.*/i, "").trim(),
      degree: degree?.[0], specialization: specialization ? clean(specialization) || undefined : undefined,
      startYear: dates?.[1]?.match(year)?.[0],
      expectedGraduation: main?.match(/(?:expected(?: graduation)?|graduating|卒業予定)\s*[:,-]?\s*((?:[A-Za-z]+\s+)?20\d{2})/i)?.[1]
        ?? (Number(dates?.[2]?.match(year)?.[0]) > Number(dates?.[1]?.match(year)?.[0]) ? dates?.[2]?.match(year)?.[0] : undefined),
      cgpa: main?.match(/\b(?:cgpa|gpa)\s*[:=-]?\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/i)?.[1],
      location: main?.match(/location:\s*([^|]+)/i)?.[1] ?? parts.find(p => /^[\p{L} .]+,\s*[\p{L} .]+$/u.test(p) && !institution.test(p)),
      coursework: courses ? split(courses) : [] };
  }
  if (kind === "Experience") {
    const workMode = header.match(/\b(?:remote|hybrid|on[- ]?site)\b/i)?.[0];
    const fragments = parts.map(p => clean(p.replace(/\b(?:remote|hybrid|on[- ]?site)\b/i, "").replace(/^(?:role|company):\s*/i, "")))
      .flatMap(p => p.split(/\s+at\s+|\s+@\s+/i)).filter(Boolean);
    const job = fragments.find(p => role.test(p));
    return { company: fragments.find(p => p !== job), role: job,
      employmentType: internship || /\bintern(?:ship)?\b/i.test(header) ? "Internship" : header.match(/\b(?:full[- ]time|part[- ]time|contract)\b/i)?.[0],
      workMode, startDate: dates?.[1], endDate: dates?.[2], responsibilities: bullets, technologies };
  }
  const organization = head.find(h => /^organization:/i.test(h))?.replace(/^organization:\s*/i, "");
  const url = header.match(/https?:\/\/(?:www\.)?(?:github|gitlab|bitbucket)\.[^\s|]+/i)?.[0];
  const segments = parts.map(p => clean(p.replace(year, "").replace(status, "").replace(url ?? "", "")))
    .filter(p => p && !/^(?:organization|repository|result|status):/i.test(p));
  const name = segments.shift()?.replace(/^project\s*\d*\s*:\s*/i, "") || undefined;
  const recordYear = header.match(year)?.[0];
  if (kind === "Achievements") return {
    title: name, year: recordYear, organization: organization ?? segments[0],
    result: header.match(/(?:result:\s*|^)(winner|finalist|rank\s*#?\d+|[1-9]\d*(?:st|nd|rd|th) place)/i)?.[1] ?? head.find(h => /^result:/i.test(h))?.slice(7).trim(),
    description: bullets.concat(segments.slice(1)),
  };
  const subtitle = segments.filter(s => {
    if (!technologyRow(s) && skillGroup("", s) === "other") return true;
    technologies.push(...split(s.replace(tech, "")));
    return false;
  }).join(" · ");
  return { name, subtitle: subtitle || undefined, year: recordYear, status: header.match(status)?.[0],
    technologies, description: bullets, organization, repositoryUrl: url };
}

export const deterministic: ExtractionProvider = {
  extract(text) {
    const ref = randomUUID();
    const source = text.split(/\r\n?|\n/);
    const contacts = source.map(() => "");
    const entities: Entity[] = [];
    const skills: Record<string, string[]> = {};
    const skillLines: Line[] = [];
    let kind: Kind | undefined;
    let lines: Line[] = [];
    let internship = false;
    let category = "";

    function emit(section: Kind, details: unknown, block: Line[]) {
      const start = block[0]!.number;
      const end = block.at(-1)!.number;
      const evidence = { source: "resume", reference: ref + " · lines " + start + "–" + end,
        supportingText: source.slice(start - 1, end).join("\n") };
      entities.push(entitySchema.parse({ kind: section, details, evidence: [evidence],
        method: section === "Education" && (details as {expectedGraduation?: string}).expectedGraduation && !/expected|graduating|卒業予定/i.test(evidence.supportingText) ? "inferred" : "section", review: "unreviewed", sharing: "private", basis: "self-reported" }));
      if (entities.length > 300) throw Error("Too many records");
    }
    function flush() {
      if (kind && lines.length) {
        for (const group of groups(kind, lines)) emit(kind, parseRecord(kind, group, internship), group);
      }
      lines = [];
    }

    for (const [index, raw] of source.entries()) {
      if (raw.length > 2000) throw Error("Line too long");
      let value = raw.trim();
      if (!value) continue;
      const label = value.split(/[:：]/)[0]!.trim();
      const section = sections.find(([, pattern]) => pattern.test(label) || pattern.test(compactHeading(label)))?.[0];
      const skillLabel = labels.some(([, pattern]) => pattern.test(label)) && /[:：]/.test(value);
      if (section) {
        flush();
        kind = section;
        internship = /internship/i.test(label);
        category = section === "Languages" ? "Languages" : "";
        value = value.slice(label.length).replace(/^[:：]/, "").trim();
        if (!value) continue;
      } else if (/^(?:summary|objective|profile|contact(?: information)?|interests|references|hobbies|availability|name|professional links?|contributions|open source contributions|location|leadership|extracurricular activities|positions of responsibility)$/i.test(label)
        && !(kind === "Education" && /^location$/i.test(label))) {
        flush();
        kind = undefined;
      }
      const line = { raw, value, number: index + 1 };
      if (!kind) {
        contacts[index] = raw;
      } else if (kind === "Skills" || kind === "Languages") {
        if (!section && skillLabel) {
          category = label;
          value = value.slice(label.length + 1);
        }
        let technical = false;
        for (const item of split(value.replace(bullet, ""))) {
          const language = item.match(human)?.[1];
          if (language && !/^programming/i.test(category)) {
            const proficiency = clean(item.slice(language.length));
            emit("Languages", { language, proficiency: proficiency || undefined }, [line]);
          } else {
            const bucket = skillGroup(category, item);
            const list = skills[bucket] ??= [];
            if (!list.includes(item)) list.push(item);
            technical = true;
          }
        }
        if (technical) skillLines.push(line);
      } else lines.push(line);
    }
    flush();
    if (skillLines.length) {
      emit("Skills", skills, [skillLines[0]!]);
      entities.at(-1)!.evidence = skillLines.map(line => ({ source: "resume",
        reference: ref + " · line " + line.number, supportingText: line.raw }));
    }
    return { claims: extractClaims(contacts.join("\n"), ref), entities };
  },
};
