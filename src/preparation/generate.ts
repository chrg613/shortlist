import { z } from "zod";
import { positive,expand,stance,approvedStack } from "../matching/evidence.js";
import { skills } from "../matching/requirements.js";
import type { Profile } from "../matching/rank.js";

export interface Target {
  kind:"job"|"company"|"manual"|"base";
  company:string; role:string; location:string; countries:string[];
  identity:string; requisition:string; listing:string|null; source:string;
  projects?:string[]; focus:string; topics:string[]; requirements:string[]; questions:string[]; blocked:boolean;
}
import {compose,checks,join,sections,reusable,type Block} from "./shared.js";
export * from "./shared.js";
export const content=z.strictObject({
  resume:z.string().max(120000),letter:z.string().max(30000),intro:z.string().max(12000),
  answers:z.array(z.strictObject({question:z.string().trim().min(1).max(200),answer:z.string().max(30000)})).max(100),
  checked:z.array(z.number().int().min(0).max(checks.length-1)).max(checks.length)
});
export type Content=z.infer<typeof content>;
export function generate(profile:Profile|null,target:Target,bank:Record<string,string>={}){
  const blocks:Block[]=[];
  const wanted=new Set(target.topics);
  const relevance=(text:string)=>skills(positive(text)).filter(s=>wanted.has(s)).length;
  const affirmed=(v:string)=>stance(v)==="affirmative";
  function select(items:string[]=[]){
    const clean=items.map(positive).filter(Boolean);
    if(!wanted.size)return clean;
    const sorted=clean.sort((a,b)=>relevance(b)-relevance(a));
    return (sorted.some(relevance)?sorted.filter(relevance):sorted).slice(0,3);
  }
  function stack(items:string[]=[]){
    return items.filter(affirmed).sort((a,b)=>relevance(b)-relevance(a)).map(expand);
  }
  const add=(section:string,text:string,ref:string,priority=relevance(text))=>{
    if(text.trim()) blocks.push({section,text:text.trim(),ref,priority});
  };
  const claims=profile?.claims.filter(c=>c.review==="approved"&&(c.method!=="inferred"||c.field==="Name"))??[];
  const values=(field:string)=>claims.filter(c=>c.field===field).map(c=>c.value);
  const name=values("Name")[0]??"";
  const links=values("Professional link");
  const years=values("Expected graduation");
  const employment:string[]=[];
  for(const field of ["Name","Email","Phone","Location","Professional link"]){
    for(const c of claims.filter(c=>c.field===field)) add("Contact",c.value,field+" · "+c.reference);
  }
  for(const c of claims){
    if(["Name","Email","Phone","Location","Professional link"].includes(c.field)) continue;
    const section=c.field==="Expected graduation"?"Education":c.field==="Contributions"?"Projects":
      ["Internships","Employment"].includes(c.field)?"Experience":c.field;
    if(!affirmed(c.value))continue;
    if(section==="Projects"&&/^(?:https?:\/\/|github\.com\/|[\w.-]+\/[\w.-]+$)/i.test(c.value.trim()))continue;
    add(section,c.field==="Expected graduation"?"Expected graduation · "+c.value:c.value,c.field+" · "+c.reference);
    if(section==="Experience") employment.push(c.value);
  }
  if(profile && "entities" in profile) for(const [i,e] of profile.entities.entries()){
    if(e.review!=="approved"||(e.method==="inferred"&&e.kind!=="Education"))continue;
    const ref=e.kind+" "+(i+1)+" · "+e.evidence.map(s=>s.reference).join(", ");
    switch(e.kind){
      case "Education":{
        const d=e.method==="inferred"?{...e.details,expectedGraduation:undefined}:e.details;
        if(d.expectedGraduation) years.push(d.expectedGraduation);
        add(e.kind,[join(d.institution,d.degree,d.specialization),join(d.startYear&&"Started "+d.startYear,d.expectedGraduation&&"Expected graduation "+d.expectedGraduation,d.cgpa&&"GPA "+d.cgpa,d.location),d.coursework?.length?"Coursework · "+d.coursework.join(", "):""].filter(Boolean).join("\n"),ref);break;
      }
      case "Experience":{
        const d=e.details;
        const title=join(d.role,d.company,d.startDate&&"From "+d.startDate,d.endDate&&"Until "+d.endDate,d.employmentType,d.workMode);
        employment.push(title);
        add(e.kind,[title,stack(approvedStack(d.technologies,d.responsibilities)).join(", ")].filter(Boolean).join("\n"),ref);
        for(const bullet of select(d.responsibilities)) add(e.kind,"• "+bullet,ref+" · "+title+" · responsibility "+((d.responsibilities?.indexOf(bullet)??0)+1));
        break;
      }
      case "Projects":{
        const d=e.details;
        const technologies=[...new Set([...approvedStack(d.technologies,d.description),...e.evidence.flatMap(s=>s.source==="github"?s.confirmedExperience:[])])];
        const cleanLabel=(value?:string)=>value?.replace(/https?:\/\/\S+/gi,"").trim();
        const bullets=select(d.description).map(v=>cleanLabel(v)).filter(v=>v&&v!==d.name&&!/^[\w.-]+\/[\w.-]+$/.test(v));
        const tools=stack(approvedStack(technologies,d.description));
        if(!bullets.length&&!cleanLabel(d.subtitle)&&(!tools.length||e.evidence.some(s=>s.source==="github"))){
          const confirmed=stack(approvedStack(e.evidence.flatMap(s=>s.source==="github"?s.confirmedExperience:[]),d.description));
          if(confirmed.length)add("Technical skills",confirmed.join(", ")+" · Project tools",ref);
          break;
        }
        const text=[join(cleanLabel(d.name),cleanLabel(d.subtitle),d.year,d.organization,d.status),tools.join(", "),...bullets.map(b=>"• "+b)].filter(Boolean).join("\n");
        add(e.kind,text,ref,relevance(stack(approvedStack(technologies,d.description)).join(", ")+"\n"+select(d.description).join("\n"))+(d.name&&target.projects?.includes(d.name)?1:0));
        break;
      }
      case "Skills":{
        const labels:Record<string,string>={programmingLanguages:"Languages",frameworks:"Frameworks",databases:"Databases",developerTools:"Developer tools",machineLearning:"Machine learning",coreCS:"Computer science",other:"Other"};
        for(const [category,items] of Object.entries(e.details)){
          const list=[...new Set((items??[]).filter(affirmed).sort((a,b)=>relevance(b)-relevance(a)))];
          if(list.length)add("Technical skills",list.join(", ")+" · "+labels[category],ref,relevance(list.join(", ")));
        }
        break;
      }
      case "Achievements":{const d=e.details;add(e.kind,[join(d.title,d.organization,d.year,d.result),...d.description??[]].join("\n"),ref);break;}
      case "Languages":add(e.kind,join(e.details.language,e.details.proficiency),ref);break;
    }
  }
  const base=compose(blocks);
  const ordered=sections.flatMap(section=>{
    const rows=blocks.filter(b=>b.section===section);
    return ["Projects","Technical skills"].includes(section)?rows.sort((a,b)=>b.priority-a.priority):rows;
  });
  const relevant=ordered.filter(b=>b.priority>0 && ["Experience","Projects","Technical skills"].includes(b.section));
  const project=relevant.find(b=>b.section==="Projects");
  const skillNames=[...new Set(relevant.filter(b=>b.section==="Technical skills"||b.section==="Experience"&&b.text.startsWith("• ")).flatMap(b=>skills(positive(b.text))).filter(t=>wanted.has(t)))].slice(0,4);
  const projectName=project?.text.split("\n")[0];
  const match=project?.text.split("\n").find(l=>l.startsWith("• ")&&(relevance(l)>0||target.projects?.some(name=>projectName?.includes(name))))?.slice(2);
  const bullet=match??(project?undefined:relevant.find(b=>b.section==="Experience"&&b.text.startsWith("• "))?.text.slice(2));
  const fit=projectName?"One project I’d like to share is "+projectName+".":"";
  const verbs:Record<string,string>={Built:"building",Developed:"developing",Tracked:"tracking",Implemented:"implementing",Designed:"designing",Created:"creating",Debugged:"debugging",Tested:"testing",Maintained:"maintaining",Reviewed:"reviewing",Added:"adding",Analyzed:"analyzing",Mapped:"mapping",Wrote:"writing"};
  const first=bullet?.split(" ")[0]??"";
  const detail=bullet&&Object.hasOwn(verbs,first)
    ?"The work involved "+verbs[first]+bullet.slice(first.length).replace(/ and added /," and adding ").replace(/ and reviewed /," and reviewing ").replace(/[.]$/,"")+".":"";
  const proof=skillNames.length&&!detail&&!project?"My background includes "+skillNames.join(", ")+".":"";
  const outreach=target.kind==="company";
  const intent=outreach?"I’m writing to ask about possible internship or junior engineering opportunities at "+target.company+".":"I’d like to apply for the "+target.role.replace(/^\[[^\]]+\]\s*/,"")+" position at "+target.company+".";
  const purpose=outreach?"Is there a public channel for sharing a project sample with your team?":"I’d welcome the chance to discuss "+(projectName?"this project":"the role")+" with your team.";
  const greeting="Hello "+target.company+" team,";
  const focusReason=target.focus&&!target.role.toLowerCase().includes(target.focus.toLowerCase())?(outreach?"What caught my attention was your work on ":"I’m particularly drawn to the role’s focus on ")+target.focus.replace(/^[A-Z](?=[a-z])/,c=>c.toLowerCase()).replace(/\.$/,"")+".":"";
  const linked=skills([bullet,...skillNames.filter(()=>!project&&!detail),project?.text.split("\n").find(l=>!l.startsWith("• ")&&l!==projectName&&!l.startsWith("http"))].join(" ")).filter(t=>wanted.has(t)&&target.requirements.some(r=>skills(r).includes(t)));
  const reason=linked.length&&target.kind==="job"?"Your posting mentions "+linked.map(expand).join(" and ")+".":focusReason;
  const references=[detail,proof,fit].filter(Boolean).map(sentence=>({sentence,
    refs:relevant.filter(b=>sentence===fit?b===project:sentence===detail?!!bullet&&b.text.includes(bullet):skills(b.text).some(t=>skillNames.includes(t))).map(b=>b.ref)}));
  if(linked.length&&target.kind==="job")references.push({sentence:reason,refs:target.requirements.filter(r=>skills(r).some(t=>linked.includes(t)))});
  const intro=[greeting,"",[intent,reason,fit,detail||proof,purpose].filter(Boolean).join(" "),"",name].join("\n").trim();
  const letter=[greeting,[intent,reason].filter(Boolean).join(" "),[fit,detail,proof].filter(Boolean).join(" "),purpose,"Thank you for your time."+(name?"\n"+name:"")].filter(Boolean).join("\n\n");
  const sectionText=(s:string)=>ordered.filter(b=>b.section===s).map(b=>b.text).join("\n");
  const fields:Record<string,string>={
    Education:sectionText("Education"),"Expected graduation":[...new Set(years)].join(", "),Experience:employment.filter(Boolean).join("\n"),
    Availability:values("Availability").join("\n"),"Notice period":"","Technical skills":sectionText("Technical skills").replaceAll("\n",", "),
    "Professional links":links.join("\n"),"Why this opportunity?":[reason,fit,detail,proof].filter(Boolean).join(" "),
    "Work authorization":"","Sponsorship required":"","Consent declarations":""
  };
  for(const code of target.countries){
    const p=profile?.preferences[code];
    fields[code+" relocation"]=p?.relocation===undefined?"":p.relocation?"Yes":"No";
    for(const [key,money] of [["monthly stipend",p?.monthlyStipend],["annual compensation",p?.annualSalary]] as const)
      fields[code+" "+key]=money?money.amount+" "+money.currency+(money.hardMinimum?" minimum":" target"):"";
  }
  const answers=Object.entries(fields).map(([question,answer])=>({question,answer:reusable.includes(question)?bank[question]??answer:answer}));
  const documents:Content={resume:compose(ordered),letter:target.kind==="base"?"":letter,intro:target.kind==="base"?"":intro,answers,checked:[]};
  return {references,base,ordered,relevant,documents,missing:[!name&&"Name",!values("Email").length&&"Email",!sectionText("Education")&&"Education",!relevant.length&&target.kind!=="base"&&"Relevant evidence"].filter(Boolean) as string[]};
}
export type Generated=ReturnType<typeof generate>;
