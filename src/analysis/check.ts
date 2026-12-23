import {z} from "zod";
import {fileURLToPath} from "node:url";
import {benchmarkUsage,gemini} from "./provider.js";
import {validateClaims} from "./claims.js";

export async function check(env:NodeJS.ProcessEnv,minimal=false){
  const usage=benchmarkUsage();
  const provider=gemini({...env,SHORTLIST_AI_ENABLED:"true"},usage,minimal);
  const origin=(name:string)=>!env[name]?"default or missing":env["SHORTLIST_SOURCE_"+name]===".env"?".env":"shell";
  const config={schema:minimal?"minimal":"application",model:provider?.model??null,keySource:origin("GEMINI_API_KEY"),modelSource:origin("SHORTLIST_GEMINI_MODEL")};
  if(!provider)return {...config,...usage,failure:"invalid_configuration",ok:false};
  const text="Python is required.";
  try{
    const result=await provider.generate({kind:"job",text},AbortSignal.timeout(15000));
    if(minimal)z.strictObject({value:z.literal("Python")}).parse(result.data);
    else {
      const {claims,rejected}=validateClaims("job",text,result.data);
      if(rejected||!claims.some(c=>c.category==="requirement"&&c.value==="Python"&&c.strength==="required"))
        usage.failure="invalid_output";
    }
  }catch{usage.failure??="invalid_output";}
  return {...config,...usage,ok:!usage.failure};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=await check(process.env,process.argv[2]==="--minimal").catch(()=>({ok:false,failure:"invalid_configuration"}));
  console.log(JSON.stringify(result));
  if(!result.ok)process.exitCode=1;
}
