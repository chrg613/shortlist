import {profileSchema} from "../src/profile/model.js";
import {defaults} from "../src/matching/plan.js";

const record=(kind:string,details:object)=>({kind,details,method:"manual",review:"approved",basis:"self-reported",sharing:"private",evidence:[{source:"manual",reference:"Synthetic example"}]});
const project=(name:string,...technologies:string[])=>record("Projects",{name,technologies,description:["Implemented and tested "+technologies.join(", ")]});
const backend=record("Experience",{role:"Backend intern",employmentType:"Internship",technologies:["Django","PostgreSQL","Python"],responsibilities:["Built an API with Django and PostgreSQL"]});
const graphics=project("Scene lab","C++","3D reconstruction");
const spatial=project("Transit atlas","GIS","Mapping","Python");
const fixture=(entities:object[],interests="",immediate=false)=>profileSchema.parse({
  version:2,claims:[],preferences:{IN:{interested:true}},entities,career:{...defaults,interests,immediate}
});
export const profiles={
  Beginner:fixture([]),
  Projects:fixture([spatial,project("Sensor explorer","Python","SQL")]),
  Internship:fixture([backend]),
  Graphics:fixture([graphics]),
  ML:fixture([record("Skills",{machineLearning:["Machine learning"]})],"Machine learning"),
  Nontechnical:fixture([record("Skills",{developerTools:["Excel"]})],"Operations"),
  Immediate:fixture([],"",true),
  Engineering:fixture([backend,graphics,spatial,project("Open source contribution","Git","C++")])
};
