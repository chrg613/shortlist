import { eq } from "drizzle-orm";
import type { ShortlistDatabase } from "../client.js";
import { normalizeEmployerIdentity } from "../hash.js";
import { companies } from "../schema.js";
import type { CompanyRow, VerificationStatus } from "../schema.js";

export interface GetOrCreateCompanyInput {
  readonly displayName: string;
  readonly officialDomain?: string | null;
  readonly verificationStatus?: VerificationStatus;
  readonly now?: string;
}

export interface GetOrCreateCompanyResult {
  readonly company: CompanyRow;
  readonly created: boolean;
}

export function getCompanyByNormalizedName(
  db: ShortlistDatabase,
  employerName: string,
): CompanyRow | null {
  const normalized = normalizeEmployerIdentity(employerName);
  const row = db
    .select()
    .from(companies)
    .where(eq(companies.normalizedName, normalized))
    .get();
  return row ?? null;
}

export function getCompanyById(
  db: ShortlistDatabase,
  id: number,
): CompanyRow | null {
  const row = db.select().from(companies).where(eq(companies.id, id)).get();
  return row ?? null;
}

export function getOrCreateCompany(
  db: ShortlistDatabase,
  input: GetOrCreateCompanyInput,
): GetOrCreateCompanyResult {
  const trimmedName = input.displayName.trim();
  if (trimmedName.length === 0) {
    throw new Error("Company displayName must be nonempty");
  }
  const normalizedName = normalizeEmployerIdentity(trimmedName);

  const existing = db
    .select()
    .from(companies)
    .where(eq(companies.normalizedName, normalizedName))
    .get();
  if (existing) {
    return { company: existing, created: false };
  }

  const timestamp = input.now ?? new Date().toISOString();
  const inserted = db
    .insert(companies)
    .values({
      displayName: trimmedName,
      normalizedName,
      officialDomain: input.officialDomain ?? null,
      verificationStatus: input.verificationStatus ?? "unverified",
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .returning()
    .get();

  return { company: inserted, created: true };
}
