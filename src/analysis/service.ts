import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { instruction, responseSchema, validateClaims, type Claim } from "./claims.js";
import { maxOutput, Transient, type ExtractionInput, type Provider } from "./provider.js";

export interface Analysis {
  status: "disabled" | "cached" | "validated" | "fallback";
  claims: Claim[];
  rejected: number;
  tokens: number | null;
  reason?: string;
}
interface Limits {
  concurrency: number; requests: number; dailyTokens: number; timeout: number; retries: number;
}
function limit(value: string | undefined, fallback: number) {
  if (value === undefined) return fallback;
  return /^\d+$/.test(value) ? Math.min(Number(value), fallback) : 0;
}
export function limits(env: NodeJS.ProcessEnv): Limits {
  return {
    concurrency: Math.max(1, limit(env.SHORTLIST_AI_CONCURRENCY ?? "1", 2)),
    requests: limit(env.SHORTLIST_AI_DAILY_REQUESTS ?? "10", 30),
    dailyTokens: limit(env.SHORTLIST_AI_DAILY_TOKENS ?? "80000", 300000),
    timeout: Math.max(1, limit(env.SHORTLIST_AI_TIMEOUT_MS, 15000)),
    retries: limit(env.SHORTLIST_AI_RETRIES ?? "1", 2),
  };
}
export const unavailable = (reason: string): Analysis => ({
  status: "fallback", claims: [], rejected: 0, tokens: null, reason,
});
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const schemaVersion = "claims-1:" + hash(JSON.stringify(responseSchema));
const promptVersion = "extract-1:" + hash(instruction);

export class AnalysisService {
  private active = 0;
  private attempts = 0;
  get requestAttempts() { return this.attempts; }
  private cooldown = 0;
  private readonly pending = new Map<string,Promise<Analysis>>();
  private readonly db: Database.Database;
  constructor(private readonly provider: Provider, directory: string, private readonly budget: Limits) {
    if (directory !== ":memory:") mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new Database(directory === ":memory:" ? directory : join(directory,"job-analysis.sqlite"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usage_day(day TEXT PRIMARY KEY, requests INTEGER, reserved INTEGER);
      CREATE TABLE IF NOT EXISTS analyses(cache_key TEXT PRIMARY KEY, result TEXT NOT NULL);
    `);
  }
  close() { this.db.close(); }

  private reserve(tokens: number) {
    const day = new Date().toISOString().slice(0,10);
    return this.db.transaction(() => {
      this.db.prepare("INSERT OR IGNORE INTO usage_day VALUES (?,0,0)").run(day);
      return this.db.prepare("UPDATE usage_day SET requests=requests+1,reserved=reserved+? WHERE day=? AND requests<? AND reserved+?<=?")
        .run(tokens, day, this.budget.requests, tokens, this.budget.dailyTokens).changes === 1;
    }).immediate();
  }

  // Only public posting text can enter the cross-candidate cache.
  job(text: string,personal?:(tokens:number)=>Promise<boolean>): Promise<Analysis> {
    const key = hash(JSON.stringify([hash(text), this.provider.name, this.provider.model, schemaVersion, promptVersion]));
    const hit = this.db.prepare("SELECT result FROM analyses WHERE cache_key=?").get(key) as {result:string}|undefined;
    if (hit) {
      const cached = JSON.parse(hit.result) as Analysis;
      return Promise.resolve({ ...cached, status: "cached", tokens: 0 });
    }
    const same = this.pending.get(key);
    if (same) return same;
    const task = this.analyze({ kind:"job", text },personal).then(result => {
      if (result.status === "validated" && (!result.rejected || result.claims.length > 0))
        this.db.prepare("INSERT OR IGNORE INTO analyses VALUES (?,?)").run(key,JSON.stringify(result));
      return result;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key,task);
    return task;
  }

  // Used by the benchmark with fixed synthetic samples only. No profile route calls this.
  sample(input: ExtractionInput) { return this.analyze(input); }

  private async analyze(input: ExtractionInput,personal?:(tokens:number)=>Promise<boolean>): Promise<Analysis> {
    if (this.active >= this.budget.concurrency) return unavailable("Analysis busy. Retry later.");
    if (this.cooldown > Date.now()) return unavailable("Provider cooling down. Retry later.");
    const bytes = Buffer.byteLength(JSON.stringify(input));
    if (!input.text.trim() || bytes > 24000) return unavailable("Outside analysis size limits.");
    const reservation = bytes + Buffer.byteLength(instruction) + Buffer.byteLength(JSON.stringify(responseSchema)) + maxOutput + 512;
    this.active++;
    try {
      for (let attempt=0;attempt<=this.budget.retries;attempt++) {
        if(personal&&!await personal(reservation))return unavailable("Personal daily AI limit reached.");
        if (!this.reserve(reservation)) return unavailable("Daily request or token budget exhausted.");
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          this.attempts++;
          const result = await Promise.race([
            this.provider.generate(input, controller.signal),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => { controller.abort(); reject(Error("Timeout")); }, this.budget.timeout);
            }),
          ]);
          const validated = validateClaims(input.kind,input.text,result.data);
          return { status: "validated", ...validated, tokens: result.tokens };
        } catch (err) {
          if (!(err instanceof Transient)) return unavailable("Analysis unavailable or invalid. Using deterministic results.");
          const delay = Math.max(err.retryMs, 500 * 2 ** attempt + Math.floor(Math.random()*250));
          this.cooldown = Math.max(this.cooldown, Date.now()+delay);
          if (attempt === this.budget.retries || delay > 5000) return unavailable("Rate limited. Retry in " + Math.ceil(delay/1000) + " seconds.");
          await new Promise(resolve => setTimeout(resolve,delay));
          if (this.cooldown > Date.now()) return unavailable("Provider cooling down.");
        } finally { clearTimeout(timer); }
      }
    } catch { return unavailable("Local analysis unavailable."); }
    finally { this.active--; }
    return unavailable("Retry limit reached.");
  }
}
