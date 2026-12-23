import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DISCOVERY_DB_PATH,
  openDatabase,
  runMigrations,
} from "../../db/client.js";
import type { DatabaseConnection } from "../../db/client.js";
import {
  CAREER_STAGES,
  EMPLOYMENT_TYPES,
} from "../../db/schema.js";
import {
  getNormalizedStats,
  listNormalizedSummaries,
  normalizeStoredPostingVersions,
} from "./repository.js";
import type {
  CareerStage,
  EmploymentType,
  NormalizedSummaryExport,
} from "./types.js";

export const DEFAULT_NORMALIZED_EXPORT_DIR = "data/discovery/normalized";

type Subcommand = "normalize" | "stats" | "list";

interface CliOptions {
  readonly command: Subcommand;
  readonly dbPath: string;
  readonly dryRun: boolean;
  readonly sourceKey: string | null;
  readonly market: string | null;
  readonly employmentType: EmploymentType | null;
  readonly careerStage: CareerStage | null;
  readonly json: boolean;
  readonly exportFile: string | null;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const [rawCmd, ...rest] = argv;
  if (rawCmd !== "normalize" && rawCmd !== "stats" && rawCmd !== "list") {
    throw new Error("First argument must be one of: normalize, stats, list");
  }

  let dbPath = DEFAULT_DISCOVERY_DB_PATH;
  let dryRun = false;
  let sourceKey: string | null = null;
  let market: string | null = null;
  let employmentType: EmploymentType | null = null;
  let careerStage: CareerStage | null = null;
  let json = false;
  let exportFile: string | null = null;

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--db") {
      const value = rest[i + 1];
      if (!value || value.startsWith("--")) throw new Error("Missing --db value");
      dbPath = value;
      i += 1;
    } else if (arg === "--source") {
      const value = rest[i + 1];
      if (!value || value.startsWith("--")) throw new Error("Missing --source value");
      sourceKey = value;
      i += 1;
    } else if (arg === "--market") {
      const value = rest[i + 1];
      if (!value || value.startsWith("--")) throw new Error("Missing --market value");
      market = value.trim().toUpperCase();
      i += 1;
    } else if (arg === "--type") {
      const value = rest[i + 1];
      if (
        !value ||
        !EMPLOYMENT_TYPES.includes(value as EmploymentType)
      ) {
        throw new Error(`Invalid --type value: ${String(value)}`);
      }
      employmentType = value as EmploymentType;
      i += 1;
    } else if (arg === "--stage") {
      const value = rest[i + 1];
      if (!value || !CAREER_STAGES.includes(value as CareerStage)) {
        throw new Error(`Invalid --stage value: ${String(value)}`);
      }
      careerStage = value as CareerStage;
      i += 1;
    } else if (arg === "--export") {
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        if (next.includes("/") || next.includes("\\") || next.includes("..")) {
          throw new Error("Export filename must be a simple filename");
        }
        exportFile = next;
        i += 1;
      } else {
        const ts = new Date().toISOString().replace(/[:.]/g, "-");
        exportFile = `normalized-summary-${ts}.json`;
      }
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }

  return {
    command: rawCmd,
    dbPath,
    dryRun,
    sourceKey,
    market,
    employmentType,
    careerStage,
    json,
    exportFile,
  };
}

function formatRecordMap(map: Readonly<Record<string, number>>): string {
  const entries = Object.entries(map).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (entries.length === 0) return "(none)";
  return entries.map(([k, v]) => `${k}=${v}`).join(", ");
}

function formatSummariesHuman(items: readonly NormalizedSummaryExport[]): string {
  if (items.length === 0) return "No matching normalized postings.";
  const lines: string[] = [`Matching normalized postings (${items.length}):`];
  for (const item of items) {
    lines.push(
      `- [${item.sourceCompany}:${item.externalPostingId}] ${item.normalizedTitle} | countries=${item.countries.join(",") || "unknown"} cities=${item.cities.join(",") || "unknown"} mode=${item.workMode} type=${item.employmentType} stage=${item.careerStage} roles=${item.roleFamilySignals.join(",")}`,
    );
  }
  return lines.join("\n");
}

function main(argv: readonly string[]): number {
  let conn: DatabaseConnection | null = null;
  try {
    const options = parseArgs(argv);
    const resolvedDb = resolve(options.dbPath);
    if (!existsSync(resolvedDb)) {
      throw new Error(`Discovery database does not exist: ${options.dbPath}`);
    }

    conn = openDatabase(resolvedDb);
    if (!options.dryRun) {
      runMigrations(conn.db);
    }

    if (options.command === "normalize") {
      const res = normalizeStoredPostingVersions(conn.db, {
        ...(options.sourceKey ? { sourceKey: options.sourceKey } : {}),
        dryRun: options.dryRun,
      });

      if (options.json) {
        process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        process.stdout.write(
          [
            res.dryRun
              ? "Normalization (DRY RUN — no changes written)"
              : "Normalization Complete",
            `  normalizer_version=${res.normalizerVersion}`,
            `  total_versions_scanned=${res.totalVersionsScanned}`,
            `  newly_normalized=${res.newlyNormalized}`,
            `  skipped_already_normalized=${res.skippedAlreadyNormalized}`,
          ].join("\n") + "\n",
        );
      }
      return 0;
    }

    if (options.command === "stats") {
      const stats = getNormalizedStats(conn.db);
      if (options.json) {
        process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
      } else {
        process.stdout.write(
          [
            `Normalized Stats (${options.dbPath}, ${stats.normalizerVersion})`,
            `  total_normalized=${stats.totalNormalized}`,
            `  countries: ${formatRecordMap(stats.byCountry)}`,
            `  employment_types: ${formatRecordMap(stats.byEmploymentType)}`,
            `  career_stages: ${formatRecordMap(stats.byCareerStage)}`,
            `  work_modes: ${formatRecordMap(stats.byWorkMode)}`,
            `  location_statuses: ${formatRecordMap(stats.byLocationStatus)}`,
            `  role_families: ${formatRecordMap(stats.byRoleFamily)}`,
            `  warnings: ${formatRecordMap(stats.byWarning)}`,
          ].join("\n") + "\n",
        );
      }
      return 0;
    }

    const items = listNormalizedSummaries(conn.db, {
      ...(options.market ? { market: options.market } : {}),
      ...(options.employmentType
        ? { employmentType: options.employmentType }
        : {}),
      ...(options.careerStage ? { careerStage: options.careerStage } : {}),
      ...(options.sourceKey ? { sourceKey: options.sourceKey } : {}),
    });

    let exportedPath: string | null = null;
    if (options.exportFile) {
      const exportDir = resolve(DEFAULT_NORMALIZED_EXPORT_DIR);
      mkdirSync(exportDir, { recursive: true });
      const fullPath = join(exportDir, options.exportFile);
      writeFileSync(fullPath, `${JSON.stringify(items, null, 2)}\n`, "utf8");
      exportedPath = join(DEFAULT_NORMALIZED_EXPORT_DIR, options.exportFile);
    }

    if (options.json) {
      process.stdout.write(
        `${JSON.stringify({ count: items.length, exportedPath, items }, null, 2)}\n`,
      );
    } else {
      process.stdout.write(`${formatSummariesHuman(items)}\n`);
      if (exportedPath) {
        process.stdout.write(`Exported ${items.length} summaries to ${exportedPath}\n`);
      }
    }
    return 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Normalization error";
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  } finally {
    conn?.close();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint) {
  process.exitCode = main(process.argv.slice(2));
}
