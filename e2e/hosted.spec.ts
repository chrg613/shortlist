import {cases} from "../test/college.js";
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
  const second="22111111-1111-4111-8111-111111111111";
  let release!:()=>void;
  const delay=new Promise<void>(resolve=>{release=resolve});
  let switching=false,firstLogout=true;
  const db=openDatabase(":memory:");
  runMigrations(db.db,"drizzle");
  const config=settings({SHORTLIST_EMAIL_ENABLED:"true",APP_ORIGIN:"https://college.example",SUPABASE_URL:"https://fixture.supabase.co",SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"});
  const original=globalThis.fetch;
  process.env.SHORTLIST_AI_ENABLED="false";
  const app=hostedApp(new Store(pool),config,db);
  try{
    await pg.exec(`create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      insert into auth.users values ('${uid}','student@example.org',now()),('${second}','second@example.org',now());`+readFileSync("supabase/migrations/001_beta.sql","utf8")+
      "insert into shortlist.invites(email) values('student@example.org'),('second@example.org');set role shortlist_app;");
    globalThis.fetch=async url=>{
      if(!String(url).startsWith(config.platform+"/auth/v1/"))throw Error("Unexpected network");
      if(switching)return Response.json({access_token:"second",id:second,email:"second@example.org",email_confirmed_at:"2026-01-01"});
      return Response.json({access_token:"synthetic",id:uid,email:"student@example.org",email_confirmed_at:"2026-01-01"});
    };
    await page.context().route("**/*",async route=>{
      const r=route.request(),url=new URL(r.url());
      if(url.origin===config.platform&&url.pathname==="/auth/v1/authorize"){
        switching=true;
        return route.fulfill({contentType:"text/html",body:`<a href="${config.origin}/auth/callback?code=second">Choose second account</a>`});
      }
      if(url.pathname==="/auth/logout"&&firstLogout){
        firstLogout=false;
        await delay;
        return route.fulfill({status:503});
      }
      if(url.origin!==config.origin)return route.abort();
      const headers=await r.allHeaders();
      const result=await app.inject({url:url.pathname+url.search,method:r.method() as "GET"|"POST"|"PUT"|"DELETE",headers:{...headers,host:url.host},
        ...(r.postData()?{payload:r.postData()!}:{})});
      const out=Object.fromEntries(Object.entries(result.headers).map(([k,v])=>[k,Array.isArray(v)?v.join("\n"):String(v)]));
      // Playwright routing skips subsequent requests in an HTTP redirect chain.
      if(result.statusCode===302&&url.pathname==="/auth/callback"){
        return route.fulfill({contentType:"text/html",headers:{"set-cookie":String(result.headers["set-cookie"]![0])},
          body:`<meta http-equiv="refresh" content="0;url=${out.location}">`});
      }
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
    const id=await page.evaluate(async profile=>{
      const save=await fetch("/api/profile",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({profile,revision:null})});
      if(!save.ok)throw Error("Profile save failed");
      return (await (await fetch("/api/preparation",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"base"})})).json()).id;
    },cases.Engineering);
    expect(id).toBeTruthy();
    const other=await page.context().newPage();
    await other.goto(config.origin);
    await other.getByText("Continue with Google").click();
    await other.getByText("Choose second account").click();
    await other.getByText("Agree and continue").click();
    await expect(other.getByRole("heading",{name:"Career Plan"})).toBeVisible();
    await expect(other.getByText("Start your plan")).toBeVisible();
    await expect(other.getByText("Your skill evidence")).toHaveCount(0);
    await other.goto(config.origin+"/discovery");
    await expect(other.getByRole("button",{name:"My matches"})).toHaveAttribute("aria-pressed","true");
    await expect(page.getByText("Continue with Google")).toBeVisible();
    await page.reload();
    expect(await other.evaluate(async draft=>[
      (await (await fetch("/api/profile")).json()).data.profile,
      (await fetch("/api/preparation/"+draft)).status,
      (await (await fetch("/api/account/export")).json()).feedback
    ],id)).toEqual([null,404,[]]);
    await other.getByText("Sign out",{exact:true}).click();
    await expect(other.getByText("Signing out…")).toBeVisible();
    await expect(other.locator("[data-session=active]")).toHaveCount(0);
    release();
    await other.getByText("Retry sign out").click();
    await expect(other.getByText("Continue with Google")).toBeVisible();
    await other.reload();
    await expect(other.getByText("Continue with Google")).toBeVisible();
    await expect(page.getByText("Continue with Google")).toBeVisible();
  }finally{globalThis.fetch=original;await app.close();db.close();await pg.close();}
});
