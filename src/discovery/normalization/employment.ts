import type {
  CareerStage,
  EmploymentClassification,
  EmploymentType,
  NormalizedTitle,
  Seniority,
} from "./types.js";

export function normalizeTitle(rawTitle: string): NormalizedTitle {
  const cleanTitle = rawTitle.normalize("NFKC").replace(/\s+/g, " ").trim();
  return {
    originalTitle: rawTitle,
    cleanTitle,
    matchingTitle: cleanTitle.toLowerCase(),
  };
}

const INTERN_EN = /\bintern(?:ship)?s?\b/i;
const INTERN_JP = /インターンシップ|インターン/;
const PART_TIME_EN = /\bpart[- ]?time\b/i;
const PART_TIME_JP = /アルバイト|パート/;
const CONTRACT_EN = /\bcontract(?:or)?\b/i;
const TEMP_EN = /\btemp(?:orary)?\b/i;
const FULL_TIME_EN = /\bfull[- ]?time\b/i;
const FULL_TIME_JP = /正社員/;

const GRADUATE_EN =
  /\b(?:new\s+grad(?:uate)?s?|graduate\s+(?:engineer|developer|program))\b/i;
const GRADUATE_JP = /新卒/;
const STUDENT_JP = /学生/;

const LEAD_EN = /\b(?:lead|head\s+of|director|vp|chief)\b/i;
const PRINCIPAL_EN = /\bprincipal\b/i;
const STAFF_EN = /\bstaff\b/i;
const SENIOR_EN = /\b(?:senior|sr\.?)\b/i;
const MID_EN = /\bmid[- ]?level\b/i;
const ENTRY_EN = /\b(?:entry[- ]?level|junior|jr\.?)\b/i;

export function classifyEmployment(
  title: string,
  departments: readonly string[] = [],
): EmploymentClassification {
  const evidence: string[] = [];
  const reasons: string[] = [];

  let employmentType: EmploymentType = "unknown";
  if (INTERN_EN.test(title) || INTERN_JP.test(title)) {
    employmentType = "internship";
    evidence.push("title:internship_indicator");
    reasons.push("Title contains explicit internship indicator");
  } else if (PART_TIME_EN.test(title) || PART_TIME_JP.test(title)) {
    employmentType = "part_time";
    evidence.push("title:part_time_indicator");
    reasons.push("Title contains explicit part-time indicator");
  } else if (CONTRACT_EN.test(title)) {
    employmentType = "contract";
    evidence.push("title:contract_indicator");
    reasons.push("Title contains explicit contract indicator");
  } else if (TEMP_EN.test(title)) {
    employmentType = "temporary";
    evidence.push("title:temporary_indicator");
    reasons.push("Title contains explicit temporary indicator");
  } else if (FULL_TIME_EN.test(title) || FULL_TIME_JP.test(title)) {
    employmentType = "full_time";
    evidence.push("title:full_time_indicator");
    reasons.push("Title contains explicit full-time indicator");
  } else if (departments.some((d) => INTERN_EN.test(d))) {
    // Department alone is weaker than title; record as evidence without overclaiming.
    evidence.push("department:internship_and_part_time");
    reasons.push("Department mentions internship/part-time; title unspecified");
  }

  let seniority: Seniority = "unknown";
  if (LEAD_EN.test(title)) {
    seniority = "lead";
    evidence.push("title:seniority_lead");
  } else if (PRINCIPAL_EN.test(title)) {
    seniority = "principal";
    evidence.push("title:seniority_principal");
  } else if (STAFF_EN.test(title)) {
    seniority = "staff";
    evidence.push("title:seniority_staff");
  } else if (SENIOR_EN.test(title)) {
    seniority = "senior";
    evidence.push("title:seniority_senior");
  } else if (MID_EN.test(title)) {
    seniority = "mid";
    evidence.push("title:seniority_mid");
  } else if (
    ENTRY_EN.test(title) ||
    employmentType === "internship" ||
    GRADUATE_EN.test(title) ||
    GRADUATE_JP.test(title)
  ) {
    seniority = "entry";
    evidence.push("title:seniority_entry");
  }

  let careerStage: CareerStage = "unknown";
  if (employmentType === "internship" || STUDENT_JP.test(title)) {
    careerStage = "student";
    evidence.push("title:career_stage_student");
    reasons.push("Internship/student indicator maps to student career stage");
  } else if (GRADUATE_EN.test(title) || GRADUATE_JP.test(title)) {
    careerStage = "graduate";
    evidence.push("title:career_stage_graduate");
    reasons.push("Explicit graduate/new-grad indicator in title");
  } else if (
    seniority === "mid" ||
    seniority === "senior" ||
    seniority === "staff" ||
    seniority === "principal" ||
    seniority === "lead"
  ) {
    careerStage = "experienced";
    evidence.push("title:career_stage_experienced");
    reasons.push("Seniority wording indicates experienced career stage");
  }

  return {
    employmentType,
    careerStage,
    seniority,
    evidence,
    reasons,
  };
}
