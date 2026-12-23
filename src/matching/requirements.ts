export interface Posting {
  id: number; title: string; company: string; description: string; departments: string[];
  countries: string[]; location: string; mode: string; type: string; stage: string;
  metadata: Record<string, unknown>; url: string | null; requisition: string | null; externalId: string;
  provider?: string; board?: string; blocked?: boolean; applied?: boolean; closed?: boolean;
}
export type Strength = "required" | "preferred" | "descriptive" | "ambiguous" | "inferred";
export interface Signal {
  kind: string; value: string; strength: Strength; excerpt: string; source: string;
}

const aliases = [
  "JavaScript|JS", "TypeScript|TS", "PostgreSQL|Postgres", "Java", "C++|C＋＋", "C#", "C", "Python", "SQL",
  "Rust", "Go|Golang", "Kotlin", "Swift", "Ruby", "PHP", "Scala", "R", "Bash", "Linux", "Git", "Docker",
  "Kubernetes|K8s", "AWS", "GCP", "Azure", "Redis", "MongoDB", "MySQL", "SQLite", "Kafka", "Spark",
  "React|React.js", "Node.js|NodeJS", "Vue|Vue.js", "Angular", "Spring Boot", "Django", "Express|Express.js", "Flask", "FastAPI",
  "LLM|LLMs|large language models|大規模言語モデル", "CUDA", "OpenCV", "PyTorch", "TensorFlow", "NumPy", "pandas", "ROS", "Unity", "Unreal Engine",
  "Machine learning|ML|機械学習", "Computer vision|コンピュータビジョン|画像認識", "Deep learning|深層学習",
  "NLP|Natural language processing|自然言語処理", "GIS|geospatial|地理情報", "Mapping|地図作成", "SLAM", "LiDAR",
  "Backend|back-end|バックエンド", "Frontend|front-end|フロントエンド", "Distributed systems|分散システム",
  "Data structures|データ構造", "Algorithms|アルゴリズム", "Programming|プログラミング", "Debugging|Debugged|Debug|Troubleshooting", "Excel", "API|APIs",
  "3D Gaussian Splatting|3DGS|Gaussian splatting", "3D reconstruction|3D再構成", "3D graphics|3DCG", "Game development|ゲーム制作", "Computer graphics", "Networking", "Robotics", "Mathematics|数学",
];
const lookup = new Map(aliases.flatMap(group => group.split("|").map(alias =>
  [alias.toLowerCase(), group.split("|")[0]!] as const)));
