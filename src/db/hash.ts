import { createHash } from "node:crypto";
import type { Job } from "../schemas.js";

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Normalizes an employer name using the exact Sprint 1 identity rule.
 */
export function normalizeEmployerIdentity(employer: string): string {
  return employer.trim().toLowerCase();
}

/**
 * Normalizes a requisition identifier using the exact Sprint 1 identity rule.
 */
export function normalizeRequisitionIdentity(requisition: string): string {
  return requisition.trim().toLowerCase();
}

/**
 * Deterministically serializes JSON-compatible values with lexicographically
 * sorted object keys (code-unit order) so equivalent objects produce identical output.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort(compareStrings);
  const pairs: string[] = [];
  for (const key of keys) {
    const entry = record[key];
    if (entry !== undefined) {
      pairs.push(`${JSON.stringify(key)}:${canonicalJsonStringify(entry)}`);
    }
  }
  return `{${pairs.join(",")}}`;
}

/**
 * Extracts the meaningful normalized job content for snapshot hashing.
 * Transient ingestion metadata (timestamps, URLs, lifecycle status, batch row id)
 * is intentionally excluded so re-ingesting identical job content does not create
 * a redundant snapshot version.
 */
export function toSnapshotHashPayload(job: Job): Omit<Job, "id"> {
  return {
    employer: job.employer,
    requisition: job.requisition,
    market: job.market,
    title: job.title,
    year: job.year,
    source: job.source,
    risk: job.risk,
    ppo: job.ppo,
    pay: job.pay,
    amount_inr: job.amount_inr,
    grad_years: job.grad_years,
    requires: job.requires,
    skills: job.skills,
  };
}

export function hashJobSnapshot(job: Job): string {
  const canonical = canonicalJsonStringify(toSnapshotHashPayload(job));
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
