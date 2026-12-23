import {z} from "zod";
import { GoogleGenAI } from "@google/genai";
import { instruction, responseSchema, type DocumentKind } from "./claims.js";

export interface ExtractionInput { kind: DocumentKind; text: string }
export interface Provider {
  readonly name: string;
  readonly model: string;
  generate(input: ExtractionInput, signal: AbortSignal): Promise<{ data: unknown; tokens: number | null }>;
}
export class Transient extends Error {
  constructor(readonly retryMs = 0) { super("Temporary provider failure"); }
}
export function retryAfter(value: string | null) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  return Math.max(0, (Date.parse(value) || 0) - Date.now());
}
export const maxOutput = 2048;

export function classify(status:number|null,hint=""){
  if(status===401||status===403||status===400&&/API_KEY_INVALID|API key not valid/i.test(hint))return "authentication";
  if(status===404||status===400&&/model.+(?:not found|not supported|unsupported)/i.test(hint))return "unsupported_model";
  if(status===400||status===422)return /schema|response_schema|responseJsonSchema/i.test(hint)?"invalid_schema":"invalid_schema_or_request";
  if(status===429)return "rate_limit";
  if(status===408||status!==null&&status>=500)return "provider_outage";
  if(!status)return "network_failure";
  return status>=200&&status<300?"invalid_output":"provider_error";
}
const quotaError=z.object({error:z.object({
  status:z.string().optional(),message:z.string().optional(),
  details:z.array(z.object({
    fieldViolations:z.array(z.object({field:z.string().optional(),description:z.string().optional()})).optional(),
    reason:z.string().optional(),retryDelay:z.string().optional(),
    violations:z.array(z.object({quotaMetric:z.string().optional(),quotaId:z.string().optional(),
      quotaValue:z.union([z.string(),z.number()]).optional()})).optional(),
    metadata:z.record(z.string(),z.string()).optional()
  })).optional()
})});
type Quota={metric:string|null;limit:string|null;value:number|null};
const codes=new Set(["RESOURCE_EXHAUSTED","PERMISSION_DENIED","UNAUTHENTICATED","UNAVAILABLE","FAILED_PRECONDITION",
  "NOT_FOUND","INVALID_ARGUMENT","RATE_LIMIT_EXCEEDED","QUOTA_EXCEEDED","API_KEY_INVALID","SERVICE_DISABLED","BILLING_DISABLED",
  "API_KEY_SERVICE_BLOCKED","API_KEY_HTTP_REFERRER_BLOCKED","API_KEY_IP_ADDRESS_BLOCKED"]);
