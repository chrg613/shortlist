import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {z} from "zod";
import {openDatabase,runMigrations,type DatabaseConnection} from "../db/client.js";
import {runUnifiedRefresh} from "../discovery/refresh-cli.js";
import {loadSourceRegistry,DEFAULT_SOURCES_PATH} from "../discovery/registry.js";
import {settings} from "./auth.js";
import {connect,Store} from "./store.js";
import {hostedApp} from "./app.js";

export function schedule(db:DatabaseConnection,time:string,refresh:typeof runUnifiedRefresh=runUnifiedRefresh){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error("Invalid schedule");
  const registry=loadSourceRegistry(DEFAULT_SOURCES_PATH).filter(s=>s.enabled);
  db.sqlite.exec("create table if not exists beta_runs(day text primary key, started text, finished text, successes int, failures int)");
  db.sqlite.exec("create table if not exists beta_source_status(company text primary key, failed integer not null, attempted text not null)");
  let running:Promise<void>|undefined;
  async function run(manual=false){
    const now=new Date().toISOString();
    const day=now.slice(0,10);
    if(!manual&&now.slice(11,16)<time&&db.sqlite.prepare("select 1 from source_postings limit 1").get())return;
    const key=manual?"operator-"+now:day;
    if(manual&&db.sqlite.prepare("select 1 from beta_runs where started>?").get(new Date(Date.now()-300000).toISOString()))return;
    const claimed=db.sqlite.prepare("insert into beta_runs(day,started) values(?,?) on conflict(day) do update set started=excluded.started where finished is null and started<?")
      .run(key,now,new Date(Date.now()-3600000).toISOString());
    if(!claimed.changes)return;
    let ok=0;
    for(const source of registry){
      let saveDir:string|undefined;
      let success=false;
      try{
        saveDir=mkdtempSync(join(tmpdir(),"beta-public-"));
        const result=await refresh({db:db.db,registry,sourceKey:source.companyKey,saveDir});
        success=result.successfulSources.includes(source.companyKey)&&!result.failedSources.length&&!result.warnings.length;
        if(success)ok++;
      }catch{/* A failed board does not cancel the rest of the run. */}
      finally{if(saveDir)rmSync(saveDir,{recursive:true,force:true});}
      db.sqlite.prepare("insert or replace into beta_source_status(company,failed,attempted) values(?,?,?)")
        .run(source.displayName,success?0:1,now);
    }
    db.sqlite.prepare("update beta_runs set finished=?,successes=?,failures=? where day=?").run(new Date().toISOString(),ok,registry.length-ok,key);
    console.info("Discovery refresh complete",ok,registry.length-ok);
  }
  function tick(manual=false){running??=run(manual).catch(()=>console.error("Discovery refresh interrupted")).finally(()=>{running=undefined;});}
  const operator=()=>tick(true);
  process.on("SIGUSR2",operator);
  const timer=setInterval(()=>tick(),60000);
  tick();
  return async()=>{process.off("SIGUSR2",operator);clearInterval(timer);await running;};
}
export function onVolume(path:string,mount:string|undefined){
  return !!mount&&mount!=="/"&&resolve(path).startsWith(resolve(mount)+sep);
}
export async function startHosted(){
  const env=process.env;
  if(env.SHORTLIST_MODE!=="hosted"||env.VITE_DEMO_MODE==="true"||process.argv.length!==2)throw Error();
  const config=settings(env);
  const url=z.url().parse(env.DATABASE_URL);
  const parsed=new URL(url);
  if(!/^postgres(ql)?:$/.test(parsed.protocol)||!/^shortlist_app(\.[\w-]+)?$/.test(parsed.username)||!parsed.password||parsed.search)throw Error();
  const path=z.string().regex(/^\/.+\.db$/).parse(env.HOSTED_DISCOVERY_PATH);
  if(env.RAILWAY_ENVIRONMENT_ID&&!onVolume(path,env.RAILWAY_VOLUME_MOUNT_PATH))
    console.warn("Discovery volume unverified. Check the Railway mount before relying on persistence.");
  const store=new Store(connect(url,env.SUPABASE_DB_CA_BASE64));
  await store.ready();
  const db=openDatabase(path);
  runMigrations(db.db);
  const app=hostedApp(store,config,db);
  const port=z.coerce.number().int().min(1).max(65535).parse(env.PORT??3001);
  let stop:ReturnType<typeof schedule>|undefined;
  app.addHook("onClose",async()=>{await stop?.();db.close();await store.pool.close()});
  process.once("SIGTERM",()=>void app.close());
  process.once("SIGINT",()=>void app.close());
  await app.listen({host:"0.0.0.0",port});
  const time=env.DISCOVERY_UTC?.trim()||"02:30";
  if(time!=="off"){
    stop=schedule(db,time);
    console.info("Daily discovery UTC",time);
  }
  else process.on("SIGUSR2",()=>console.info("Discovery disabled"));
}
