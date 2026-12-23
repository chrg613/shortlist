import { and, eq, sql } from "drizzle-orm";
import type { ShortlistDatabase } from "../../db/client.js";
import { canonicalJsonStringify } from "../../db/hash.js";
import {
  discoverySources,
  normalizedPostings,
  postingVersions,
  sourcePostings,
} from "../../db/schema.js";
import {
  normalizePostingVersion,
  toNormalizedSummaryExport,
} from "./normalize.js";
import {
  NORMALIZER_VERSION,
  type CareerStage,
  type EmploymentType,
  type LocationResolutionStatus,
  type NormalizedPostingInput,
  type NormalizedPostingResult,
  type NormalizedSummaryExport,
  type RoleFamily,
  type StructuredLocation,
  type WorkMode,
} from "./types.js";

function parseJsonStringArray(raw: string): string[] {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string")
    : [];
}

export interface NormalizeCorpusOptions {
  readonly sourceKey?: string;
  readonly dryRun?: boolean;
  readonly normalizerVersion?: string;
  readonly normalizedAt?: string;
}

export interface NormalizeCorpusResult {
  readonly dryRun: boolean;
  readonly normalizerVersion: string;
  readonly totalVersionsScanned: number;
  readonly newlyNormalized: number;
  readonly skippedAlreadyNormalized: number;
}

export function loadPostingInputs(
  db: ShortlistDatabase,
  sourceKey?: string,
): NormalizedPostingInput[] {
  const rows = db
    .select({
      postingVersionId: postingVersions.id,
      companyKey: discoverySources.companyKey,
      displayName: discoverySources.displayName,
      externalPostingId: sourcePostings.externalPostingId,
      postingUrl: postingVersions.postingUrl,
      title: postingVersions.title,
      locationText: postingVersions.locationText,
      officesJson: postingVersions.officesJson,
      departmentsJson: postingVersions.departmentsJson,
      provider: discoverySources.provider,
      metadataJson: postingVersions.metadataJson,
      descriptionHtml: postingVersions.descriptionHtml,
      publishedAt: sourcePostings.latestPublishedAt,
      updatedAt: sourcePostings.latestUpdatedAt,
    })
    .from(postingVersions)
    .innerJoin(
      sourcePostings,
      eq(postingVersions.sourcePostingId, sourcePostings.id),
    )
    .innerJoin(
      discoverySources,
      eq(sourcePostings.sourceId, discoverySources.id),
    )
    .where(
      sourceKey !== undefined
        ? eq(discoverySources.companyKey, sourceKey)
        : undefined,
    )
    .all();

  return rows.map((row) => ({
    postingVersionId: row.postingVersionId,
    companyKey: row.companyKey,
    displayName: row.displayName,
    externalPostingId: row.externalPostingId,
    postingUrl: row.postingUrl,
    title: row.title,
    locationText: row.locationText,
    offices: parseJsonStringArray(row.officesJson),
    departments: parseJsonStringArray(row.departmentsJson),
    ...(row.provider === "ashby" ? { ashby: JSON.parse(row.metadataJson) as Record<string, unknown> } : {}),
    descriptionHtml: row.descriptionHtml,
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
  }));
}

