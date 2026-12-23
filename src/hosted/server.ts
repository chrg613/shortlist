import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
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
  let running:Promise<void>|undefined;
  async function run(){
    const now=new Date().toISOString();
    if(now.slice(11,16)<time)return;
    const claimed=db.sqlite.prepare("insert or ignore into beta_runs(day,started) values(?,?)").run(now.slice(0,10),now);
    if(!claimed.changes)return;
    let ok=0;
    for(const source of registry){
      const saveDir=mkdtempSync(join(tmpdir(),"beta-public-"));
      try{
        const result=await refresh({db:db.db,registry,sourceKey:source.companyKey,saveDir});
        if(result.successfulSources.length&&!result.failedSources.length&&!result.warnings.some(w=>w.includes("import warning")))ok++;
      }catch{/* A failed board does not cancel the rest of the run. */}
      finally{rmSync(saveDir,{recursive:true,force:true});}
    }
    db.sqlite.prepare("update beta_runs set finished=?,successes=?,failures=? where day=?").run(new Date().toISOString(),ok,registry.length-ok,now.slice(0,10));
    console.info("Discovery refresh complete",ok,registry.length-ok);
  }
  function tick(){running??=run().catch(()=>console.error("Discovery refresh interrupted")).finally(()=>{running=undefined;});}
  const timer=setInterval(tick,60000);
  tick();
  return async()=>{clearInterval(timer);await running;};
}
export async function startHosted(){
  const env=process.env;
  if(env.SHORTLIST_MODE!=="hosted"||env.VITE_DEMO_MODE==="true"||process.argv.length!==2)throw Error();
  const config=settings(env);
  const url=z.url().parse(env.DATABASE_URL);
  const parsed=new URL(url);
  if(!/^postgres(ql)?:$/.test(parsed.protocol)||!/^shortlist_app(\.[\w-]+)?$/.test(parsed.username)||!parsed.password||parsed.search)throw Error();
  const path=z.string().regex(/^\/.+\.db$/).parse(env.HOSTED_DISCOVERY_PATH);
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
  if(env.DISCOVERY_UTC)stop=schedule(db,env.DISCOVERY_UTC);
}
