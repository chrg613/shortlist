import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { validateWithSchema } from "../schemas.js";

export const DEFAULT_SOURCES_PATH = "config/sources.json";

const COMPANY_KEY_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BOARD_TOKEN_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const DOMAIN_REGEX =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export const BoardTokenSchema = z
  .string()
  .regex(
    BOARD_TOKEN_REGEX,
    "Board token must be a simple alphanumeric identifier (no URLs or paths)",
  );

export const SourceProviderSchema = z.enum(["greenhouse", "ashby"]);

export const SourceEntrySchema = z.strictObject({
  companyKey: z
    .string()
    .min(1)
    .max(64)
    .regex(COMPANY_KEY_REGEX, "Must be lowercase kebab-case"),
  displayName: z
    .string()
    .refine((value) => value.trim().length > 0, "Must be a nonempty string"),
  provider: SourceProviderSchema,
  boardToken: BoardTokenSchema,
  officialDomain: z
    .string()
    .refine(
      (value) => DOMAIN_REGEX.test(value.toLowerCase()),
      "Must be a valid domain name",
    ),
  careersUrl: z
    .string()
    .refine(isValidHttpsUrl, "Must be a valid HTTPS URL"),
  targetMarkets: z
    .array(
      z
        .string()
        .regex(/^[A-Z]{2}$/, "Market must be a 2-letter uppercase code"),
    )
    .min(1),
  enabled: z.boolean(),
  mappingProvenance: z
    .string()
    .refine((value) => value.trim().length > 0, "Must be a nonempty string"),
  mappingReviewedAt: z
    .string()
    .refine(isValidIsoDate, "Must be a valid ISO date (YYYY-MM-DD)"),
});

export const SourceRegistrySchema = z
  .array(SourceEntrySchema)
  .superRefine((entries, ctx) => {
    const seenCompanyKeys = new Set<string>();
    const seenProviderTokens = new Set<string>();

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;

      if (seenCompanyKeys.has(entry.companyKey)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "companyKey"],
          message: "Duplicate companyKey",
        });
      } else {
        seenCompanyKeys.add(entry.companyKey);
      }

      const tokenKey = `${entry.provider}\0${entry.boardToken.toLowerCase()}`;
      if (seenProviderTokens.has(tokenKey)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "boardToken"],
          message: "Duplicate provider + boardToken combination",
        });
      } else {
        seenProviderTokens.add(tokenKey);
      }
    }
  });

export type SourceEntry = z.infer<typeof SourceEntrySchema>;

export function validateSourceRegistry(input: unknown): SourceEntry[] {
  const result = validateWithSchema(SourceRegistrySchema, input, "sources");
  if (!result.ok) {
    throw new Error(`Invalid source registry: ${result.errors.join("; ")}`);
  }
  return result.value;
}

export function loadSourceRegistry(
  filePath: string = DEFAULT_SOURCES_PATH,
): SourceEntry[] {
  const raw = readFileSync(resolve(filePath), "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in source registry: ${filePath}`);
  }
  return validateSourceRegistry(parsed);
}
