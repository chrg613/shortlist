import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { ApiError } from "../api/errors.js";
import { dependencies, githubEvidence, manifests, mentions, repository, username, type Signal } from "./signals.js";

const account = z.object({ login: username, name: z.string().nullish(), public_repos: z.number().int().nonnegative() });
const owner = z.object({ login: username });
const base = z.object({ owner, name: repository });
const repo = base.extend({
  private: z.literal(false), description: z.string().nullable(), language: z.string().nullable(),
  updated_at: z.iso.datetime({ offset: true }), fork: z.boolean(), archived: z.boolean(), parent: base.nullish(),
});
function url(r: z.infer<typeof base>) {
  return "https://github.com/" + r.owner.login + "/" + r.name;
}
function summary(r: z.infer<typeof repo>) {
  return { id: r.owner.login + "/" + r.name, url: url(r), description: r.description?.slice(0, 500) ?? null,
    language: r.language, updated: r.updated_at, fork: r.fork, archived: r.archived };
}
const id = z.string().refine(value => {
  const parts = value.split("/");
  return parts.length === 2 && username.safeParse(parts[0]).success && repository.safeParse(parts[1]).success;
});
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), login: username, page: z.number().int().min(1).max(100) }),
  z.strictObject({ action: z.literal("inspect"), login: username, id }),
]);
const file = z.object({ type: z.literal("file"), encoding: z.literal("base64"),
  size: z.number().int().min(0).max(65536), content: z.string().max(100000) });
function decode(raw: unknown) {
  const data = file.parse(raw);
  const bytes = Buffer.from(z.base64().parse(data.content.replace(/\s/g, "")), "base64");
  if (bytes.length !== data.size) throw Error();
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
const commit = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/), author: owner.nullish(),
  commit: z.object({ author: z.object({ date: z.iso.datetime({ offset: true }) }).nullish() }).optional() });