export function diagnostics(data:unknown,key:string){
  const parsed=quotaError.safeParse(data);
  const reasons=new Set<string>();
  // Reconstruct known paths only. Free-form provider messages can echo input.
  const validation:{path:string;problem:string}[]=[];
  function violation(message:string,field=""){
    const known=/^(generationConfig|generation_config|responseJsonSchema|response_json_schema|responseSchema|response_schema|properties|claims|items|category|strength|value|quote|type|enum|required|additionalProperties|maxItems|minItems|minLength|maxLength|pattern|format|responseMimeType|temperature|maxOutputTokens|systemInstruction|contents|\$schema|\$ref|\$defs)$/i;
    for(const line of message.slice(0,4000).split("\n").slice(0,12)){
      const source=field||line.match(/(?:generationConfig|generation_config|responseJsonSchema|response_json_schema|response_schema|responseSchema)(?:[.\[\]'"\w$]+)?/i)?.[0]||"";
      const parts=(source.match(/[\w$]+/g)??[]).filter(w=>known.test(w)&&!w.includes(key));
      const path=parts.join(".");
      if(!path&&!field&&!/schema|invalid argument/i.test(line))continue;
      const problem=/unsupported|not supported|not allowed|unknown name|unexpected|cannot find field/i.test(line)?"unsupported_field":
        /too many|too complex|too deep|nesting|too large|too long/i.test(line)?"complexity_limit":
        /required field|missing/i.test(line)?"missing_field":/must be|expected|invalid type/i.test(line)?"invalid_type_or_value":"invalid_argument";
      if(validation.length<12)validation.push({path:path||(/schema/i.test(line)?"generationConfig.responseJsonSchema":"unspecified"),problem});
    }
  }
  const quotas:Quota[]=[];
  let retryMs=0;
  const code=(s?:string)=>{if(s&&codes.has(s)&&!s.includes(key))reasons.add(s)};
  if(parsed.success){
    code(parsed.data.error.status);
    if(parsed.data.error.status==="INVALID_ARGUMENT")violation(parsed.data.error.message??"");
    for(const part of parsed.data.error.details?.slice(0,10)??[]){
      code(part.reason);
      for(const v of part.fieldViolations?.slice(0,10)??[])violation(v.description??"",v.field);
      if(part.retryDelay&&/^\d{1,6}(\.\d{1,9})?s$/.test(part.retryDelay))
        retryMs=Math.max(retryMs,Math.ceil(parseFloat(part.retryDelay)*1000));
      function add(metric?:string,id?:string,value?:string|number){
        const q={
          metric:metric&&!metric.includes(key)&&/^(?:generativelanguage\.googleapis\.com\/)?(?:generate_content|embed_content|generate_requests|generate_tokens)(?:_[a-z]+){0,12}$/.test(metric)?metric:null,
          limit:id&&!id.includes(key)&&/^(?:Generate|Embed)(?:Content|Requests|Tokens|Input|Output|Per|Day|Minute|Second|Project|Model|User|Free|Paid|Tier|Region|Base|Batch|And|[-0-9]){1,22}$/.test(id)?id:null,
          value:value!==undefined&&/^\d{1,12}$/.test(String(value))?Number(value):null
        };
        if(q.metric||q.limit)quotas.push(q);
      }
      for(const v of part.violations?.slice(0,8)??[])add(v.quotaMetric,v.quotaId,v.quotaValue);
      const m=part.metadata;
      if(m)add(m.quota_metric,m.quota_limit,m.quota_limit_value);
    }
  }
  return {reasons:[...reasons],quotas,retryMs,validation};
}
export function benchmarkUsage() {
  return { ...diagnostics(null,""), httpStatus:null as number|null, failure:null as string|null, requests:0, responses:0, metered:0, tokens:0, inputTokens:0, outputTokens:0, stopped:false };
}
type Usage = ReturnType<typeof benchmarkUsage>;

// Construct only on an explicit server-side request. Do not accept client configuration.
export function gemini(env: NodeJS.ProcessEnv = process.env, usage?: Usage, minimal=false): Provider | null {
  if (env.SHORTLIST_AI_ENABLED !== "true") return null;
  const key = env.GEMINI_API_KEY?.trim();
  const model = env.SHORTLIST_GEMINI_MODEL || "gemini-3.1-flash-lite";
  if (!key || /\s/.test(key) || model.includes(key) || !/^gemini-[\w.-]+$/.test(model)) return null;
  return {
    name: "gemini", model,
    async generate(input, signal) {
      if(usage)usage.httpStatus=null;
      let delay = 0;
      let sent = false;
      const client = new GoogleGenAI({ apiKey: key, vertexai: false, httpOptions: {
        baseUrl: "https://generativelanguage.googleapis.com",
        retryOptions: { attempts: 1 }, timeout: 15000,
        fetch: async (url, init) => {
          const endpoint = new URL(url instanceof Request ? url.url : String(url));
          if (endpoint.origin !== "https://generativelanguage.googleapis.com") throw Error();
          if (sent || signal.aborted || (usage && (usage.stopped || usage.requests >= 10))) throw Error();
          sent = true;
          if (usage) usage.requests++;
          const response = await fetch(url, { ...init, redirect: "error", signal });
          if (usage) {
            usage.responses++;
            usage.httpStatus=response.status;
            if ([400,401,403,404,429].includes(response.status)) usage.stopped = true;
          }
          delay = retryAfter(response.headers.get("retry-after"));
          if(usage&&!response.ok){
            const safe=diagnostics(await response.clone().json().catch(()=>null),key);
            delay=Math.max(delay,safe.retryMs);
            Object.assign(usage,safe,{retryMs:Number.isFinite(delay)?delay:0});
          }
          return response;
        },
      } });
      try {
        const result = await client.models.generateContent({
          model, contents: JSON.stringify(input), config: {
            systemInstruction: minimal?"Return the required skill as value.":instruction, temperature: 0, maxOutputTokens: maxOutput,
            responseMimeType: "application/json", responseJsonSchema: minimal?{type:"object",properties:{value:{type:"string"}},required:["value"]}:responseSchema, abortSignal: signal,
          },
        });
        const tokens = result.usageMetadata?.totalTokenCount ?? null;
        if (usage && tokens !== null) {
          usage.metered++;
          usage.tokens += tokens;
          usage.inputTokens += result.usageMetadata?.promptTokenCount ?? 0;
          usage.outputTokens += result.usageMetadata?.candidatesTokenCount ?? 0;
        }
        const body = result.candidates?.[0]?.content?.parts?.filter(part => !part.thought)
          .map(part => part.text ?? "").join("") ?? "";
        if (body.includes(key)) throw Error();
        return { data: JSON.parse(body), tokens };
      } catch (error) {
        const status = usage?.httpStatus??(error as { status?: number })?.status;
        if(usage) usage.failure=classify(status??null,error instanceof Error?error.message:"");
        if (status === 429 || status === 408 || (status && status >= 500) || error instanceof TypeError) throw new Transient(delay);
        throw Error("Analysis unavailable");
      }
    },
  };
}
