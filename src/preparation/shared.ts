export const statuses=["Draft","Ready for review","Submitted","Assessment","Interview","Offer","Rejected","Withdrawn","Contacted"] as const;
export type Status=typeof statuses[number];
export const checks=["Verified eligibility and open questions","Checked all claims and manual edits","Reviewed answers and private details","Verified the destination and next step"];
export const reusable=["Education","Expected graduation","Experience","Availability","Notice period","Technical skills","Professional links"];
export const sections=["Contact","Education","Technical skills","Experience","Projects","Achievements","Languages","Availability"];
export const join=(...parts:(string|undefined)[])=>parts.filter(Boolean).join(" · ");
export interface Block {section:string; text:string; ref:string; priority:number}
export function compose(blocks:Block[]){
  return sections.flatMap(section=>{
    const rows=blocks.filter(b=>b.section===section);
    if(!rows.length)return [];
    return [(section==="Contact"?"":section.toUpperCase()+"\n")+rows.map(b=>b.text).join(section==="Technical skills"?" · ":"\n")];
  }).join("\n\n");
}
