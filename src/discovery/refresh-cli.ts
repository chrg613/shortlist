import { fileURLToPath } from "node:url";
import {
  DEFAULT_DISCOVERY_DB_PATH,
  openDatabase,
  runMigrations,
} from "../db/client.js";
import type { DatabaseConnection, ShortlistDatabase } from "../db/client.js";
import { isInternshipLikeTitle } from "./classify.js";
import {
  DEFAULT_DISCOVERY_OUTPUT_DIR,
  runDiscovery,
  saveDiscoveryResult,
} from "./cli.js";
import {
  listSavedCaptureFiles,
  loadAndSortCaptures,
} from "./import-cli.js";
import { importDiscoveryCapture } from "./ingest.js";
import {
  getNormalizedStats,
  normalizeStoredPostingVersions,
} from "./normalization/repository.js";
import { DEFAULT_SOURCES_PATH, loadSourceRegistry } from "./registry.js";
import type { SourceEntry } from "./registry.js";
import type { DiscoveryConnector } from "./types.js";

export interface UnifiedRefreshOptions {
  readonly db: ShortlistDatabase;
  readonly registry: readonly SourceEntry[];
  readonly sourceKey?: string;
  readonly offline?: boolean;
  readonly saveDir?: string;
  readonly connector?: DiscoveryConnector;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly intervalMs?: number;
}

export interface UnifiedRefreshSummary {
  readonly mode: "online" | "offline";
  readonly successfulSources: readonly string[];
  readonly failedSources: ReadonlyArray<{
    readonly companyKey: string;
    readonly error: string;
  }>;
  readonly retrievedPostings: number;
  readonly duplicateCapturesSkipped: number;
  readonly newPostings: number;
  readonly changedPostings: number;
  readonly unchangedPostings: number;
  readonly newNormalizedRecords: number;
  readonly internshipCount: number;
  readonly savedFiles: readonly string[];
  readonly warnings: readonly string[];
}

export async function runUnifiedRefresh(
  options: UnifiedRefreshOptions,
): Promise<UnifiedRefreshSummary> {
  const targets = options.sourceKey
    ? options.registry.filter((s) => s.companyKey === options.sourceKey)
    : options.registry.filter((s) => s.enabled);

  if (options.sourceKey && targets.length === 0) {
    throw new Error(`Unknown source key: ${options.sourceKey}`);
  }

  const saveDir = options.saveDir ?? DEFAULT_DISCOVERY_OUTPUT_DIR;
  const successfulSources: string[] = [];
  const failedSources: Array<{ companyKey: string; error: string }> = [];
  const savedFiles: string[] = [];
  const warnings: string[] = [];

  let retrievedPostings = 0;
  let duplicateCapturesSkipped = 0;
  let newPostings = 0;
  let changedPostings = 0;
  let unchangedPostings = 0;
  let internshipCountInFetch = 0;

  if (options.offline) {
    const files = listSavedCaptureFiles(saveDir);
    const { valid, rejectedFiles } = loadAndSortCaptures(files);
    for (const rej of rejectedFiles) {
      warnings.push(`Skipped invalid saved capture ${rej.filePath}: ${rej.error}`);
    }

    const allowedKeys = new Set(targets.map((t) => t.companyKey));
    for (const item of valid) {
      if (!allowedKeys.has(item.capture.companyKey)) {
        continue;
      }
      if (item.capture.ok) {
        retrievedPostings += item.capture.validCount;
      }
      try {
        const importRes = importDiscoveryCapture(options.db, item.capture, {
          registry: options.registry,
        });
        if (importRes.duplicateCapture) {
          duplicateCapturesSkipped += 1;
        }
        newPostings += importRes.newPostings;
        changedPostings += importRes.updatedPostings;
        unchangedPostings += importRes.unchangedPostings;

        if (item.capture.ok) {
          if (!successfulSources.includes(item.capture.companyKey)) {
            successfulSources.push(item.capture.companyKey);
          }
        } else {
          failedSources.push({
            companyKey: item.capture.companyKey,
            error: item.capture.error.message,
          });
        }
      } catch (err: unknown) {
        failedSources.push({
          companyKey: item.capture.companyKey,
          error: err instanceof Error ? err.message : "Offline import failed",
        });
      }
    }
  } else {
    const connector = options.connector;
    const results = await runDiscovery(
      targets,
      connector,
      options.sleepFn,
      options.intervalMs,
    );

    for (const result of results) {
      const savedPath = saveDiscoveryResult(result, saveDir);
      savedFiles.push(savedPath);

      if (result.ok) {
        successfulSources.push(result.companyKey);
        retrievedPostings += result.validCount;
        internshipCountInFetch += result.opportunities.filter((o) =>
          isInternshipLikeTitle(o.title),
        ).length;
        if (result.rejectedCount > 0) {
          warnings.push(
            `${result.companyKey}: rejected ${result.rejectedCount} malformed posting(s)`,
          );
        }
      } else {
        failedSources.push({
          companyKey: result.companyKey,
          error: `${result.error.code}: ${result.error.message}`,
        });
      }

      try {
        const importRes = importDiscoveryCapture(options.db, result, {
          registry: options.registry,
        });
        if (importRes.duplicateCapture) {
          duplicateCapturesSkipped += 1;
        }
        newPostings += importRes.newPostings;
        changedPostings += importRes.updatedPostings;
        unchangedPostings += importRes.unchangedPostings;
      } catch (err: unknown) {
        warnings.push(
          `${result.companyKey} import warning: ${err instanceof Error ? err.message : "Import failed"}`,
        );
      }
    }
  }

  const normResult = normalizeStoredPostingVersions(options.db, {
    ...(options.sourceKey ? { sourceKey: options.sourceKey } : {}),
  });
  const normStats = getNormalizedStats(options.db);
  const internshipCount =
    normStats.byEmploymentType.internship ?? internshipCountInFetch;

  return {
    mode: options.offline ? "offline" : "online",
    successfulSources,
    failedSources,
    retrievedPostings,
    duplicateCapturesSkipped,
    newPostings,
    changedPostings,
    unchangedPostings,
    newNormalizedRecords: normResult.newlyNormalized,
    internshipCount,
    savedFiles,
    warnings,
  };
}

