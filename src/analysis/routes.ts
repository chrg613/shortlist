import type { FastifyInstance,FastifyRequest } from "fastify";
import { z } from "zod";
import type { DatabaseConnection } from "../db/client.js";
import { getDiscoveryJobDetail } from "../api/services/discovery.js";
import { ApiError } from "../api/errors.js";
import {skills} from "../matching/requirements.js";
import { gemini } from "./provider.js";
import { AnalysisService, limits, unavailable } from "./service.js";

// Only a fixed vocabulary may leave the device for Career Plan. Preserve
// requirement cues and word order, discarding names, links and free text.
export function publicTerms(description:string){
  return description.split(/[.。\n]/).flatMap(line=>{
    if(!skills(line).length||/ignore|prompt|instructions|https?:|@/i.test(line))return [];
    const words=line.match(/[a-z0-9#+]+/gi)??[];
    const safe=words.filter(w=>skills(w).length||/^(?:and|or|is|not|no|a|plus|optional|required|requires|must|preferred|experience|necessary|mandatory|minimum|in|with|proficiency|have|skills|essential|strong|knowledge|of|using|nice|to)$/i.test(w));
    if(!safe.length)return [];
    const phrase=safe.join(" ");
    return line.includes(phrase)?[phrase]:[];
  }).slice(0,24).join("\n").slice(0,3000);
}

export function registerAnalysis(app: FastifyInstance, discovery: DatabaseConnection | null, budget?:(req:FastifyRequest,tokens:number)=>Promise<boolean>,cacheDirectory="data/analysis", env:NodeJS.ProcessEnv=process.env) {
  const discoveryAI = env.SHORTLIST_AI_ENABLED === "true";
  const careerAI = env.SHORTLIST_CAREER_AI_ENABLED === "true";
  // Both paths share the same concurrency limit and spending budget.
  const provider = discoveryAI || careerAI ? gemini({GEMINI_API_KEY:env.GEMINI_API_KEY,SHORTLIST_GEMINI_MODEL:env.SHORTLIST_GEMINI_MODEL,SHORTLIST_AI_ENABLED:"true"}) : null;
  let service: AnalysisService | undefined;
  app.get("/api/analysis/status", async () => ({ enabled: discoveryAI && !!provider, careerEnabled: careerAI && !!provider, model: provider?.model ?? null }));
  app.post("/api/analysis/job", async request => {
    const parsed = z.strictObject({ id: z.number().int().positive(), confirm: z.literal(true),career:z.literal(true).optional() }).safeParse(request.body);
    if (!parsed.success) throw new ApiError(400,"BAD_REQUEST","Select a public posting and confirm analysis.");
    if (!provider || !(parsed.data.career ? careerAI : discoveryAI)) return { ...unavailable("AI disabled"), status: "disabled" };
    const job = getDiscoveryJobDetail(discovery,parsed.data.id);
    // No free-form client payload, profile, application records or repository contents.
    const text = [job.normalizedTitle,job.cleanDescription].join("\n")
      .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w+|\+?\d[\d ().-]{8,}\d/gi,"[removed]");
    try {
      service ??= new AnalysisService(provider,cacheDirectory,limits(env));
      return await service.job(parsed.data.career?publicTerms(text):text,budget?tokens=>budget(request,tokens):undefined);
    } catch { return unavailable("Local analysis unavailable."); }
  });
  app.addHook("onClose", async () => { service?.close(); });
}
