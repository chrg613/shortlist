import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {Store,type Pool,type Query} from "../src/hosted/store.js";
import {settings} from "../src/hosted/auth.js";
import {hostedApp} from "../src/hosted/app.js";
import {openDatabase,runMigrations} from "../src/db/client.js";

test("hosted build signs in, persists consent and feedback, exports, renders PDF and signs out",async({page})=>{
  const pg=new PGlite();
  const pool:Pool={transaction<T>(fn:(q:Query)=>Promise<T>){
    return pg.transaction(tx=>fn(async(s,p)=>(await tx.query<Record<string,unknown>>(s,p)).rows));
  },close:()=>pg.close()};
  const uid="12111111-1111-4111-8111-111111111111";
  const db=openDatabase(":memory:");
  runMigrations(db.db,"drizzle");
  const config=settings({SHORTLIST_EMAIL_ENABLED:"true",APP_ORIGIN:"https://college.example",SUPABASE_URL:"https://fixture.supabase.co",SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"});
  const original=globalThis.fetch;
  process.env.SHORTLIST_AI_ENABLED="false";
  const app=hostedApp(new Store(pool),config,db);
  try{
    await pg.exec(`create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      insert into auth.users values ('${uid}','student@example.org',now());`+readFileSync("supabase/migrations/001_beta.sql","utf8")+
      "insert into shortlist.invites(email) values('student@example.org');set role shortlist_app;");
    globalThis.fetch=async url=>{
      if(!String(url).startsWith(config.platform+"/auth/v1/"))throw Error("Unexpected network");
      return Response.json({access_token:"synthetic",id:uid,email:"student@example.org",email_confirmed_at:"2026-01-01"});
    };
    await page.route("**/*",async route=>{
      const r=route.request(),url=new URL(r.url());
      if(url.origin!==config.origin)return route.abort();
      const headers=await r.allHeaders();
      const result=await app.inject({url:url.pathname+url.search,method:r.method() as "GET"|"POST"|"PUT"|"DELETE",headers:{...headers,host:url.host},
        ...(r.postData()?{payload:r.postData()!}:{})});
      const out=Object.fromEntries(Object.entries(result.headers).map(([k,v])=>[k,String(v)]));
      return route.fulfill({status:result.statusCode,headers:out,body:result.rawPayload});
    });
    await page.goto(config.origin);
    await page.getByLabel("Email",{exact:true}).fill("student@example.org");
    await page.getByText("Email me a code").click();
    await page.getByLabel(/enter your email code/).fill("123456");
    await page.getByText("Verify code").click();
    await page.getByText("Agree and continue").click();
    await expect(page.getByRole("heading",{name:"Career Plan"})).toBeVisible();
    await page.reload();
    await page.getByText("Feedback & privacy").click();
    await expect(page.getByText("Report a public issue")).toHaveCount(0);
    await page.getByLabel("Feedback",{exact:true}).fill("Synthetic feedback");
    await page.getByText("Submit feedback").click();
    await expect(page.getByText("Feedback saved privately.")).toBeVisible();
    const [download]=await Promise.all([page.waitForEvent("download"),page.getByText("Export my data").click()]);
    expect(readFileSync(await download.path(),"utf8")).toContain("Synthetic feedback");
    expect(await page.evaluate(async()=>{
      const response=await fetch("/api/preparation-pdf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({resume:true,text:"Synthetic student"})});
      return (await response.text()).slice(0,5);
    })).toBe("%PDF-");
    await page.getByText("Sign out").click();
    await expect(page.getByText("Continue with Google")).toBeVisible();
  }finally{globalThis.fetch=original;await app.close();db.close();await pg.close();}
});
