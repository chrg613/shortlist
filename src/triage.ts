import type { Evidence, HistoryEntry, Job, Profile } from "./schemas.js";

export type Decision =
  | "SHORTLIST"
  | "REVIEW"
  | "BLOCK"
  | "DUPLICATE"
  | "SKIP"
  | "ALREADY_APPLIED";

export interface DecisionRow {
  readonly id: string;
  readonly decision: Decision;
  readonly reasons: readonly string[];
  readonly questions: readonly string[];
  readonly matches: Readonly<Record<string, readonly string[]>>;
  readonly gaps: readonly string[];
  readonly duplicate_of: string | null;
}

interface RankedRow {
  readonly row: DecisionRow;
  readonly index: number;
  readonly ppoExplicit: boolean;
  readonly matchedSkillCount: number;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled discriminant value: ${String(value)}`);
}

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

function normalizeMarket(market: string): string {
  return market.trim().toUpperCase();
}

export function identityKey(employer: string, requisition: string): string {
  return `${employer.trim().toLowerCase()}\0${requisition.trim().toLowerCase()}`;
}

function uniqueOrdered(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (!seen.has(raw)) {
      seen.add(raw);
      out.push(raw);
    }
  }
  return out;
}

function buildEvidenceIndex(
  evidence: readonly Evidence[],
): Map<string, string[]> {
  const index = new Map<string, Set<string>>();
  for (const item of evidence) {
    const id = item.id.trim();
    for (const rawTag of item.tags) {
      const tag = normalizeTag(rawTag);
      let ids = index.get(tag);
      if (!ids) {
        ids = new Set<string>();
        index.set(tag, ids);
      }
      ids.add(id);
    }
  }
  const sorted = new Map<string, string[]>();
  for (const [tag, ids] of index) {
    sorted.set(tag, [...ids].sort(compareStrings));
  }
  return sorted;
}

function matchSkills(
  skills: readonly string[],
  evidenceIndex: ReadonlyMap<string, readonly string[]>,
): { matches: Record<string, readonly string[]>; gaps: string[] } {
  const normalizedSkills = uniqueOrdered(skills.map(normalizeTag));
  const matchedPairs: Array<[string, readonly string[]]> = [];
  const gaps: string[] = [];

  for (const skill of normalizedSkills) {
    const ids = evidenceIndex.get(skill);
    if (ids && ids.length > 0) {
      matchedPairs.push([skill, [...ids]]);
    } else {
      gaps.push(skill);
    }
  }

  matchedPairs.sort(([a], [b]) => compareStrings(a, b));
  const matches: Record<string, readonly string[]> = {};
  for (const [skill, ids] of matchedPairs) {
    matches[skill] = ids;
  }
  return { matches, gaps };
}

function emptyEvidence(): {
  matches: Record<string, readonly string[]>;
  gaps: readonly string[];
} {
  return { matches: {}, gaps: [] };
}

function findUnknownRequiredFacts(
  requires: readonly string[],
  facts: Readonly<Record<string, boolean | null>>,
): string[] {
  const unknowns: string[] = [];
  for (const key of uniqueOrdered(requires)) {
    const hasKey = Object.prototype.hasOwnProperty.call(facts, key);
    const value = hasKey ? facts[key] : undefined;
    if (value === null || value === undefined) {
      unknowns.push(key);
    }
  }
  return unknowns;
}

function buildHistoryKeys(history: readonly HistoryEntry[]): Set<string> {
  const keys = new Set<string>();
  for (const entry of history) {
    if (entry.status === "submitted") {
      keys.add(identityKey(entry.employer, entry.requisition));
    }
  }
  return keys;
}

export function formatDecisionLabel(decision: Decision): string {
  switch (decision) {
    case "SHORTLIST":
      return "SHORTLIST";
    case "REVIEW":
      return "REVIEW";
    case "BLOCK":
      return "BLOCK";
    case "DUPLICATE":
      return "DUPLICATE";
    case "SKIP":
      return "SKIP";
    case "ALREADY_APPLIED":
      return "ALREADY_APPLIED";
    default:
      return assertNever(decision);
  }
}

export function triageJobs(
  profile: Profile,
  jobs: readonly Job[],
  history: readonly HistoryEntry[] = [],
): DecisionRow[] {
  const evidenceIndex = buildEvidenceIndex(profile.evidence);
  const targetMarkets = new Set(profile.markets.map(normalizeMarket));
  const historyKeys = buildHistoryKeys(history);
  const seenOfficialKeys = new Map<string, string>();
  const ranked: RankedRow[] = [];

  for (let index = 0; index < jobs.length; index += 1) {
    const job = jobs[index];
    if (!job) continue;

    // 1. BLOCK on fee or sensitive_request, regardless of source or match.
    if (job.risk !== "none") {
      let reason: string;
      switch (job.risk) {
        case "fee":
          reason = "risk_fee";
          break;
        case "sensitive_request":
          reason = "risk_sensitive_request";
          break;
        default:
          return assertNever(job.risk);
      }
      ranked.push({
        row: {
          id: job.id,
          decision: "BLOCK",
          reasons: [reason],
          questions: [],
          ...emptyEvidence(),
          duplicate_of: null,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount: 0,
      });
      continue;
    }

    // 2. REVIEW on conflicting or unverified source. Never suppresses later official rows.
    if (job.source !== "official") {
      let reason: string;
      switch (job.source) {
        case "conflict":
          reason = "source_conflict";
          break;
        case "unverified":
          reason = "source_unverified";
          break;
        default:
          return assertNever(job.source);
      }
      const unknownFacts = findUnknownRequiredFacts(job.requires, profile.facts);
      ranked.push({
        row: {
          id: job.id,
          decision: "REVIEW",
          reasons: [reason],
          questions: ["verify_official_source", ...unknownFacts],
          ...emptyEvidence(),
          duplicate_of: null,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount: 0,
      });
      continue;
    }

    // 3. Deduplicate remaining official rows by trimmed case-insensitive employer + requisition.
    const key = identityKey(job.employer, job.requisition);
    const originalId = seenOfficialKeys.get(key);
    if (originalId !== undefined) {
      ranked.push({
        row: {
          id: job.id,
          decision: "DUPLICATE",
          reasons: ["duplicate_in_batch"],
          questions: [],
          ...emptyEvidence(),
          duplicate_of: originalId,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount: 0,
      });
      continue;
    }
    seenOfficialKeys.set(key, job.id);

    // 3a. Optional history check after current-batch deduplication.
    if (historyKeys.has(key)) {
      ranked.push({
        row: {
          id: job.id,
          decision: "ALREADY_APPLIED",
          reasons: ["already_applied"],
          questions: [],
          ...emptyEvidence(),
          duplicate_of: null,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount: 0,
      });
      continue;
    }

    // 4. Eligibility failures, preference exclusions, and review checks.
    const eligibilityFailures: string[] = [];
    const preferenceExclusions: string[] = [];
    const reviewReasons: string[] = [];
    const infoReasons: string[] = [];
    const questions: string[] = [];

    if (
      job.grad_years !== null &&
      !job.grad_years.includes(profile.graduation_year)
    ) {
      eligibilityFailures.push("eligibility_grad_year_mismatch");
    }

    let hasUnknownFact = false;
    for (const factKey of uniqueOrdered(job.requires)) {
      const hasKey = Object.prototype.hasOwnProperty.call(
        profile.facts,
        factKey,
      );
      const value = hasKey ? profile.facts[factKey] : undefined;
      if (value === false) {
        eligibilityFailures.push(`eligibility_fact_false:${factKey}`);
      } else if (value === null || value === undefined) {
        hasUnknownFact = true;
        questions.push(factKey);
      }
    }
    if (hasUnknownFact) {
      reviewReasons.push("unknown_required_fact");
    }

    if (job.year === null) {
      reviewReasons.push("unknown_year");
      questions.push("confirm_target_year");
    } else if (job.year !== profile.target_year) {
      preferenceExclusions.push("preference_year_mismatch");
    }

    const jobMarket = normalizeMarket(job.market);
    const isIndia = jobMarket === "IN";
    if (!targetMarkets.has(jobMarket)) {
      preferenceExclusions.push("preference_market_mismatch");
    }

    // Never apply full-time CTC or currency conversion to internship pay.
    switch (job.pay) {
      case "unpaid":
        reviewReasons.push("pay_unpaid");
        questions.push("confirm_unpaid_acceptable");
        break;
      case "monthly_inr":
        if (
          isIndia &&
          profile.minimum_monthly_stipend_inr !== null &&
          job.amount_inr !== null &&
          job.amount_inr < profile.minimum_monthly_stipend_inr
        ) {
          preferenceExclusions.push("preference_stipend_below_min");
        }
        break;
      case "unknown":
        if (isIndia && profile.minimum_monthly_stipend_inr !== null) {
          reviewReasons.push("unknown_stipend");
          questions.push("confirm_monthly_stipend_inr");
        } else {
          infoReasons.push("pay_unknown");
        }
        break;
      default:
        return assertNever(job.pay);
    }

    const { matches, gaps } = matchSkills(job.skills, evidenceIndex);
    const matchedSkillCount = Object.keys(matches).length;

    const skipReasons = [...eligibilityFailures, ...preferenceExclusions];
    if (skipReasons.length > 0) {
      ranked.push({
        row: {
          id: job.id,
          decision: "SKIP",
          reasons: skipReasons,
          questions: [],
          matches,
          gaps,
          duplicate_of: null,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount,
      });
      continue;
    }

    if (reviewReasons.length > 0) {
      ranked.push({
        row: {
          id: job.id,
          decision: "REVIEW",
          reasons: [...reviewReasons, ...infoReasons],
          questions,
          matches,
          gaps,
          duplicate_of: null,
        },
        index,
        ppoExplicit: false,
        matchedSkillCount,
      });
      continue;
    }

    // 5. Remaining rows are SHORTLIST.
    ranked.push({
      row: {
        id: job.id,
        decision: "SHORTLIST",
        reasons: ["shortlist", ...infoReasons],
        questions: [],
        matches,
        gaps,
        duplicate_of: null,
      },
      index,
      ppoExplicit: job.ppo === "explicit",
      matchedSkillCount,
    });
  }

  const shortlisted = ranked
    .filter((entry) => entry.row.decision === "SHORTLIST")
    .sort((a, b) => {
      if (a.ppoExplicit !== b.ppoExplicit) {
        return a.ppoExplicit ? -1 : 1;
      }
      if (a.matchedSkillCount !== b.matchedSkillCount) {
        return b.matchedSkillCount - a.matchedSkillCount;
      }
      return a.index - b.index;
    });

  const others = ranked
    .filter((entry) => entry.row.decision !== "SHORTLIST")
    .sort((a, b) => a.index - b.index);

  return [...shortlisted, ...others].map((entry) => entry.row);
}
