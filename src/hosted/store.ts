import postgres from "postgres";
import {AsyncLocalStorage} from "node:async_hooks";
import {createHash,randomBytes} from "node:crypto";
import {ApiError} from "../api/errors.js";
import type {Pack} from "../preparation/routes.js";
import type {State} from "../hunter/storage.js";

export type Query=(statement:string,args?:string[])=>Promise<Record<string,unknown>[]>;
export interface Pool {
  transaction<T>(work:(q:Query)=>Promise<T>):Promise<T>;
  close():Promise<void>;
}
export function connect(url:string,certificate?:string):Pool{
  const db=postgres(url,{max:4,prepare:false,ssl:certificate?{ca:Buffer.from(certificate,"base64").toString("utf8"),rejectUnauthorized:true}:"verify-full",connect_timeout:8,idle_timeout:20,onnotice:()=>{}});
  return {
    async transaction<T>(work:(q:Query)=>Promise<T>){
      const result=await db.begin(async sql=>({value:await work(async(s,args=[])=>sql.unsafe(s,args))}));
      return result.value as T;
    },
    close:()=>db.end({timeout:5})
  };
}
interface Workspace {
  candidate?:unknown;
  leads:Record<string,State>;
  packs:Pack[];
  answers:Record<string,string>;
}
const scope=new AsyncLocalStorage<Workspace>();
export function workspace(){
  const value=scope.getStore();
  if(!value)throw Error("Missing authenticated workspace");
  return value;
}
export const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
export const nonce=()=>randomBytes(32).toString("base64url");
export const denied=()=>new ApiError(401,"BAD_REQUEST","Sign in with an invited account.");
export class Store{
  constructor(readonly pool:Pool){}
  async ready(){
    const [row]=await this.pool.transaction(q=>q("select current_user as role, row_security_active('shortlist.accounts') and row_security_active('shortlist.feedback') as secured"));
    if(row?.role!=="shortlist_app"||row.secured!==true)throw Error("Unsafe database role");
  }
  async invited(email:string){
    return this.pool.transaction(async q=>(await q("select shortlist.invited($1) as ok",[email]))[0]?.ok===true);
  }
  async login(uid:string,previous=""){
    const token=nonce();
    await this.pool.transaction(async q=>{
      if(previous){
        await q("select set_config('shortlist.digest',$1,true)",[digest(previous)]);
        await q("select shortlist.logout()");
      }
      if(!(await q("select shortlist.issue($1,$2) as ok",[uid,digest(token)]))[0]?.ok)throw denied();
      await q("select set_config('shortlist.digest',$1,true)",[digest(token)]);
      await q("insert into shortlist.accounts(owner) values(shortlist.identity()) on conflict do nothing");
    });
    return token;
  }
  run<T>(token:string,fn:(q:Query,uid:string,consent:boolean)=>Promise<T>){
    if(!token)throw denied();
    return this.pool.transaction(async q=>{
      await q("select set_config('shortlist.digest',$1,true)",[digest(token)]);
      const [row]=await q("select owner, consent_at is not null as approved from shortlist.accounts where owner=shortlist.identity()");
      if(!row||typeof row.owner!=="string")throw denied();
      return fn(q,row.owner,row.approved===true);
    });
  }
  async privateRequest<T>(token:string,write:boolean,handle:()=>Promise<T>){
    return this.run(token,async(q,uid,consent)=>{
      if(!consent)throw denied();
      const [row]=await q("select payload from shortlist.accounts where owner=$1"+(write?" for update":""),[uid]);
      if(!row)throw denied();
      const state:Workspace={leads:{},packs:[],answers:{},...row.payload as Partial<Workspace>};
      const result=await scope.run(state,handle);
      if(write){
        const data=JSON.stringify(state);
        if(Buffer.byteLength(data)>15_000_000)throw new ApiError(413,"BAD_REQUEST","Beta storage limit reached. Export your data before clearing.");
        await q("update shortlist.accounts set payload=$1::text::jsonb where owner=$2",[data,uid]);
      }
      return result;
    });
  }
  reserve(token:string,amount:number,requests:number,tokens:number){
    return this.run(token,async(q,uid,approved)=>{
      if(!approved)return false;
      return (await q(`update shortlist.accounts set usage_day=current_date,
        requests=case when usage_day=current_date then requests+1 else 1 end,
        tokens=case when usage_day=current_date then tokens+$1::int else $1::int end
        where owner=$2 and (case when usage_day=current_date then requests else 0 end)<$3::int
        and (case when usage_day=current_date then tokens else 0 end)+$1::int<=$4::int returning owner`,
        [String(amount),uid,String(requests),String(tokens)])).length===1;
    });
  }
}
