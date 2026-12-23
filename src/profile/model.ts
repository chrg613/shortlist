import { countryCodes } from "./countries.js";
import { githubEvidence } from "./signals.js";
import { z } from "zod";

export const fields = ["Name", "Email", "Phone", "Location", "Professional link",
  "Education", "Expected graduation", "Employment", "Internships", "Projects",
  "Contributions", "Technical skills", "Achievements", "Languages", "Availability"] as const;
export type Field = typeof fields[number];

export interface Evidence {
  source: "resume" | "manual" | "github" | "portfolio";
  reference: string;
  supportingText?: string;
  method: "manual" | "pattern" | "section" | "inferred" | "corrected" | "external";
  basis: "self-reported" | "independent";
  review: "unreviewed" | "approved" | "rejected";
  sharing: "private" | "permitted";
}
export interface Claim extends Evidence { field: Field; value: string }

const text = z.string().trim().min(1).max(2000);
const approved = z.strictObject({
  field: z.enum(fields), value: text,
  source: z.enum(["resume", "manual"]), reference: text,
  supportingText: z.string().max(2000).optional(),
  method: z.enum(["manual", "pattern", "section", "inferred", "corrected"]),
  review: z.literal("approved"), sharing: z.literal("private"), basis: z.literal("self-reported"),
});
const money = z.strictObject({
  amount: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
  hardMinimum: z.boolean().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const preference = z.strictObject({
  priority: z.number().int().min(1).max(249).optional(),
  cities: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  sponsorship: z.boolean().optional(),
  interested: z.boolean().optional(),
  relocation: z.boolean().optional(),
  authorization: z.enum(["authorized", "sponsorship", "unauthorized"]).optional(),
  monthlyStipend: money.optional(),
  annualSalary: money.optional(),
});
export const careerSchema = z.strictObject({
  interests:z.string().trim().max(200), goal:z.enum(["Explore","Internship","Graduate","Full-time"]),
  level:z.enum(["Unsure","No experience","Beginner","Experienced"]),
  schedule:z.enum(["Unknown","Full-time","Part-time only","Weekends only"]),
  start:z.string().regex(/^$|^20\d{2}-(0[1-9]|1[0-2])$/),
  minutes:z.number().int().min(5).max(480), immediate:z.boolean(), unsure:z.boolean(),
  progress:z.record(z.string().regex(/^[a-z0-9-]{1,80}$/),z.enum(["Done","Unsuitable","Irrelevant"])).refine(v=>Object.keys(v).length<=300)
});
const legacy = z.strictObject({
  claims: z.array(approved).max(300),
  preferences: z.record(z.string().refine(code => countryCodes.has(code)), preference),
  career:careerSchema.optional(),
  worldwideRemote: z.boolean().optional(),
});
export type Preferences = z.infer<typeof profileSchema>["preferences"];

const scalar = z.string().trim().min(1).max(10000).optional();
const items = z.array(text).max(300).optional();
export const shapes = {
  Education: { institution: scalar, degree: scalar, specialization: scalar, startYear: scalar,
    expectedGraduation: scalar, cgpa: scalar, location: scalar, coursework: items },
  Experience: { company: scalar, role: scalar, employmentType: scalar, workMode: scalar,
    startDate: scalar, endDate: scalar, responsibilities: items, technologies: items },
  Projects: { name: scalar, subtitle: scalar, year: scalar, status: scalar, technologies: items,
    description: items, organization: scalar, repositoryUrl: scalar },
  Achievements: { title: scalar, organization: scalar, year: scalar, result: scalar, description: items },
  Skills: { programmingLanguages: items, frameworks: items, databases: items, developerTools: items,
    machineLearning: items, coreCS: items, other: items },
  Languages: { language: scalar, proficiency: scalar },
};
export type Kind = keyof typeof shapes;
export const layouts = Object.fromEntries(Object.entries(shapes).map(([kind, shape]) =>
  [kind, Object.entries(shape).map(([key, type]) => ({ key, list: type === items }))]));

const evidence = z.strictObject({
  source: z.enum(["manual", "resume"]), reference: text,
  supportingText: z.string().max(100000).optional(),
});
function recordOf<K extends Kind>(kind: K) {
  return z.strictObject({
    kind: z.literal(kind), details: z.strictObject(shapes[kind]).refine(obj =>
      Object.values(obj).some(value => Array.isArray(value) ? value.length : !!value)),
    evidence: z.array(z.union([evidence, githubEvidence])).min(1).max(300),
    method: z.enum(["section", "inferred", "corrected", "manual"]),
    basis: z.literal("self-reported"), sharing: z.literal("private"),
    review: z.enum(["approved", "unreviewed", "rejected"]),
  });
}
export const entitySchema = z.discriminatedUnion("kind", [
  recordOf("Education"), recordOf("Experience"), recordOf("Projects"),
  recordOf("Achievements"), recordOf("Skills"), recordOf("Languages"),
]);
export type Entity = z.infer<typeof entitySchema>;
export const profileSchema = z.union([legacy, legacy.extend({
  version: z.literal(2), entities: z.array(entitySchema.refine(e => e.review === "approved")).max(300),
})]);
