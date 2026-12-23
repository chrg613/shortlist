import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DISCOVERY_DB_PATH,
  openDatabase,
  runMigrations,
} from "../db/client.js";
import type { DatabaseConnection } from "../db/client.js";
import { getDiscoveryStats } from "./ingest.js";
import type { DiscoveryStatsSummary } from "./ingest.js";

function parseArgs(argv: readonly string[]): {
  dbPath: string;
  json: boolean;
} {
  let dbPath = DEFAULT_DISCOVERY_DB_PATH;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--db") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --db");
      }
      dbPath = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }

  return { dbPath, json };
}

function formatStats(stats: DiscoveryStatsSummary, dbPath: string): string {
  const lines: string[] = [
    `Discovery Stats (${dbPath})`,
    `  sources=${stats.totalSources}`,
    `  runs: success=${stats.runsSuccess} partial=${stats.runsPartial} failed=${stats.runsFailed}`,
    `  distinct_postings=${stats.totalPostings}`,
    `  total_versions=${stats.totalVersions}`,
    `  total_observations=${stats.totalObservations}`,
    `  missing_requisition_ids=${stats.missingRequisitionIds}`,
    `  distinct_source_scoped_internal_ids=${stats.distinctSourceScopedInternalIds}`,
    `  internship_like_titles=${stats.internshipLikeTitles}`,
  ];

  if (stats.bySource.length > 0) {
    lines.push("  by_source:");
    for (const s of stats.bySource) {
      lines.push(
        `    - ${s.displayName} (${s.provider}/${s.boardToken}): postings=${s.distinctPostings} versions=${s.totalVersions} observations=${s.totalObservations} runs=${s.runsSuccess}/${s.runsPartial}/${s.runsFailed} missing_req=${s.missingRequisitionIds} distinct_internal_ids=${s.distinctInternalJobIds} internship_like=${s.internshipLikeTitles}`,
      );
    }
  }

  return lines.join("\n");
}

function main(argv: readonly string[]): number {
  let conn: DatabaseConnection | null = null;
  try {
    const options = parseArgs(argv);
    const resolvedPath = resolve(options.dbPath);
    if (!existsSync(resolvedPath)) {
      throw new Error(`Discovery database does not exist: ${options.dbPath}`);
    }
    conn = openDatabase(resolvedPath);
    runMigrations(conn.db);
    const stats = getDiscoveryStats(conn.db);

    if (options.json) {
      process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatStats(stats, options.dbPath)}\n`);
    }
    return 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Stats error";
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
