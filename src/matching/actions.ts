import {createHash} from "node:crypto";
import type {Career} from "./plan.js";
import type {Posting} from "./requirements.js";

// Do not treat publication, graduation or start dates as closing dates.
export function deadline(job:Posting){
  const dates=[...job.description.matchAll(/\b(?:application deadline|apply by|applications close)\s*[:–-]?\s*(\d{4}-\d\d-\d\d)\b/gi)];
  const value=dates.length===1?dates[0]?.[1]:undefined;
  if(!value||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)return;
  return value;
}

export type Action={key:string;action:string;reason:string;minutes:number};
export function actionId(key:string){
  return createHash("sha256").update(key).digest("hex").slice(0,16);
}

// Keep completion, time limits and ordering independent of any future copy suggestions.
export function scheduleActions(input:Action[],goal:Career){
  const days=input.map(({key,action,reason,minutes})=>{
    const legacy=actionId(action);
    const id=goal.progress[legacy]?legacy:actionId(key);
    const status=goal.progress[id]??"Open";
    return {id,action,reason,minutes:Math.min(minutes,goal.minutes),status};
  });
  const today=days.find(day=>day.status==="Open")??null;
  return {days,today};
}