export function normalizeStoredPostingVersions(
  db: ShortlistDatabase,
  options: NormalizeCorpusOptions = {},
): NormalizeCorpusResult {
  const dryRun = options.dryRun ?? false;
  const normalizerVersion = options.normalizerVersion ?? NORMALIZER_VERSION;
  const normalizedAt = options.normalizedAt ?? new Date().toISOString();

  const inputs = loadPostingInputs(db, options.sourceKey);
  let alreadyNormalized = new Set<number>();
  try {
    const existingRows = db
      .select({ postingVersionId: normalizedPostings.postingVersionId })
      .from(normalizedPostings)
      .where(eq(normalizedPostings.normalizerVersion, normalizerVersion))
      .all();
    alreadyNormalized = new Set(existingRows.map((r) => r.postingVersionId));
  } catch (err) {
    if (!dryRun) throw err;
  }

  let newlyNormalized = 0;
  let skippedAlreadyNormalized = 0;

  const toInsert: Array<{
    input: NormalizedPostingInput;
    result: NormalizedPostingResult;
  }> = [];

  for (const input of inputs) {
    if (alreadyNormalized.has(input.postingVersionId)) {
      skippedAlreadyNormalized += 1;
      continue;
    }
    const result = normalizePostingVersion(input);
    toInsert.push({ input, result });
    newlyNormalized += 1;
  }

  if (!dryRun && toInsert.length > 0) {
    db.transaction((tx) => {
      for (const { result } of toInsert) {
        tx.insert(normalizedPostings)
          .values({
            postingVersionId: result.postingVersionId,
            normalizerVersion,
            cleanTitle: result.title.cleanTitle,
            matchingTitle: result.title.matchingTitle,
            cleanDescription: result.description.cleanDescription,
            detectedSectionsJson: canonicalJsonStringify(
              result.description.detectedSections,
            ),
            descriptionLength: result.description.length,
            locationJson: canonicalJsonStringify(result.location),
            countriesJson: canonicalJsonStringify(result.location.countries),
            citiesJson: canonicalJsonStringify(result.location.cities),
            workMode: result.location.workMode,
            locationResolutionStatus: result.location.resolutionStatus,
            employmentType: result.employment.employmentType,
            careerStage: result.employment.careerStage,
            seniority: result.employment.seniority,
            roleFamiliesJson: canonicalJsonStringify(
              result.roleFamilies.families,
            ),
            evidenceJson: canonicalJsonStringify({
              location: result.location.evidence,
              employment: result.employment.evidence,
              employmentReasons: result.employment.reasons,
              roleFamilies: result.roleFamilies.evidence,
              titleFamilies: result.roleFamilies.titleFamilies,
              departmentFamilies: result.roleFamilies.departmentFamilies,
              descriptionFamilies: result.roleFamilies.descriptionFamilies,
            }),
            warningsJson: canonicalJsonStringify(result.warnings),
            normalizedAt,
          })
          .run();
      }
    });
  }

  return {
    dryRun,
    normalizerVersion,
    totalVersionsScanned: inputs.length,
    newlyNormalized,
    skippedAlreadyNormalized,
  };
}

export interface NormalizedStatsSummary {
  readonly normalizerVersion: string;
  readonly totalNormalized: number;
  readonly byCountry: Readonly<Record<string, number>>;
  readonly byEmploymentType: Readonly<Record<string, number>>;
  readonly byCareerStage: Readonly<Record<string, number>>;
  readonly byWorkMode: Readonly<Record<string, number>>;
  readonly byRoleFamily: Readonly<Record<string, number>>;
  readonly byLocationStatus: Readonly<Record<string, number>>;
  readonly byWarning: Readonly<Record<string, number>>;
}

