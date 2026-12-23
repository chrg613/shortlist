import type {
  ApplicationStatus,
  JobPayload,
  PayType,
  PpoType,
  RiskType,
  SourceType,
  VerificationStatus,
} from "../api/types";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const weekdayDateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function formatCompensation(
  pay: PayType | null,
  amountInr: number | null,
): string {
  if (pay === "unpaid") {
    return "Unpaid";
  }
  if (pay === "monthly_inr" && amountInr !== null) {
    return `${inrFormatter.format(amountInr)} / mo`;
  }
  return "Undisclosed";
}

export function formatShortDate(isoValue: string | null): string | null {
  if (!isoValue) {
    return null;
  }
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return dateFormatter.format(date);
}

export function formatDateTime(isoValue: string | null): string {
  if (!isoValue) {
    return "Not recorded";
  }
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) {
    return "Invalid date";
  }
  return dateTimeFormatter.format(date);
}

export function formatHeaderDate(date: Date): string {
  return weekdayDateFormatter.format(date);
}

export function formatRefreshTime(timestampMs: number): string {
  return timeFormatter.format(new Date(timestampMs));
}

const regions = new Intl.DisplayNames("en", { type: "region" });

export function formatMarket(market: string | null): string {
  if (!market) return "—";
  const upper = market.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? regions.of(upper) ?? upper : upper;
}

export function formatPpo(ppo: PpoType | null): string {
  switch (ppo) {
    case "explicit":
      return "Possible (explicitly mentioned)";
    case "no":
      return "Not offered";
    case "unknown":
    case null:
      return "Unknown";
  }
}

export function formatPpoCompact(ppo: PpoType | null): string {
  switch (ppo) {
    case "explicit":
      return "Possible";
    case "no":
      return "No";
    case "unknown":
    case null:
      return "Unknown";
  }
}

export function formatSourceStatus(source: SourceType | null): string {
  switch (source) {
    case "official":
      return "Asserted official";
    case "unverified":
      return "Unverified";
    case "conflict":
      return "Conflicting sources";
    case null:
      return "Unknown";
  }
}

export function formatVerificationStatus(status: VerificationStatus): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "conflict":
      return "Conflicting";
    case "unverified":
      return "Unverified";
  }
}

export function formatRiskStatus(risk: RiskType | null): string {
  switch (risk) {
    case "fee":
      return "Fee request flagged";
    case "sensitive_request":
      return "Sensitive data request flagged";
    case "none":
      return "No risk flag recorded";
    case null:
      return "Unknown";
  }
}

const REASON_LABELS: Readonly<Record<string, string>> = {
  shortlist: "Meets configured eligibility checks and is worth human review",
  source_conflict: "Conflicting information across posting sources",
  source_unverified: "Posting source has not been verified",
  unknown_required_fact: "One or more required eligibility answers are unknown",
  unknown_year: "Internship cohort year is not specified",
  unknown_stipend: "Monthly stipend is undisclosed and a minimum is configured",
  pay_unpaid: "Unpaid internship requires explicit confirmation",
  pay_unknown: "Compensation is undisclosed",
  risk_fee: "Blocked because the posting requests a fee",
  risk_sensitive_request:
    "Blocked because the posting requests sensitive personal data",
  duplicate_in_batch: "Duplicate of an earlier official posting in the batch",
  already_applied: "Matches an existing submitted application record",
  eligibility_grad_year_mismatch:
    "Graduation year is excluded by the posting requirements",
  preference_year_mismatch: "Internship year does not match your target year",
  preference_market_mismatch: "Market is outside your target markets",
  preference_stipend_below_min:
    "Disclosed monthly INR stipend is below your configured minimum",
};

const QUESTION_LABELS: Readonly<Record<string, string>> = {
  available_26_weeks: "Can you commit to a 26-week internship?",
  college_release: "Can your university approve this internship?",
  tokyo_onsite: "Are you available to work on-site in Tokyo?",
  japan_eligibility: "Are you eligible to work or intern in Japan?",
  japanese_n2: "Do you meet the Japanese N2 language requirement?",
  verify_official_source: "Can you verify this role on an official careers page?",
  confirm_target_year: "Which internship year is this posting for?",
  confirm_unpaid_acceptable: "Are you willing to consider an unpaid role?",
  confirm_monthly_stipend_inr: "What is the monthly stipend in INR?",
};

function humanizeToken(token: string): string {
  const cleaned = token.replace(/[_-]+/g, " ").trim();
  if (cleaned.length === 0) return token;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatReason(reason: string): string {
  const direct = REASON_LABELS[reason];
  if (direct) return direct;
  if (reason.startsWith("eligibility_fact_false:")) {
    const key = reason.slice("eligibility_fact_false:".length);
    return `Required eligibility not met: ${humanizeToken(key)}`;
  }
  return humanizeToken(reason);
}

export function formatQuestion(question: string): string {
  const direct = QUESTION_LABELS[question];
  if (direct) return direct;
  return `Please confirm: ${humanizeToken(question)}`;
}

export function formatApplicationStatus(status: ApplicationStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export interface SnapshotFieldDiff {
  readonly label: string;
  readonly previousValue: string;
  readonly currentValue: string;
}

function formatGradYears(years: readonly number[] | null): string {
  if (years === null) return "Unrestricted";
  if (years.length === 0) return "None listed";
  return [...years].sort((a, b) => a - b).join(", ");
}

function formatTagList(values: readonly string[]): string {
  if (values.length === 0) return "None";
  return [...values].sort().join(", ");
}

export function diffSnapshots(
  current: JobPayload,
  previous: JobPayload,
): SnapshotFieldDiff[] {
  const fields: Array<{
    readonly label: string;
    readonly prev: string;
    readonly curr: string;
  }> = [
    { label: "Employer", prev: previous.employer, curr: current.employer },
    {
      label: "Requisition",
      prev: previous.requisition,
      curr: current.requisition,
    },
    { label: "Title", prev: previous.title, curr: current.title },
    {
      label: "Market",
      prev: formatMarket(previous.market),
      curr: formatMarket(current.market),
    },
    {
      label: "Year",
      prev: previous.year === null ? "Unknown" : String(previous.year),
      curr: current.year === null ? "Unknown" : String(current.year),
    },
    {
      label: "Source",
      prev: formatSourceStatus(previous.source),
      curr: formatSourceStatus(current.source),
    },
    {
      label: "Risk",
      prev: formatRiskStatus(previous.risk),
      curr: formatRiskStatus(current.risk),
    },
    {
      label: "PPO",
      prev: formatPpoCompact(previous.ppo),
      curr: formatPpoCompact(current.ppo),
    },
    {
      label: "Compensation",
      prev: formatCompensation(previous.pay, previous.amount_inr),
      curr: formatCompensation(current.pay, current.amount_inr),
    },
    {
      label: "Eligible graduation years",
      prev: formatGradYears(previous.grad_years),
      curr: formatGradYears(current.grad_years),
    },
    {
      label: "Required checks",
      prev: formatTagList(previous.requires),
      curr: formatTagList(current.requires),
    },
    {
      label: "Skills",
      prev: formatTagList(previous.skills),
      curr: formatTagList(current.skills),
    },
  ];

  return fields
    .filter((f) => f.prev !== f.curr)
    .map((f) => ({
      label: f.label,
      previousValue: f.prev,
      currentValue: f.curr,
    }));
}
