import { extractCleanDescription } from "./description.js";
import { classifyEmployment, normalizeTitle } from "./employment.js";
import { normalizeLocation } from "./location.js";
import { classifyRoleFamilies } from "./role-family.js";
import {
  NORMALIZER_VERSION,
  type NormalizedPostingInput,
  type NormalizedPostingResult,
  type NormalizedSummaryExport,
} from "./types.js";

export function normalizePostingVersion(
  input: NormalizedPostingInput,
): NormalizedPostingResult {
  const title = normalizeTitle(input.title);
  const plain = input.ashby?.descriptionPlain;
  const fallback = typeof plain === "string"
    ? plain.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    : null;
  const description = extractCleanDescription(input.descriptionHtml || fallback);
  const location = normalizeLocation(input.locationText, input.offices);
  const employment = classifyEmployment(title.cleanTitle, input.departments);
  const roleFamilies = classifyRoleFamilies(
    title.cleanTitle,
    input.departments,
    description.cleanDescription,
  );

  const ashby = input.ashby;
  const employmentTypes = new Map<string, typeof employment.employmentType>([
    ["Intern", "internship"], ["FullTime", "full_time"], ["PartTime", "part_time"],
    ["Contract", "contract"], ["Temporary", "temporary"],
  ]);
  const type = typeof ashby?.employmentType === "string" && employmentTypes.get(ashby.employmentType);
  const mode = ashby?.workplaceType === "Hybrid" ? "hybrid"
    : ashby?.workplaceType === "OnSite" ? "onsite"
    : ashby?.workplaceType === "Remote" || ashby?.isRemote === true ? "remote" : null;
  const warnings = [...description.warnings, ...location.warnings];

  const titleIntern = employment.employmentType === "internship";
  if (titleIntern && type && type !== "internship") {
    warnings.push("internship_title_with_provider_" + type);
  }
  if (mode === "remote" && !warnings.includes("remote_requires_country_eligibility_verification")) {
    warnings.push("remote_requires_country_eligibility_verification");
  }
  return {
    postingVersionId: input.postingVersionId,
    normalizerVersion: NORMALIZER_VERSION,
    title,
    description,
    location: mode ? { ...location, workMode: mode } : location,
    employment: type ? { ...employment, employmentType: titleIntern ? "internship" : type,
      careerStage: type === "internship" ? "student" : employment.careerStage,
      evidence: [...employment.evidence, "Ashby employmentType=" + String(ashby?.employmentType)],
    } : employment,
    roleFamilies,
    warnings,
  };
}

export function toNormalizedSummaryExport(
  input: NormalizedPostingInput,
  normalized: NormalizedPostingResult,
): NormalizedSummaryExport {
  return {
    sourceCompany: input.companyKey,
    externalPostingId: input.externalPostingId,
    originalTitle: normalized.title.originalTitle,
    normalizedTitle: normalized.title.cleanTitle,
    originalLocation: normalized.location.originalLocationText,
    countries: normalized.location.countries,
    cities: normalized.location.cities,
    workMode: normalized.location.workMode,
    employmentType: normalized.employment.employmentType,
    careerStage: normalized.employment.careerStage,
    seniority: normalized.employment.seniority,
    roleFamilySignals: normalized.roleFamilies.families,
    publishedAt: input.publishedAt,
    updatedAt: input.updatedAt,
    postingUrl: input.postingUrl,
    warnings: normalized.warnings,
  };
}