function incrementCount(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

// Default reads include prior versions only until v4 exists.
function selectedRows(version: string) {
  if (version !== NORMALIZER_VERSION) return eq(normalizedPostings.normalizerVersion, version);
  return sql`${normalizedPostings.normalizerVersion} = coalesce(
    (select newer.normalizer_version from normalized_postings newer
      where newer.posting_version_id = ${normalizedPostings.postingVersionId}
      and newer.normalizer_version in (${version}, 'normalizer-v4', 'normalizer-v3') order by newer.normalizer_version desc limit 1), 'normalizer-v2')`;
}

function readType(row: { normalizerVersion: string; cleanTitle: string; employmentType: string }, version: string) {
  return version === NORMALIZER_VERSION && row.normalizerVersion === "normalizer-v2" &&
    (/\bintern(?:ship)?s?\b/i.test(row.cleanTitle) || row.cleanTitle.includes("インターン"))
    ? "internship" : row.employmentType;
}

export function getNormalizedStats(
  db: ShortlistDatabase,
  normalizerVersion: string = NORMALIZER_VERSION,
): NormalizedStatsSummary {
  const rows = db
    .select()
    .from(normalizedPostings)
    .where(selectedRows(normalizerVersion))
    .all();

  const byCountry: Record<string, number> = {};
  const byEmploymentType: Record<string, number> = {};
  const byCareerStage: Record<string, number> = {};
  const byWorkMode: Record<string, number> = {};
  const byRoleFamily: Record<string, number> = {};
  const byLocationStatus: Record<string, number> = {};
  const byWarning: Record<string, number> = {};

  for (const row of rows) {
    const countries = parseJsonStringArray(row.countriesJson);
    if (countries.length === 0) {
      incrementCount(byCountry, "UNKNOWN");
    } else {
      for (const c of countries) incrementCount(byCountry, c);
    }

    incrementCount(byEmploymentType, readType(row, normalizerVersion));
    incrementCount(byCareerStage, row.careerStage);
    incrementCount(byWorkMode, row.workMode);
    incrementCount(byLocationStatus, row.locationResolutionStatus);

    for (const family of parseJsonStringArray(row.roleFamiliesJson)) {
      incrementCount(byRoleFamily, family);
    }
    for (const warning of parseJsonStringArray(row.warningsJson)) {
      incrementCount(byWarning, warning);
    }
  }

  return {
    normalizerVersion,
    totalNormalized: rows.length,
    byCountry,
    byEmploymentType,
    byCareerStage,
    byWorkMode,
    byRoleFamily,
    byLocationStatus,
    byWarning,
  };
}

export interface ListNormalizedFilter {
  readonly normalizerVersion?: string;
  readonly market?: string;
  readonly employmentType?: EmploymentType;
  readonly careerStage?: CareerStage;
  readonly sourceKey?: string;
}

export function listNormalizedSummaries(
  db: ShortlistDatabase,
  filter: ListNormalizedFilter = {},
): NormalizedSummaryExport[] {
  const normalizerVersion = filter.normalizerVersion ?? NORMALIZER_VERSION;

  const rows = db
    .select({
      companyKey: discoverySources.companyKey,
      externalPostingId: sourcePostings.externalPostingId,
      originalTitle: postingVersions.title,
      normalizerVersion: normalizedPostings.normalizerVersion,
      cleanTitle: normalizedPostings.cleanTitle,
      locationJson: normalizedPostings.locationJson,
      countriesJson: normalizedPostings.countriesJson,
      citiesJson: normalizedPostings.citiesJson,
      workMode: normalizedPostings.workMode,
      employmentType: normalizedPostings.employmentType,
      careerStage: normalizedPostings.careerStage,
      seniority: normalizedPostings.seniority,
      roleFamiliesJson: normalizedPostings.roleFamiliesJson,
      publishedAt: sourcePostings.latestPublishedAt,
      updatedAt: sourcePostings.latestUpdatedAt,
      postingUrl: postingVersions.postingUrl,
      warningsJson: normalizedPostings.warningsJson,
    })
    .from(normalizedPostings)
    .innerJoin(
      postingVersions,
      eq(normalizedPostings.postingVersionId, postingVersions.id),
    )
    .innerJoin(
      sourcePostings,
      eq(postingVersions.sourcePostingId, sourcePostings.id),
    )
    .innerJoin(
      discoverySources,
      eq(sourcePostings.sourceId, discoverySources.id),
    )
    .where(
      and(
        selectedRows(normalizerVersion),
        filter.sourceKey !== undefined
          ? eq(discoverySources.companyKey, filter.sourceKey)
          : undefined,
        filter.careerStage !== undefined
          ? eq(normalizedPostings.careerStage, filter.careerStage)
          : undefined,
      ),
    )
    .all();

  const summaries: NormalizedSummaryExport[] = [];
  const targetMarket = filter.market?.trim().toUpperCase();

  for (const row of rows) {
    const countries = parseJsonStringArray(row.countriesJson);
    if (targetMarket && !countries.includes(targetMarket)) {
      continue;
    }
    const type = readType(row, normalizerVersion);
    if (filter.employmentType && filter.employmentType !== type) continue;
    const location = JSON.parse(row.locationJson) as StructuredLocation;
    summaries.push({
      sourceCompany: row.companyKey,
      externalPostingId: row.externalPostingId,
      originalTitle: row.originalTitle,
      normalizedTitle: row.cleanTitle,
      originalLocation: location.originalLocationText,
      countries,
      cities: parseJsonStringArray(row.citiesJson),
      workMode: row.workMode as WorkMode,
      employmentType: type as EmploymentType,
      careerStage: row.careerStage as CareerStage,
      seniority: row.seniority,
      roleFamilySignals: parseJsonStringArray(
        row.roleFamiliesJson,
      ) as RoleFamily[],
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
      postingUrl: row.postingUrl,
      warnings: parseJsonStringArray(row.warningsJson),
    });
  }

  return summaries.sort((a, b) => {
    if (a.sourceCompany !== b.sourceCompany) {
      return a.sourceCompany < b.sourceCompany ? -1 : 1;
    }
    return a.externalPostingId < b.externalPostingId
      ? -1
      : a.externalPostingId > b.externalPostingId
        ? 1
        : 0;
  });
}

export function buildAllSummaryExportsFromInputs(
  inputs: readonly NormalizedPostingInput[],
): NormalizedSummaryExport[] {
  return inputs.map((input) =>
    toNormalizedSummaryExport(input, normalizePostingVersion(input)),
  );
}

export type { LocationResolutionStatus };