const tokens = new RegExp("(?<![a-z0-9_+#])(?:" + [...lookup.keys()].sort((a,b) => b.length - a.length)
  .map(t => t.replace(/[.+#]/g, "\\$&")).join("|") + ")(?![a-z0-9_+#])", "gi");
export function skills(text: string) {
  const matches = text.normalize("NFKC").match(tokens) ?? [];
  return [...new Set(matches.filter(t => !/^(?:go|r|c)$/i.test(t) || /^(?:Go|R|C)$/.test(t))
    .map(t => lookup.get(t.toLowerCase())!))];
}
const internship = /\bintern(?:ship)?s?\b|インターン/i;
const graduate = /\b(?:new grad(?:uate)?s?|graduate (?:engineer|program|developer)|university graduate)\b|新卒/i;
const required = /^(?:minimum |basic |required )?(?:required|requirements?|qualifications?|required skills|must[- ]haves?|what it takes|what you need|eligibility|必須.*|必要な条件.*|応募資格|応募条件)$/i;
const preferred = /^(?:preferred(?: qualifications| skills)?|nice[- ]to[- ]haves?|bonus|歓迎.*|望ましい.*)$/i;
const descriptive = /^(?:about\b.*|perks|benefits|responsibilities|example projects?|our technology|company overview|what you['’]ll (?:do|gain)|what we (?:offer|value)|our (?:stack|team)|why .+|業務内容|仕事内容|諸条件|会社概要)$/i;
const patterns: [string, RegExp][] = [
  ["experience", /\d+(?:\+|[-–]\d+)?\s*(?:years?|yrs?)\b.{0,55}(?:experience|working)|\d+\+?\s*(?:years?|yrs?)\s+(?:in|building|developing)\b|experience.{0,30}\d+\+? years?|(?:prior|previous) internships?\b|実務経験|経験.{0,8}\d+年|[0-9]+年以上/i],
  ["education", /\b(?:bachelors?|masters?|m\.?tech|m\.?sc|degree|ph\.?d|doctorate|postgraduate|university|college|undergraduate|enrolled|pursuing|students?)\b|学生|大学|学位|在学|学士|修士|博士/i],
  ["language", /\b(?:Japanese|English|Hindi|JLPT|N[1-5]|TOEIC)\b|日本語|英語|日本語能力試験/i],
  ["duration", /\b\d+(?:\s*[-–~]\s*\d+)?[- ]?(?:weeks?|months?)\b|\d+\s*(?:週間|[ヶかカ]月)/i],
  ["compensation", /stipend|salary|remuneration|compensation|₹|¥|\b[A-Z]{3}\s*\d|月給|時給|年収|日当|\d+円/i],
  ["return offer", /\bPPO\b|pre[- ]placement offer|return offer|convert.{0,25}full[- ]time|正社員登用|内定直結/i],
  ["authorization", /sponsor(?:ship|ed)?|visa|work (?:authorization|permit)|authorized to work|right to work|ビザ|就労|在留資格/i],
  ["arrangement", /full[- ]?time|part[- ]?time|remote|on[- ]?site|hybrid|in person|リモート|来社|出社|フルタイム/i],
  ["interest", /interest in|興味|関心/i],
  ["eligibility", /internship|new grad|graduat(?:ing|ion)|インターン|新卒|卒業|在学/i],
];
export function extract(job: Posting) {
  const signals: Signal[] = [];
  let section: Strength = "ambiguous";
  function scan(raw: string, source: string) {
    const excerpt = raw.trim();
    if (!excerpt) return;
    const s = excerpt.normalize("NFKC").replace(/^[-•■・*#\s]+/, "");
    const heading = s.split(":")[0]!.replace(/[?;。\s]+$/, "");
    const body = source === "description";
    if (body && heading.length < 70 && (!s.includes(":") || !s.split(":")[1]?.trim())) {
      if (preferred.test(heading)) section = "preferred";
      else if (required.test(heading)) section = "required";
      else if (descriptive.test(heading)) section = "descriptive";
      else if (excerpt.startsWith("■")) section = "ambiguous";
    }
    const examples = /our tech stack|we work with|example projects?|sample projects?|our technologies|responsibilities|for example|e\.g\.|such as|our (?:team|stack|platform|company)|we (?:use|build)|you will|you['’]ll|例え|当社では|例えば/i.test(s);
    const strength: Strength = !body || examples || descriptive.test(heading) || /not required|not mandatory|no .{0,35} required|不要|問わず/i.test(s) ? "descriptive"
      : /preferred|nice[- ]to[- ]have|bonus|is a plus|歓迎|尚可/i.test(s) ? "preferred"
      : preferred.test(heading) ? "preferred" : required.test(heading) ? "required"
      : /\b(?:required|requires?|must|mandatory|minimum|at least|only)\b|必須|必要です|限定/i.test(s) ? "required" : section;
    const add = (kind: string, value: string, level = strength) => signals.push({ kind, value, strength: level, excerpt, source });
    const found = skills(s);
    const alternatives = found.length > 1 && /\bor\b|いずれか|または/i.test(s);
    for (const skill of found) add("skill", skill, /interest in|興味|関心/i.test(s) ? "descriptive" : alternatives && strength === "required" ? "ambiguous" : strength);
    for (const [kind, pattern] of patterns) if (pattern.test(s)) add(kind, s,
      kind === "experience" && strength === "ambiguous" && /\d+\+/.test(s) ? "inferred" : strength);
    if (/graduat|class of|batch of|新卒|卒業|年卒/i.test(s)) {
      for (const y of s.match(/20\d{2}/g) ?? []) add("graduation", y, /class of|batch of|年卒限定/i.test(s) ? "required" : strength);
    }
  }
  scan(job.title, "title");
  for (const dep of job.departments) scan(dep, "department");
  for (const line of job.description.split(/\n|(?<!esp\.|e\.g\.|i\.e\.)(?<=[.!?。;])\s+/i)) scan(line, "description");
  const meta = job.metadata;
  if (Array.isArray(meta.greenhouseMetadata)) {
    for (const item of meta.greenhouseMetadata) {
      if (!item || typeof item.name !== "string" || typeof item.value !== "string") continue;
      if (/employment type|workplace|location|department|salary|stipend|compensation|skill|language|authorization|sponsor/i.test(item.name)) {
        scan(item.name + ": " + item.value, "provider metadata");
      }
    }
  }
  const compensation = meta.compensation as { summaryComponents?: unknown } | null;
  if (Array.isArray(compensation?.summaryComponents)) {
    for (const part of compensation.summaryComponents) {
      if (!part || !["Salary","Stipend"].includes(part.compensationType) ||
          !["1 MONTH","1 YEAR"].includes(part.interval) || !/^[A-Z]{3}$/.test(part.currencyCode) ||
          !Number.isSafeInteger(part.minValue) || !Number.isSafeInteger(part.maxValue) ||
          part.minValue < 0 || part.maxValue < part.minValue) continue;
      signals.push({ kind: "compensation", source: "provider", strength: "descriptive",
        excerpt: JSON.stringify(part), value: part.currencyCode + " " + part.minValue + "-" + part.maxValue +
          (part.interval === "1 MONTH" ? " monthly" : " annually") });
    }
  }
  for (const [key, value] of Object.entries({ location: job.location, workMode: job.mode,
    employmentType: meta.employmentType, workplaceType: meta.workplaceType, isRemote: meta.isRemote,
    compensation: compensation && !signals.some(s => s.source === "provider") ? compensation : undefined })) {
    if (value == null || value === "" || value === "unknown") continue;
    const excerpt = typeof value === "string" ? value : JSON.stringify(value).slice(0, 1500);
    signals.push({ kind: key, source: "posting", value: excerpt, excerpt, strength: "descriptive" });
  }
  const intern = internship.test(job.title) || /(?:this (?:is|role is) (?:an? |a paid )?internship|本インターンシップ)/i.test(job.description) || job.type === "internship" || meta.employmentType === "Intern";
  const grad = graduate.test(job.title) || job.stage === "graduate";
  if (internship.test(job.title) || graduate.test(job.title)) signals.push({ kind: "stage", value: internship.test(job.title) ? "internship" : "graduate", strength: "descriptive",
    excerpt: job.title, source: "title" });
  const fullTime = job.type === "full_time" || meta.employmentType === "FullTime" ||
    signals.some(s => s.kind === "arrangement" && !/convert to a full[- ]time role only|return offer/i.test(s.value) && /full[- ]?time|フルタイム/i.test(s.value));
  const providerConflict = intern && typeof meta.employmentType === "string" && meta.employmentType !== "Intern";
  return { signals, intern, grad, fullTime, providerConflict };
}
