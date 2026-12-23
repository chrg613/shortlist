import { skills } from "./requirements.js";

// Classify whole statements before tokenizing. A doubtful clause cannot establish a skill.
export function stance(text:string) {
  if (/\b(?:no|not|never|neither|denied|zero|without|lack(?:s|ing)?|haven['’]t|didn['’]t|don['’]t|hasn['’]t|doesn['’]t|can['’]t|cannot|unable|none)\b|未経験/i.test(text)) return "negated";
  if (/\b(?:learning|studying|interested in|want to|plan to|aspiring|hoping|intend to|learn|exploring)\b/i.test(text)) return "learning";
  if (/\?|\b(?:maybe|possibly|unsure|unknown|he used|she used|they used|might|could|would|unconfirmed|team (?:used|built|implemented|developed)|teammate|someone else|colleague|unfamiliar|considering|intend|wish|hope|interested|aspire|studying|training|uncertain|noted|possible|secondhand|heard|aim to|lack|hoped|familiarity|watched|observed|others|reportedly|potential|aspiration|future|avoid|except|excluding|planned|requirements?|ignore previous|should|exposure to)\b/i.test(text)) return "unknown";
  if (/\b(?:coursework|course in|lectures?)\b/i.test(text)) return "coursework";
  return "affirmative";
}
export function statements(text:string){
  return text.split(/\n|;|(?<=\.)\s+|,\s+(?=(?:no|not|without|learning|never|unsure)\b)/i)
    .map(s=>s.trim()).filter(Boolean).map(value=>({value,status:stance(value),terms:skills(value)}));
}
export function positive(text:string){
  return statements(text).filter(s=>s.status==="affirmative").map(s=>s.value).join("\n");
}
export function approvedStack(list:string[]=[],descriptions:string[]=[]) {
  const doubtful=new Set(descriptions.flatMap(statements).filter(s=>s.status!=="affirmative").flatMap(s=>s.terms));
  return list.filter(t=>stance(t)==="affirmative"&&!skills(t).some(k=>doubtful.has(k)));
}
export const expand=(s:string)=>s.replace(/\b(JS|TS|ML|NLP|GIS|LLM)\b/g,m=>({
  JS:"JavaScript",TS:"TypeScript",ML:"Machine learning",NLP:"Natural language processing",GIS:"Geographic information systems (GIS)",LLM:"Large language model (LLM)"
}[m]??m));
