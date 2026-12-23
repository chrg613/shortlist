import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {Store,type Pool,type Query} from "../src/hosted/store.js";
import {settings} from "../src/hosted/auth.js";
import {hostedApp} from "../src/hosted/app.js";
import {openDatabase,runMigrations} from "../src/db/client.js";
import {cases} from "./college.js";

const config=settings({SHORTLIST_EMAIL_ENABLED:"true",APP_ORIGIN:"https://college.example",SUPABASE_URL:"https://fixture.supabase.co",SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"});
const a="12111111-1111-4111-8111-111111111111", b="22222222-2222-4222-8222-222222222222";
test("Supabase-shaped PostgreSQL schema, forced RLS and authenticated Fastify routes",async t=>{
  const pg=new PGlite();
  const pool:Pool={
    transaction<T>(work:(q:Query)=>Promise<T>){
      return pg.transaction(async tx=>work(async(s,params)=>(await tx.query<Record<string,unknown>>(s,params)).rows));
    },close:()=>pg.close()
  };
  const store=new Store(pool);
  const db=openDatabase(":memory:");
  runMigrations(db.db);
  const app=hostedApp(store,config,db,false);
  t.after(async()=>{await app.close();db.close();await pg.close()});
  await pg.exec(`create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    insert into auth.users values ('${a}','a@example.org',now()),('${b}','b@example.org',now());`);
  await pg.exec(readFileSync("supabase/migrations/001_beta.sql","utf8"));
  await assert.rejects(store.ready());
  await assert.rejects(pg.exec("insert into auth.users values ('22222222-2222-4222-8222-222222222223','not-invited@example.org',now())"));
  await pg.exec("insert into shortlist.invites(email) values ('a@example.org'); set role shortlist_app");
  await store.ready();
  await assert.rejects(store.login(b));
  await pg.exec("reset role; insert into shortlist.invites(email) values ('b@example.org'); set role shortlist_app");
  const headers={host:"college.example",origin:config.origin,"content-type":"application/json"};
  const getSession=async(cookie:string)=>(await app.inject({url:"/auth/session",headers:{host:headers.host,cookie}})).json();
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    assert.ok(url.startsWith(config.platform+"/auth/v1/"));
    if(url.endsWith("/token?grant_type=pkce"))return Response.json({access_token:"a@example.org"});
    if(url.endsWith("/verify"))return Response.json({access_token:JSON.parse(String(init.body)).email});
    if(url.endsWith("/user")){
      const email=new Headers(init.headers).get("authorization")!.slice(7);
      return Response.json({email,id:email.startsWith("a")?a:b,email_confirmed_at:"2026-10-10"});
    }
    return Response.json({});
  });
  async function login(name:string){
    const r=await app.inject({url:"/auth/verify",method:"POST",headers,payload:{email:name+"@example.org",token:"123456"}});
    assert.equal(r.statusCode,200,r.body);
    const auth=r.cookies.find(c=>c.name==="__Host-shortlist")!;
    assert.ok(auth.secure&&auth.httpOnly);
    const cookie=auth.name+"="+auth.value;
    const info=await getSession(cookie);
    const h={...headers,cookie,"x-shortlist-session":info.tag as string};
    const call=(url:string,method:"GET"|"PUT"|"POST"|"DELETE"="GET",payload?:object)=>app.inject({url,method,headers:h,...(payload?{payload}:{})});
    assert.equal((await call("/api/profile")).statusCode,403);
    assert.equal((await call("/api/account/consent","PUT",{agree:true})).statusCode,200);
    return {call,h,token:auth.value};
  }
  assert.equal((await app.inject({url:"/api/profile",headers})).statusCode,401);
  const google=await app.inject({url:"/auth/google",method:"POST",headers,payload:{}});
  const redirect=new URL(google.json().url);
  assert.equal(redirect.origin,config.platform);
  assert.equal(redirect.searchParams.get("redirect_to"),config.origin+"/auth/callback");
  assert.ok(redirect.searchParams.get("code_challenge"));
  const expired=await app.inject({url:"/auth/callback?code=synthetic",headers:{host:headers.host}});
  assert.equal(expired.headers.location,"/?login=failed&reason=expired");
  const callback=await app.inject({url:"/auth/callback?code=synthetic",headers:{host:headers.host,cookie:"__Host-pkce="+google.cookies[0]!.value}});
  assert.equal(redirect.searchParams.get("prompt"),"select_account");
  assert.match(String(callback.headers.location),/^\/#signed-in=[a-f0-9]{64}$/);
  const googleSession="__Host-shortlist="+callback.cookies[0]!.value;
  assert.equal((await getSession(googleSession)).consent,false);
  const info=await getSession(googleSession);
  assert.equal(callback.headers.location,"/#signed-in="+info.fingerprint);
  const rotated=await app.inject({url:"/auth/verify",method:"POST",headers:{...headers,cookie:googleSession},payload:{email:"b@example.org",token:"123456"}});
  assert.equal(rotated.statusCode,200);
  const replacement="__Host-shortlist="+rotated.cookies[0]!.value;
  const fresh=await getSession(replacement);
  assert.notEqual(fresh.fingerprint,info.fingerprint);
  assert.equal((await getSession(googleSession)).error.code,"BAD_REQUEST");
  await app.inject({url:"/auth/logout",method:"POST",headers:{...headers,cookie:replacement,"x-shortlist-session":fresh.tag},payload:{}});
  assert.equal((await getSession(replacement)).error.code,"BAD_REQUEST");
  const probe={host:"healthcheck.railway.app"};
  assert.equal((await app.inject({url:"/api/health",headers:probe})).statusCode,200);
  for(const url of ["/api/health?x=1","/api/profile","/auth/session","/"])
    assert.equal((await app.inject({url,headers:probe})).statusCode,403);
  assert.equal((await app.inject({url:"/api/health",headers:{...probe,origin:config.origin}})).statusCode,403);
  assert.equal((await app.inject({url:"/api/health",method:"POST",headers:probe})).statusCode,403);
  assert.equal((await app.inject({url:"/auth/verify",method:"POST",headers,payload:{email:"a@example.org",token:"123456",id:b}})).statusCode,400);
  const A=await login("a"),B=await login("b");
  assert.equal((await app.inject({url:"/auth/logout",method:"POST",headers:{...A.h,cookie:B.h.cookie},payload:{}})).statusCode,401);
  assert.equal((await B.call("/api/profile")).statusCode,200);
  await pg.exec("reset role; update shortlist.invites set enabled=false where email='a@example.org'; set role shortlist_app");
  assert.equal((await A.call("/api/profile")).statusCode,401);
  assert.equal((await B.call("/api/profile")).statusCode,200);
  await assert.rejects(store.login(a));
  await pg.exec("reset role; update shortlist.invites set enabled=true; set role shortlist_app");
  assert.equal((await app.inject({url:"/api/profile",headers:{...A.h,origin:"https://other.example"}})).statusCode,403);
  assert.equal((await app.inject({url:"/api/profile",headers:{...A.h,cookie:B.h.cookie}})).statusCode,401);
  assert.equal((await A.call("/api/applications")).statusCode,404);
  const save={revision:null,profile:cases.Engineering};
  assert.equal((await A.call("/api/profile","PUT",{...save,userId:b})).statusCode,400);
  const updates=await Promise.all([B.call("/api/profile","PUT",save),B.call("/api/profile","PUT",save)]);
  assert.deepEqual(updates.map(r=>r.statusCode).sort(),[200,409],updates.map(r=>r.body).join("").slice(0,120));
  assert.equal((await A.call("/api/profile")).json().data.profile,null);
  const readPlan=async(user:typeof A)=>(await user.call("/api/profile/plan")).json();
  const [empty,engineering]=await Promise.all([readPlan(A),readPlan(B)]);
  assert.deepEqual(Object.keys(empty).sort(),["goal","revision"]);
  assert.equal(empty.revision,null);
  assert.ok(engineering.strengths.length);
  assert.equal((await A.call("/api/profile/matches")).json().data,null);
  assert.equal((await A.call("/api/profile","PUT",{revision:null,profile:{...cases.Geography,claims:[]}})).statusCode,200);
  const [geography,unchanged]=await Promise.all([readPlan(A),readPlan(B)]);
  assert.notDeepEqual(geography.strengths,engineering.strengths);
  assert.notDeepEqual(geography.days,engineering.days);
  assert.deepEqual(unchanged.strengths,engineering.strengths);
  const rev=(await B.call("/api/profile")).json().data.revision;
  assert.equal((await A.call("/api/profile","DELETE",{revision:rev,confirm:true})).statusCode,409);
  const pack=(await B.call("/api/preparation","POST",{kind:"base"})).json();
  assert.ok(pack.id);
  const path="/api/preparation/"+pack.id;
  const detail=(await B.call(path)).json();
  assert.ok(detail.documents.resume.includes("Avery"));
  assert.equal((await A.call(path)).statusCode,404);
  assert.equal((await A.call(path+"?version=1")).statusCode,404);
  assert.equal((await A.call(path,"PUT",{version:1,documents:detail.documents,status:"Draft",confirm:false})).statusCode,404);
  assert.equal((await A.call(path+"/regenerate","POST",{confirm:true,version:1})).statusCode,404);
  assert.equal((await A.call("/api/preparation-pdf","POST",{id:pack.id})).statusCode,400);
  assert.equal((await B.call("/api/feedback","POST",{category:"match",message:"private fixture"})).statusCode,200);
  assert.equal((await B.call("/api/profile/explore/pixxel.space","PUT",{status:"saved",draft:"private fixture"})).statusCode,200);
  assert.doesNotMatch((await A.call("/api/account/export")).body,/Avery|private fixture/);
  assert.match((await B.call("/api/account/export")).body,/private fixture/);
  await store.run(A.token,async q=>{
    assert.deepEqual((await q("select owner from shortlist.accounts")).map(r=>r.owner),[a]);
    assert.equal((await q("select * from shortlist.feedback")).length,0);
    assert.equal((await q("update shortlist.accounts set payload='{}' where owner=$1 returning owner",[b])).length,0);
  });
  await assert.rejects(store.run(A.token,q=>q("insert into shortlist.feedback(owner,category,message) values($1,'bug','test')",[b])));
  await assert.rejects(store.run(A.token,q=>q("delete from shortlist.accounts where owner=$1",[b])));
  assert.ok(await store.reserve(A.token,100,1,200));
  assert.ok(!await store.reserve(A.token,100,1,200));
  assert.ok(await store.reserve(B.token,100,1,200));
  assert.equal((await A.call("/api/account","DELETE",{confirm:"DELETE",owner:b})).statusCode,400);
  assert.equal((await A.call("/api/feedback","POST",{category:"bug",message:"delete me"})).statusCode,200);
  assert.equal((await A.call("/api/account","DELETE",{confirm:"DELETE"})).statusCode,200);
  assert.equal((await A.call("/api/profile")).statusCode,401);
  assert.match((await B.call(path)).body,/Avery/);
  await pg.exec("reset role; update shortlist.sessions set expires=now()-interval '1 minute'; set role shortlist_app");
  assert.equal((await B.call(path)).statusCode,401);
  assert.equal((await B.call("/api/account/export")).statusCode,401);
  await pg.exec("reset role");
  assert.deepEqual((await pg.query("select id from auth.users")).rows,[{id:b}]);
  assert.deepEqual((await pg.query("select owner from shortlist.accounts")).rows,[{owner:b}]);
  assert.deepEqual((await pg.query("select owner from shortlist.feedback")).rows,[{owner:b}]);
});

import {schedule,onVolume} from "../src/hosted/server.js";
test("one scheduler claim per UTC day, isolated failure, no real refresh",async()=>{
  const db=openDatabase(":memory:");
  try{
    let calls=0;
    const refresh:Parameters<typeof schedule>[2]=async options=>{
      if(++calls===1)throw Error("fixture");
      return {mode:"online",successfulSources:[options.sourceKey!],failedSources:[],retrievedPostings:0,
        duplicateCapturesSkipped:0,newPostings:0,changedPostings:0,unchangedPostings:0,newNormalizedRecords:0,
        internshipCount:0,savedFiles:[],warnings:[]};
    };
    assert.throws(()=>schedule(db,"24:00",refresh));
    await schedule(db,"00:00",refresh)();
    const first=calls;
    assert.ok(first>1);
    await schedule(db,"00:00",refresh)();
    assert.equal(calls,first);
    assert.deepEqual(db.sqlite.prepare("select successes, failures from beta_runs").get(),{successes:first-1,failures:1});
  }finally{db.close()}
});

test("hosted login defaults to Google and rejects cross-project databases",()=>{
  const env={APP_ORIGIN:config.origin,SUPABASE_URL:config.platform,SUPABASE_PUBLISHABLE_KEY:config.key};
  const url="postgresql://shortlist_app.fixture:synthetic@aws-0-region.pooler.supabase.com:5432/postgres";
  assert.equal(settings({...env,DATABASE_URL:url}).emailEnabled,false);
  for(const DATABASE_URL of [url.replace("fixture","other"),url.replace("5432","6543"),"postgresql://shortlist_app:synthetic@db.other.supabase.co/postgres"])
    assert.throws(()=>settings({...env,DATABASE_URL}));
});

test("empty hosted storage catches up before the UTC slot and reports isolated errors",async()=>{
  const db=openDatabase(":memory:");
  runMigrations(db.db);
  let attempts=0;
  try{
    const stop=schedule(db,"23:59",async()=>{attempts++;throw Error("offline test")});
    await stop();
    assert.ok(attempts>0);
    const {getDiscoveryOverview}=await import("../src/api/services/discovery.js");
    const health=getDiscoveryOverview(db);
    assert.equal(health.failedSources.length,attempts);
    assert.equal(health.activePostings,0);
    assert.equal(health.latestSuccessAt,null);
  }finally{db.close()}
});

test("Railway discovery path must be inside the reported volume",()=>{
  assert.ok(onVolume("/state/discovery.db","/state"));
  assert.ok(!onVolume("/state-copy/discovery.db","/state"));
  assert.ok(!onVolume("/state/../tmp/discovery.db","/state"));
  assert.ok(!onVolume("/state/discovery.db",undefined));
});

test("open Google registration keeps sessions owner-scoped, blocks disabled users and rolls back",async t=>{
  const pg=new PGlite();
  t.after(()=>pg.close());
  const store=new Store({
    transaction<T>(work:(q:Query)=>Promise<T>){
      return pg.transaction(tx=>work(async(s,p)=>(await tx.query<Record<string,unknown>>(s,p)).rows));
    },close:()=>pg.close()
  });
  await pg.exec("create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb)");
  await pg.exec(readFileSync("supabase/migrations/001_beta.sql","utf8"));
  await pg.exec(readFileSync("supabase/operator/open-google.sql","utf8"));
  await assert.rejects(pg.exec(`insert into auth.users values ('${a}','a@example.org',now(),'{"provider":"email"}')`));
  await pg.exec(`insert into auth.users values ('${a}','a@example.org',now(),'{"provider":"google"}'),
    ('${b}','b@example.org',null,'{"provider":"google"}'); set role shortlist_app`);
  await assert.rejects(store.login(b));
  const first=await store.login(a);
  await pg.exec("reset role; update auth.users set email_confirmed_at=now(); set role shortlist_app");
  const second=await store.login(b);
  for(const [token,owner,other] of [[first,a,b],[second,b,a]] as const){
    await store.run(token,async q=>{
      assert.deepEqual(await q("select owner from shortlist.accounts"),[{owner}]);
      assert.deepEqual(await q("update shortlist.accounts set consent_at=now() where owner=$1 returning owner",[other]),[]);
    });
  }
  await pg.exec("reset role; insert into shortlist.invites values ('a@example.org',false); set role shortlist_app");
  await assert.rejects(store.run(first,async()=>true));
  await assert.rejects(store.login(a));
  await pg.exec("reset role");
  await pg.exec(readFileSync("supabase/operator/invite-only.sql","utf8"));
  await pg.exec("set role shortlist_app");
  await assert.rejects(store.run(second,async()=>true));
  await assert.rejects(store.login(b));
});
