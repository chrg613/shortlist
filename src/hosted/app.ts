import {dirname,join} from "node:path";
import Fastify from "fastify";
import {readFileSync,readdirSync} from "node:fs";
import {z} from "zod";
import {ApiError} from "../api/errors.js";
import {registerApiRoutes} from "../api/routes/index.js";
import {registerProfile} from "../profile/routes.js";
import {registerAnalysis} from "../analysis/routes.js";
import type {DatabaseConnection} from "../db/client.js";
import {registerAuth,session,tag,type Settings} from "./auth.js";
import {denied,type Store} from "./store.js";

export function hostedApp(store:Store,config:Settings,discovery:DatabaseConnection,serve=true){
  const app=Fastify({logger:false,bodyLimit:65536,requestTimeout:30000});
  const buckets=new Map<string,number>();
  let minute=0;
  function limit(key:string,max:number){
    const now=Math.floor(Date.now()/60000);
    if(minute!==now){buckets.clear();minute=now;}
    const count=(buckets.get(key)??0)+1;
    if(count>max)throw new ApiError(429,"BAD_REQUEST","Too many requests. Wait a minute.");
    buckets.set(key,count);
  }
  app.addHook("onRequest",async(req,reply)=>{
    reply.headers({"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer",
      "strict-transport-security":"max-age=31536000","content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"});
    const route=req.routeOptions.url??"";
    const write=!["GET","HEAD"].includes(req.method);
    const probe=req.method==="GET"&&route==="/api/health"&&req.url===route&&
      req.headers.host==="healthcheck.railway.app"&&req.headers.origin===undefined;
    if(!probe&&(req.headers.host!==new URL(config.origin).host||(write||req.headers.origin)&&req.headers.origin!==config.origin))
      throw new ApiError(403,"FORBIDDEN_ORIGIN","Request refused.");
    if(write&&req.headers["content-type"]?.split(";")[0]?.trim()!=="application/json")
      throw new ApiError(415,"UNSUPPORTED_CONTENT_TYPE","JSON required.");
    if(route==="/api/health")return;
    limit("all",1800);
    if(route.startsWith("/auth/")){
      if(write&&route!=="/auth/logout")limit("login:"+req.ip,45);
      return;
    }
    if(!route.startsWith("/api/"))return;
    const token=session(req);
    if(!token||req.headers["x-shortlist-session"]!==tag(token))throw denied();
    await store.run(token,async(_q,uid,consent)=>{
      if(!consent&&!route.startsWith("/api/account"))throw new ApiError(403,"BAD_REQUEST","Privacy consent required.");
      limit(uid,120);
      if(write)limit("writes:"+uid,30);
      if(["/api/profile/preview","/api/preparation-pdf","/api/profile/github","/api/feedback"].includes(route))limit(route+uid,6);
    });
  });
  app.setErrorHandler((error,_req,reply)=>{
    if(error instanceof ApiError)return reply.code(error.statusCode).send(error.toBody());
    const status=error instanceof z.ZodError?400:typeof error==="object"&&error&&"statusCode" in error&&error.statusCode===413?413:500;
    return reply.code(status).send({error:{code:"REQUEST_FAILED",message:"Request failed. Check input or retry later."}});
  });
  app.setNotFoundHandler((_req,reply)=>reply.code(404).send({error:{message:"Not found"}}));
  app.get("/api/health",async()=>{
    await store.ready();
    discovery.sqlite.prepare("select 1 from source_postings limit 1").get();
    return {data:{status:"ok",database:"ok"}};
  });
  registerAuth(app,store,config);
  registerApiRoutes(app,null,discovery);
  registerAnalysis(app,discovery,(req,amount)=>store.reserve(session(req),amount,config.requests,config.tokens),join(dirname(discovery.filePath),"shared-analysis"));
  app.register(async privateApp=>{
    privateApp.addHook("onRoute",route=>{
      // Stateless imports, public repository reads and rendering need authentication,
      // but must not hold a DB connection while waiting for a browser or network.
      if(["/api/profile/preview","/api/profile/github","/api/preparation-pdf"].includes(route.url))return;
      const handler=route.handler;
      route.handler=async function(req,reply){
        return store.privateRequest(session(req),!["GET","HEAD"].includes(req.method),async()=>handler.call(this,req,reply));
      };
    });
    registerProfile(privateApp,"",null,discovery);
  });
  if(serve){
    const index=readFileSync("web/dist/index.html","utf8").replace("<head>",'<head><meta name="shortlist-hosted" content="true">'+(config.emailEnabled?'<meta name="shortlist-email" content="true">':''));
    if(!index.includes("shortlist-hosted"))throw Error("Hosted shell missing");
    for(const file of readdirSync("web/dist/assets")){
      if(!/^[\w.-]+\.(js|css)$/.test(file))continue;
      const asset=readFileSync("web/dist/assets/"+file);
      app.get("/assets/"+file,(_req,reply)=>reply.type(file.endsWith(".css")?"text/css":"application/javascript").send(asset));
    }
    for(const path of ["/","/career","/discovery","/profile","/explore","/applications","/prepare/:id"])
      app.get(path,(_req,reply)=>reply.type("text/html").send(index));
  }
  return app;
}
