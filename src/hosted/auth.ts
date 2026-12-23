import {createHash} from "node:crypto";
import type {FastifyInstance,FastifyReply,FastifyRequest} from "fastify";
import {z} from "zod";
import {ApiError} from "../api/errors.js";
import {denied,digest,nonce,type Store} from "./store.js";

export function settings(env:NodeJS.ProcessEnv){
  const origin=z.url().parse(env.APP_ORIGIN);
  if(new URL(origin).origin!==origin||!origin.startsWith("https://"))throw Error();
  const platform=z.string().regex(/^https:\/\/[a-z0-9-]+\.supabase\.co$/).parse(env.SUPABASE_URL);
  if(env.DATABASE_URL){
    const db=new URL(env.DATABASE_URL);
    const ref=new URL(platform).hostname.split(".")[0];
    if(db.hostname.endsWith(".pooler.supabase.com")){
      if(db.username!=="shortlist_app."+ref||db.port!=="5432"||db.pathname!=="/postgres")throw Error("Invalid session pooler configuration");
    }else if(db.hostname.endsWith(".supabase.co")&&db.hostname!=="db."+ref+".supabase.co")throw Error("Different database project");
  }
  const key=z.string().regex(/^sb_publishable_[\w-]+$/).parse(env.SUPABASE_PUBLISHABLE_KEY);
  const link=z.string().regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+(?:\/issues(?:\/new)?)?\/?$/);
  const count=(value:string|undefined,n:number)=>z.coerce.number().int().min(0).max(n).parse(value??n);
  return {origin,platform,key,emailEnabled:env.SHORTLIST_EMAIL_ENABLED==="true",requests:count(env.BETA_AI_REQUESTS,3),tokens:count(env.BETA_AI_TOKENS,40000),
    repository:env.BETA_REPOSITORY?link.parse(env.BETA_REPOSITORY):null,
    issues:env.BETA_ISSUES?link.parse(env.BETA_ISSUES):null};
}
export type Settings=ReturnType<typeof settings>;
function cookie(request:FastifyRequest,name:string){
  const value=request.headers.cookie?.split(";").map(s=>s.trim()).find(s=>s.startsWith("__Host-"+name+"="))?.split("=")[1];
  return value&&/^[\w-]{43}$/.test(value)?value:"";
}
export const session=(request:FastifyRequest)=>cookie(request,"shortlist");
const setCookie=(name:string,value:string,seconds:number)=>"__Host-"+name+"="+value+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+seconds;
export const clear=setCookie("shortlist","",0);
export const tag=(token:string)=>digest("tab:"+token);
// A tab stores only this non-authorizing fingerprint, never the session cookie.
const binding=(token:string)=>digest("binding:"+token);
const email=z.email().max(254).toLowerCase();

export function registerAuth(app:FastifyInstance,store:Store,config:Settings){
  const base=config.platform+"/auth/v1/";
  async function auth(path:string,body?:object,access?:string){
    const response=await fetch(base+path,{method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{apikey:config.key,"content-type":"application/json",...(access?{authorization:"Bearer "+access}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    if(!response.ok)throw denied();
    return response.json() as Promise<unknown>;
  }
  class AccessDenied extends Error {}
  async function finish(req:FastifyRequest,reply:FastifyReply,result:unknown,expected?:string){
    const access=z.object({access_token:z.string().min(1)}).parse(result).access_token;
    const user=z.object({id:z.uuid(),email,email_confirmed_at:z.string().min(1)}).parse(await auth("user",undefined,access));
    if(expected&&user.email!==expected)throw denied();
    const token=await store.login(user.id,session(req)).catch(error=>{
      if(!expected&&error instanceof ApiError)throw new AccessDenied();
      throw error;
    });
    reply.header("Set-Cookie",expected?setCookie("shortlist",token,28800):[setCookie("shortlist",token,28800),setCookie("pkce","",0)]);
    return binding(token);
  }
  if(config.emailEnabled)app.post("/auth/email",async req=>{
    const input=z.strictObject({email}).parse(req.body);
    if(await store.invited(input.email))await auth("otp",{email:input.email,create_user:true});
    return {sent:true};
  });
  if(config.emailEnabled)app.post("/auth/verify",async(req,reply)=>{
    const input=z.strictObject({email,token:z.string().regex(/^\d{6,10}$/)}).parse(req.body);
    const fingerprint=await finish(req,reply,await auth("verify",{...input,type:"email"}),input.email);
    return {ok:true,fingerprint};
  });
  app.post("/auth/google",async(req,reply)=>{
    z.strictObject({}).parse(req.body);
    const verifier=nonce();
    const params=new URLSearchParams({provider:"google",prompt:"select_account",redirect_to:config.origin+"/auth/callback",
      code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"s256"});
    reply.header("Set-Cookie",setCookie("pkce",verifier,600));
    return {url:base+"authorize?"+params};
  });
  app.get("/auth/callback",async(req,reply)=>{
    let reason="expired";
    try{
      const verifier=cookie(req,"pkce");
      if(!verifier)throw denied();
      reason="provider";
      const {code}=z.object({code:z.string().min(1).max(1024)}).parse(req.query);
      const fingerprint=await finish(req,reply,await auth("token?grant_type=pkce",{auth_code:code,code_verifier:verifier}));
      return reply.redirect("/#signed-in="+fingerprint);
    }catch(error){
      if(error instanceof AccessDenied)reason="access";
      else if(!(error instanceof ApiError||error instanceof z.ZodError))reason="service";
      // A late callback from an older tab must not erase a newer verifier.
      return reply.redirect("/?login=failed&reason="+reason);
    }
  });
  app.get("/auth/session",async req=>{
    const token=session(req);
    return store.run(token,async(_q,_uid,consent)=>({consent,fingerprint:binding(token),tag:tag(token),repository:config.repository,issues:config.issues}));
  });
  app.post("/auth/logout",async(req,reply)=>{
    const token=session(req);
    if(token&&req.headers["x-shortlist-session"]!==tag(token))throw denied();
    if(token)await store.run(token,async q=>{await q("select shortlist.logout()")}).catch(e=>{if(!(e instanceof ApiError))throw e;});
    reply.header("Set-Cookie",clear);
    return {ok:true};
  });
  app.put("/api/account/consent",async req=>{
    z.strictObject({agree:z.literal(true)}).parse(req.body);
    return store.run(session(req),async q=>{
      await q("update shortlist.accounts set consent_at=now() where owner=shortlist.identity()");
      return {ok:true};
    });
  });
  app.get("/api/account/export",async(req,reply)=>{
    reply.header("Content-Disposition",'attachment; filename="shortlist-export.json"');
    return store.run(session(req),async q=>({account:(await q("select consent_at,payload,usage_day,requests,tokens from shortlist.accounts"))[0],
      feedback:await q("select category,message,created_at from shortlist.feedback")}));
  });
  app.delete("/api/account",async(req,reply)=>{
    z.strictObject({confirm:z.literal("DELETE")}).parse(req.body);
    await store.run(session(req),async q=>{await q("select shortlist.erase()")});
    reply.header("Set-Cookie",clear).header("Clear-Site-Data",'"cache", "storage"');
    return {deleted:true};
  });
  app.post("/api/feedback",async req=>{
    const {category,message}=z.strictObject({category:z.enum(["match","extraction","advice","bug","feature"]),message:z.string().trim().min(1).max(2000)}).parse(req.body);
    return store.run(session(req),async(q,uid)=>{
      await q("insert into shortlist.feedback(owner,category,message) values($1,$2,$3)",[uid,category,message]);
      return {saved:true};
    });
  });
}