const directory = z.array(z.object({ name: z.string(), type: z.string(), size: z.number() })).max(1000);
class Missing extends Error {}
export class Limited extends Error {}
async function bounded(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw Error();
  const chunks: Buffer[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 1024 * 1024) { await reader.cancel(); throw Error(); }
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export class GithubPublic {
  private retryAt = 0;
  private cache = new Map<string, { expires: number; value: unknown }>();
  constructor(private readonly transport: typeof fetch = fetch) {}
  clear() { this.cache.clear(); }

  private guidance() {
    return "GitHub request limit reached. Retry after " + new Date(this.retryAt).toISOString() + ".";
  }
  private async get(path: string): Promise<unknown> {
    if (this.retryAt > Date.now()) throw new Limited(this.guidance());
    const response = await this.transport("https://api.github.com" + path, {
      method: "GET", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Shortlist-public-profile" },
    });
    const exhausted = response.headers.get("x-ratelimit-remaining") === "0";
    if (exhausted || response.status === 429 || response.status === 403) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
      const wait = response.headers.get("retry-after");
      const retry = wait && /^\d+$/.test(wait) ? Date.now() + Number(wait) * 1000 : Date.parse(wait ?? "");
      const until = Math.max(reset || 0, retry || 0);
      this.retryAt = until > Date.now() && until < 8e15 ? until : Date.now() + 60000;
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (this.retryAt > Date.now()) throw new Limited(this.guidance());
      if (response.status === 404) throw new Missing();
      throw Error();
    }
    return bounded(response);
  }

  // Public organizations only. Never interpolate candidate fields into search.
  async findOrganizations(topic: string): Promise<unknown[]> {
    const subject = z.enum(["mapping","geospatial","graphics","vision","developer-tools","infrastructure","robotics","backend"]).parse(topic);
    const query = encodeURIComponent(subject+" type:org in:name");
    const {items} = z.object({items:z.array(owner).max(5)}).parse(await this.get("/search/users?per_page=5&q="+query));
    const results:unknown[]=[];
    for(const {login} of items){
      try {
        const org = await this.get("/orgs/"+login);
        if(owner.parse(org).login===login) results.push(org);
      } catch(error) {
        if(error instanceof Missing) continue;
        throw error;
      }
    }
    return results;
  }

  private async list(login: string, page: number) {
    const user = page === 1 ? account.parse(await this.get("/users/" + login)) : null;
    const path = "/users/" + login + "/repos?type=owner&sort=updated&per_page=30&page=" + page;
    const repos = z.array(repo).max(30).parse(await this.get(path));
    return { user, repos: repos.map(summary), more: repos.length === 30 && page < 100 };
  }

  private async inspect(login: string, fullName: string) {
    const root = "/repos/" + fullName;
    const r = repo.parse(await this.get(root));
    const info = summary(r);
    if (info.id.toLowerCase() !== fullName.toLowerCase()) throw Error();
    const warnings: string[] = [];
    const signals: Signal[] = [];
    const commits: { sha: string; date?: string }[] = [];
    const retrievedAt = new Date().toISOString();
    let stopped = false;
    const deadline = Date.now() + 25000;
    const read = async (label: string, path: string, consume: (data: unknown) => void) => {
      if (stopped) return;
      if (Date.now() > deadline) {
        stopped = true;
        warnings.push("Time budget reached. Some sources were skipped.");
        return;
      }
      try { consume(await this.get(root + path)); }
      catch (error) {
        if (error instanceof Limited) { stopped = true; warnings.push(error.message); }
        else warnings.push(label + (error instanceof Missing ? " missing" : " unavailable, oversized or malformed"));
      }
    };
    await read("Languages", "/languages", raw => {
      const sizes = z.record(z.string().min(1).max(100), z.number().int().nonnegative()).parse(raw);
      for (const [technology, bytes] of Object.entries(sizes).slice(0, 40)) {
        signals.push({ technology, bytes, type: "repository language", file: "languages" });
      }
    });
    if (info.language && !signals.some(s => s.technology === info.language)) {
      signals.push({ technology: info.language, type: "repository language", file: "metadata" });
    }
    await read("Author history", "/commits?author=" + login + "&per_page=10", raw => {
      for (const item of z.array(commit).max(10).parse(raw)) {
        if (item.author?.login.toLowerCase() !== login.toLowerCase()) continue;
        const date = item.commit?.author?.date;
        commits.push({ sha: item.sha, ...(date ? { date } : {}) });
      }
    });
    await read("README", "/readme", raw => signals.push(...mentions(decode(raw))));
    let files: z.infer<typeof directory> = [];
    await read("Root directory", "/contents", raw => { files = directory.parse(raw); });
    for (const name of manifests) {
      const entry = files.find(f => f.name === name);
      if (!entry) continue;
      if (entry.type !== "file" || entry.size > 65536) { warnings.push(name + " skipped"); continue; }
      await read(name, "/contents/" + name, raw => signals.push(...dependencies(name, decode(raw))));
    }
    if (signals.length > 180) warnings.push("Only the first 180 signals are shown.");
    const evidence = githubEvidence.parse({
      source: "github", reference: info.url, login, retrievedAt, fork: info.fork, archived: info.archived,
      ...(r.parent ? { parent: url(r.parent) } : {}), signals: signals.slice(0, 180),
      commits, attribution: commits.length ? "GitHub author match" : "unknown", confirmedExperience: [],
    });
    return { info, evidence, warnings };
  }

  async run(body: unknown) {
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Check username, page or owner/repository.");
    const args = parsed.data;
    const key = JSON.stringify(args).toLowerCase();
    const hit = this.cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    try {
      const value = args.action === "list" ? await this.list(args.login, args.page) : await this.inspect(args.login, args.id);
      if (this.cache.size >= 60) this.cache.delete(this.cache.keys().next().value!);
      if (!("warnings" in value) || value.warnings.every(w => w.endsWith(" missing"))) {
        this.cache.set(key, { expires: Date.now() + 300000, value });
      }
      return value;
    } catch (error) {
      if (error instanceof Limited) throw new ApiError(429, "GITHUB_UNAVAILABLE", error.message);
      if (error instanceof Missing) throw new ApiError(404, "NOT_FOUND", "Public GitHub user or repository not found.");
      throw new ApiError(502, "GITHUB_UNAVAILABLE", "GitHub returned an invalid response or timed out. Try again later.");
    }
  }
}
export type RepoPage = Awaited<ReturnType<GithubPublic["list"]>>;
export type Inspection = Awaited<ReturnType<GithubPublic["inspect"]>>;

export function registerGithub(app: FastifyInstance,hosted=false) {
  const client = new GithubPublic();
  app.post("/api/profile/github", async request => ({ data: await (hosted?new GithubPublic():client).run(request.body) }));
  return client;
}
