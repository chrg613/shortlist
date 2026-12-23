import {activePostingIds} from "../api/services/discovery.js";
import {workspace} from "../hosted/store.js";
import { DEFAULT_DEMO_DB_PATH } from "../db/client.js";
import { resolve } from "node:path";
import type { DatabaseConnection } from "../db/client.js";
import { assertDiscoveryAvailable } from "../api/services/discovery.js";
import { readJobs } from "../matching/storage.js";
import { registerPreparation } from "../preparation/routes.js";
import {defaults,plan} from "../matching/plan.js";
import {careerSchema} from "./model.js";
import { loadDirectory, registerHunter } from "../hunter/storage.js";
import { rank } from "../matching/rank.js";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../api/errors.js";
import { extractClaims, readResume } from "./import.js";
import { registerGithub } from "./github.js";
import { deterministic } from "./structured.js";
import { countries } from "./countries.js";
import { fields, layouts, profileSchema } from "./model.js";

const revision = z.uuid().nullable();
const stored = z.strictObject({ revision: z.uuid(), documentRevision:z.uuid().optional(), profile: profileSchema });
const upload = z.strictObject({
  version: z.literal(2).optional(),
  kind: z.enum(["pdf", "txt"]),
  content: z.string().min(1).max(2796204).pipe(z.base64()),
});
const save = z.strictObject({ revision, profile: profileSchema });
const deletion = z.strictObject({ revision, confirm: z.literal(true) });

export function registerProfile(app: FastifyInstance, directory: string, history: DatabaseConnection|null, discovery: DatabaseConnection | null) {
  const hosted=history===null;
  const github = registerGithub(app,hosted);
  const file = join(directory, "candidate.json");
  function current() {
    if(hosted)return workspace().candidate?stored.parse(workspace().candidate):{revision:null,profile:null};
    try {
      return stored.parse(JSON.parse(readFileSync(file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { revision: null, profile: null };
      throw error;
    }
  }
  const prep=registerPreparation(app,directory,discovery,()=>{const s=current();return {profile:s.profile,revision:("documentRevision" in s&&s.documentRevision)||s.revision};},hosted);
  const clearLeads = registerHunter(app,directory,()=>current().profile,hosted);
  function checkRevision(expected: string | null) {
    if (expected !== current().revision) {
      throw new ApiError(409, "CONFLICT", "Profile changed. Reload before editing.");
    }
  }

  app.get("/api/profile/matches", async request => {
    const { profile } = current();
    if (!profile || (!profile.claims.length && !("entities" in profile && profile.entities.length))) {
      return { data: null };
    }
    const parsed = z.strictObject({ page: z.coerce.number().int().positive().default(1) }).safeParse(request.query);
    if (!parsed.success) throw new ApiError(400, "BAD_REQUEST", "Invalid page.");
    const ranked = rank(profile, prep.mark(readJobs(assertDiscoveryAvailable(discovery), !history||resolve(history.filePath)===resolve(DEFAULT_DEMO_DB_PATH)?undefined:history)));
    const start = (parsed.data.page - 1) * 20;
    return { data: { total: ranked.length, items: ranked.slice(start, start + 20) } };
  });

  app.get("/api/profile", async () => {const {revision,profile}=current();return { data: { revision,profile, fields, layouts, countries } };});
  app.post("/api/profile/preview", { bodyLimit: 3 * 1024 * 1024 }, async request => {
    const parsed = upload.safeParse(request.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose a PDF or UTF-8 TXT up to 2 MiB.");
    try {
      const text = await readResume(Buffer.from(parsed.data.content, "base64"), parsed.data.kind);
      return { data: parsed.data.version === 2 ? deterministic.extract(text) : extractClaims(text) };
    } catch {
      throw new ApiError(422, "VALIDATION_ERROR",
        "Cannot read this resume. Choose a text PDF (up to 20 pages) or UTF-8 TXT. Scans and encrypted PDFs are unsupported.");
    }
  });
  app.put("/api/profile", { bodyLimit: 4 * 1024 * 1024 }, async request => {
    const parsed = save.safeParse(request.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Check approved fields and preferences.");
    checkRevision(parsed.data.revision);
    const existing = current().profile;
    if (existing && "version" in existing && !("version" in parsed.data.profile)) {
      throw new ApiError(409, "CONFLICT", "Reload to edit a structured profile.");
    }
    return persist(parsed.data.profile);
  });
  function persist(profile:z.infer<typeof profileSchema>,documentRevision?:string){
    const data={revision:randomUUID(),profile,documentRevision};
    if(hosted){workspace().candidate=data;return {data:{revision:data.revision}};}
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = file + "." + data.revision;
    try {
      writeFileSync(temporary, JSON.stringify(data), { mode: 0o600, flag: "wx" });
      renameSync(temporary, file);
    } finally { rmSync(temporary, { force: true }); }
    return { data: { revision: data.revision } };
  }
  app.get("/api/profile/plan",async()=>{
    const {revision,profile}=current();
    if(!profile)return {revision:null,goal:defaults};
    const active=discovery&&hosted?activePostingIds(discovery):null;
    const jobs=discovery?readJobs(discovery):[];
    const currentJobs=active?jobs.filter(j=>active.has(j.id)):jobs;
    const result=plan(profile,prep.mark(currentJobs),loadDirectory());
    if(jobs.length&&!currentJobs.length)result.coverage="Collected jobs need a fresh employer observation. No active sample yet.";
    return {revision,...result};
  });
  app.put("/api/profile/plan",async request=>{
    const parsed=z.strictObject({revision,career:careerSchema}).safeParse(request.body);
    if(!parsed.success)throw new ApiError(400,"VALIDATION_ERROR","Check your goal and daily time.");
    checkRevision(parsed.data.revision);
    const s=current();
    const career=parsed.data.career;
    const sameGoal=s.profile?.career && JSON.stringify({...s.profile.career,progress:{}})===JSON.stringify({...career,progress:{}});
    return persist({...s.profile??{claims:[],preferences:{}},career},sameGoal&&s.profile?s.documentRevision??s.revision:undefined);
  });
  app.delete("/api/profile", async request => {
    const parsed = deletion.safeParse(request.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Confirm deletion.");
    checkRevision(parsed.data.revision);
    prep.clear();
    clearLeads();
    github.clear();
    if(hosted)delete workspace().candidate;
    else rmSync(file, { force: true });
    return { data: { revision: null } };
  });
}
