import type {candidate} from "./rank.js";
import type {Career} from "./plan.js";

// Evidence describes context, not proficiency or years of experience.
export function progression(person:ReturnType<typeof candidate>,goal:Career,counts:Map<string,string[]>){
  const strengths=Array.from(person.evidence,([skill,proofs])=>{
    const weight=(p:typeof proofs[number])=>p.inference?0:p.kind==="Employment"?p.internship?5:6:
      p.kind==="Project"?4:p.kind==="Confirmed GitHub"?3:p.kind==="Declared"?2:1;
    const proof=[...proofs].sort((a,b)=>weight(b)-weight(a))[0]!;
    const depth=weight(proof);
    const context=["Inferred","Coursework","Listed","User-confirmed","Project","Internship","Employment"][depth]!;
    return {skill,depth,context,record:proof.record,source:context+" · "+proof.record,inference:proof.inference};
  });
  const tracks=[
    ["Backend engineering","Backend|API|Django|PostgreSQL|FastAPI|Spring Boot|Node.js","build a small API with one validation test","compare two query plans on synthetic data and record latency for 20 requests","test concurrent writes and document one rollback strategy"],
    ["Graphics and reconstruction","C++|3D reconstruction|3D Gaussian Splatting|Computer graphics|3D graphics|OpenCV","render one synthetic triangle and check its coordinates","compare two camera poses and record reprojection error","profile peak memory at three scene sizes and propose a budget"],
    ["Geospatial engineering","GIS|Mapping|LiDAR|SLAM","check three coordinates against a known boundary","benchmark a spatial index against a scan on 100 points","measure spatial join accuracy and latency at two scales"],
    ["Machine learning","Machine learning|Deep learning|PyTorch|TensorFlow|Computer vision","compare a majority baseline with one classifier on a held-out toy set","measure two error categories on a held-out set","test model drift across two time windows and document a rollback threshold"],
    ["Python automation","Python|pandas","write a Python parser and test two malformed rows","add a Python regression suite for three edge cases","measure Python batch throughput and recovery after interruption"],
    ["Frontend engineering","JavaScript|TypeScript|React|Vue|Frontend","build one keyboard-accessible form","test three keyboard flows and fix one focus failure","compare two bundle sizes and document the performance tradeoff"],
    ["Operations reporting","Excel|SQL","reconcile five fictional transactions in a spreadsheet","audit two summaries and document discrepancies","design a reconciliation check and measure false alarms"]
  ] as const;
  const directions=tracks.flatMap(([title,terms,start,extend,advanced])=>{
    const keys=terms.split("|");
    const proof=strengths.filter(s=>keys.includes(s.skill)).sort((a,b)=>b.depth-a.depth)[0];
    const wanted=goal.interests.toLowerCase().split(/[,; ]+/).some(w=>w.length>1&&
      !["and","development","engineering"].includes(w)&&(title+"|"+terms).toLowerCase().split(/[| ]/).includes(w));
    const required=keys.find(k=>counts.has(k));
    if(!proof&&!wanted&&!required)return [];
    const depth=proof?.depth??0;
    const prior=depth>=4?proof?.record:undefined;
    const hasBenchmarks=person.measurements.has(proof?.record??"");
    const item=depth>=6||hasBenchmarks?advanced:depth>=4?extend:start;
    const project=strengths.find(s=>s.depth===4&&keys.includes(s.skill));
    const spatial=title==="Backend engineering"&&strengths.find(s=>s.depth===4&&["GIS","Mapping"].includes(s.skill));
    const database=strengths.find(s=>s.skill==="PostgreSQL"&&s.depth>=4);
    const anchor=spatial||project;
    const work=depth>=5&&spatial&&database&&!person.measurements.has(spatial.record)?
      "Add a bounding-box query to "+spatial.record+" on synthetic points. Compare indexed and unindexed "+database.skill+" latency":undefined;
    const applied=work??(depth>=5&&project?"Prototype a "+title+" extension for "+project.record+" using synthetic inputs — "+item:
      depth>=5?"Use a public sandbox to "+item:
      depth===4?"Extend "+proof!.record+" — "+item:
      depth===3?"Document one personal change in "+proof!.record+" and add a reproducible check for "+proof!.skill:
      "Try to "+item);
    const opening=work&&spatial?"Sketch one spatial API endpoint for "+spatial.record+". Specify the request bounds, one expected result and one invalid case.":
      depth>=6||hasBenchmarks?"Write a failure scenario for "+proof!.skill+" based on "+prior+". Specify the recovery condition without sharing employer data.":
      depth===5?"Choose one "+proof!.skill+" operation from "+prior+". Recreate its inputs with synthetic data and record a baseline response time.":
      depth===4?"Save one reproducible input and its expected output from "+prior+". Choose a second input that stresses "+proof!.skill+"." :
      depth===3?"Identify one change you personally made in "+proof!.record+". Link the diff and note where you used "+proof!.skill+".":
      title==="Machine learning"?"Split a small labeled sample into training and test sets. Record the majority class using training rows only.":
      title==="Operations reporting"?"Create a spreadsheet with five transactions and a separate expected total for reconciliation.":
      "Define a first "+title+" example — "+start+". Write one expected result.";
    const why=work&&spatial?"Your backend experience and PostgreSQL work can extend the GIS project "+spatial.record:proof?proof.context+" · "+proof.skill+" ("+proof.record+")":wanted?"Your stated interest":"Sampled requirement";
    const employer=required?" · "+required+" required by "+counts.get(required)![0]:"";
    return [{score:depth*3+(wanted?25:0)+(required?2:0),title,reason:why+employer,
      opening,task:applied,identity:[title,depth,proof?.record,anchor?.record,hasBenchmarks,!!work].join("|")}];
  }).sort((a,b)=>b.score-a.score);
  const lead=directions[0];
  const paths=directions.slice(0,3).map(d=>d.title+" — "+d.reason+". "+d.task);
  if(!lead)paths.push("Operations support — test fit by reconciling five sample orders. No prior technical work assumed.");
  if(paths.length<2)paths.push(lead?"Quality assurance — use the same "+lead.title+" example to document two reproducible failures.":"Customer support — compare two fictional requests and draft a clear response for each.");
  const opening=lead?.opening??"Choose a task you have done in class or at home. Write its input, one decision and the result.";
  const task=lead?.task??"Check five fictional orders and record one missing field and one duplicate";
  return {strengths,paths,opening,identity:lead?.identity??"exploration",task:goal.minutes<10?"Define one acceptance check for this goal — "+task:task,
    reason:lead?.reason??"Test whether record checking suits you",title:lead?.title??"Operations support"};
}
