import {student} from "./pack-samples.js";
import {profileSchema} from "../src/profile/model.js";
import {defaults} from "../src/matching/plan.js";
if(!("entities" in student))throw Error();
const education=student.entities.filter(e=>e.kind==="Education");
const skill=student.entities.find(e=>e.kind==="Skills")!;
const project=student.entities.find(e=>e.kind==="Projects")!;
const beginner=profileSchema.parse({...student,entities:[...education,{...skill,details:{programmingLanguages:["Python"]}}]});
export const cases={
  Engineering:student,
  Beginner:beginner,
  Geography:profileSchema.parse({...student,entities:[{...education[0],details:{degree:"BA",specialization:"Geography",expectedGraduation:"2027"}},
    {...project,details:{name:"Transit survey",technologies:["GIS","Mapping","Excel"],description:["Interviewed riders and mapped routes."]}}]}),
  Chennai:profileSchema.parse({...student,preferences:{IN:{interested:true,cities:["Chennai"],relocation:false,authorization:"authorized"}},
    claims:student.claims.map(c=>c.field==="Availability"?{...c,value:"January 2028 weekends only"}:c.field==="Location"?{...c,value:"Chennai"}:c)}),
  NoExperience:profileSchema.parse({claims:[],preferences:{IN:{interested:true}},career:{...defaults,level:"No experience",minutes:15}}),
  Immediate:profileSchema.parse({...beginner,claims:beginner.claims.map(c=>c.field==="Availability"?{...c,value:"Available immediately"}:c),preferences:{IN:{interested:true}},career:{...defaults,goal:"Full-time",immediate:true,minutes:20,level:"Beginner",unsure:false}})
};