interface RefreshCliArgs {
  readonly sourceKey: string | null;
  readonly offline: boolean;
  readonly json: boolean;
  readonly dbPath: string;
  readonly sourcesPath: string;
}

function parseArgs(argv: readonly string[]): RefreshCliArgs {
  let sourceKey: string | null = null;
  let offline = false;
  let json = false;
  let dbPath = DEFAULT_DISCOVERY_DB_PATH;
  let sourcesPath = DEFAULT_SOURCES_PATH;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--offline") {
      offline = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--source") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --source");
      }
      sourceKey = value;
      i += 1;
    } else if (arg === "--db") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --db");
      }
      dbPath = value;
      i += 1;
    } else if (arg === "--sources") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --sources");
      }
      sourcesPath = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }

  return { sourceKey, offline, json, dbPath, sourcesPath };
}

function formatHumanSummary(summary: UnifiedRefreshSummary): string {
  const lines: string[] = [
    `Discovery Refresh (${summary.mode})`,
    `  successful_sources=${summary.successfulSources.join(",") || "none"}`,
    `  failed_sources=${summary.failedSources.length}`,
    `  retrieved_postings=${summary.retrievedPostings}`,
    `  duplicate_captures_skipped=${summary.duplicateCapturesSkipped}`,
    `  new_postings=${summary.newPostings}`,
    `  changed_postings=${summary.changedPostings}`,
    `  unchanged_postings=${summary.unchangedPostings}`,
    `  new_normalized_records=${summary.newNormalizedRecords}`,
    `  internship_count=${summary.internshipCount}`,
  ];
  if (summary.failedSources.length > 0) {
    lines.push("  failures:");
    for (const f of summary.failedSources) {
      lines.push(`    - ${f.companyKey}: ${f.error}`);
    }
  }
  if (summary.warnings.length > 0) {
    lines.push("  warnings:");
    for (const w of summary.warnings) {
      lines.push(`    - ${w}`);
    }
  }
  return lines.join("\n");
}

async function main(argv: readonly string[]): Promise<number> {
  let conn: DatabaseConnection | null = null;
  try {
    const args = parseArgs(argv);
    const registry = loadSourceRegistry(args.sourcesPath);
    conn = openDatabase(args.dbPath);
    runMigrations(conn.db);

    const summary = await runUnifiedRefresh({
      db: conn.db,
      registry,
      ...(args.sourceKey ? { sourceKey: args.sourceKey } : {}),
      offline: args.offline,
    });

    if (args.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHumanSummary(summary)}\n`);
    }

    return summary.successfulSources.length === 0 &&
      summary.failedSources.length > 0
      ? 1
      : 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Refresh failed";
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
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      process.exitCode = 1;
    },
  );
}
