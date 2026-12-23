import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DISCOVERY_DB_PATH,
  openDatabase,
  runMigrations,
} from "../db/client.js";
import type { DatabaseConnection } from "../db/client.js";
import { DEFAULT_DISCOVERY_OUTPUT_DIR } from "./cli.js";
import {
  importDiscoveryCapture,
  validateDiscoveryCapture,
} from "./ingest.js";
import type { DiscoveryCaptureInput, ImportCaptureStats } from "./ingest.js";
import { DEFAULT_SOURCES_PATH, loadSourceRegistry } from "./registry.js";

interface ImportCliOptions {
  readonly mode: "file" | "all-saved";
  readonly filePath: string | null;
  readonly dbPath: string;
  readonly sourcesPath: string;
  readonly dryRun: boolean;
  readonly json: boolean;
}

function parseArgs(argv: readonly string[]): ImportCliOptions {
  let filePath: string | null = null;
  let allSaved = false;
  let dbPath = DEFAULT_DISCOVERY_DB_PATH;
  let sourcesPath = DEFAULT_SOURCES_PATH;
  let dryRun = false;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--all-saved") {
      allSaved = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--file") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --file");
      }
      filePath = value;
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

  if (Number(allSaved) + Number(filePath !== null) !== 1) {
    throw new Error("Specify exactly one of --file <path> or --all-saved");
  }

  return {
    mode: allSaved ? "all-saved" : "file",
    filePath,
    dbPath,
    sourcesPath,
    dryRun,
    json,
  };
}

export function resolveSafeProjectFile(
  targetPath: string,
  allowedRoot: string,
): string {
  const rootReal = realpathSync(resolve(allowedRoot));
  const candidate = resolve(targetPath);

  const stat = lstatSync(candidate);
  if (stat.isSymbolicLink()) {
    throw new Error(`Symlink not allowed: ${targetPath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${targetPath}`);
  }

  const realCandidate = realpathSync(candidate);
  const relReal = relative(rootReal, realCandidate);
  if (
    relReal.startsWith("..") ||
    isAbsolute(relReal) ||
    relReal.length === 0
  ) {
    throw new Error(`Unsafe path outside allowed directory: ${targetPath}`);
  }

  return realCandidate;
}

export function listSavedCaptureFiles(
  dirPath: string = DEFAULT_DISCOVERY_OUTPUT_DIR,
): string[] {
  const resolvedDir = resolve(dirPath);
  if (!existsSync(resolvedDir)) {
    return [];
  }
  const dirStat = lstatSync(resolvedDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Invalid discovery directory: ${dirPath}`);
  }

  const entries = readdirSync(resolvedDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.name.endsWith(".json")) continue;
    if (entry.isSymbolicLink() || !entry.isFile()) {
      throw new Error(`Unsafe entry in discovery directory: ${entry.name}`);
    }
    files.push(resolveSafeProjectFile(join(resolvedDir, entry.name), resolvedDir));
  }
  return files.sort();
}

interface ParsedCaptureFile {
  readonly filePath: string;
  readonly capture: DiscoveryCaptureInput;
}

export function loadAndSortCaptures(files: readonly string[]): {
  valid: ParsedCaptureFile[];
  rejectedFiles: Array<{ filePath: string; error: string }>;
} {
  const valid: ParsedCaptureFile[] = [];
  const rejectedFiles: Array<{ filePath: string; error: string }> = [];

  for (const filePath of files) {
    try {
      const raw = readFileSync(filePath, "utf8");
      const parsedJson: unknown = JSON.parse(raw);
      const capture = validateDiscoveryCapture(parsedJson);
      valid.push({ filePath, capture });
    } catch (err: unknown) {
      rejectedFiles.push({
        filePath,
        error: err instanceof Error ? err.message : "Invalid capture file",
      });
    }
  }

  // Sort captures chronologically by retrievedAt per source (then filename for determinism).
  valid.sort((a, b) => {
    if (a.capture.companyKey !== b.capture.companyKey) {
      return a.capture.companyKey < b.capture.companyKey ? -1 : 1;
    }
    const ta = Date.parse(a.capture.retrievedAt);
    const tb = Date.parse(b.capture.retrievedAt);
    if (ta !== tb) return ta - tb;
    return a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0;
  });

  return { valid, rejectedFiles };
}

function formatReport(
  results: readonly ImportCaptureStats[],
  rejectedCaptures: ReadonlyArray<{ filePath: string; error: string }>,
  dryRun: boolean,
): string {
  let duplicateCapturesSkipped = 0;
  let newSources = 0;
  let newPostings = 0;
  let updatedPostings = 0;
  let unchangedPostings = 0;
  let newVersions = 0;
  let observations = 0;

  const bySource = new Map<
    string,
    {
      captures: number;
      duplicates: number;
      newPostings: number;
      updatedPostings: number;
      unchangedPostings: number;
      newVersions: number;
      observations: number;
    }
  >();

  for (const r of results) {
    if (r.duplicateCapture) duplicateCapturesSkipped += 1;
    if (r.newSource) newSources += 1;
    newPostings += r.newPostings;
    updatedPostings += r.updatedPostings;
    unchangedPostings += r.unchangedPostings;
    newVersions += r.newVersions;
    observations += r.observations;

    const current = bySource.get(r.companyKey) ?? {
      captures: 0,
      duplicates: 0,
      newPostings: 0,
      updatedPostings: 0,
      unchangedPostings: 0,
      newVersions: 0,
      observations: 0,
    };
    current.captures += 1;
    if (r.duplicateCapture) current.duplicates += 1;
    current.newPostings += r.newPostings;
    current.updatedPostings += r.updatedPostings;
    current.unchangedPostings += r.unchangedPostings;
    current.newVersions += r.newVersions;
    current.observations += r.observations;
    bySource.set(r.companyKey, current);
  }

  const lines: string[] = [
    dryRun ? "Discovery Import (DRY RUN — no changes written)" : "Discovery Import",
    `  captures_processed=${results.length}`,
    `  duplicate_captures_skipped=${duplicateCapturesSkipped}`,
    `  rejected_captures=${rejectedCaptures.length}`,
    `  new_sources=${newSources}`,
    `  new_postings=${newPostings}`,
    `  updated_postings=${updatedPostings}`,
    `  unchanged_postings=${unchangedPostings}`,
    `  new_versions=${newVersions}`,
    `  observations=${observations}`,
  ];

  if (bySource.size > 0) {
    lines.push("  by_source:");
    for (const [key, s] of bySource) {
      lines.push(
        `    - ${key}: captures=${s.captures} duplicates=${s.duplicates} new=${s.newPostings} updated=${s.updatedPostings} unchanged=${s.unchangedPostings} versions=${s.newVersions} observations=${s.observations}`,
      );
    }
  }

  if (rejectedCaptures.length > 0) {
    lines.push("  rejected:");
    for (const rej of rejectedCaptures) {
      lines.push(`    - ${rej.filePath}: ${rej.error}`);
    }
  }

  return lines.join("\n");
}

async function main(argv: readonly string[]): Promise<number> {
  let conn: DatabaseConnection | null = null;
  try {
    const options = parseArgs(argv);
    const registry = loadSourceRegistry(options.sourcesPath);

    const files =
      options.mode === "all-saved"
        ? listSavedCaptureFiles(DEFAULT_DISCOVERY_OUTPUT_DIR)
        : [resolveSafeProjectFile(options.filePath ?? "", process.cwd())];

    const { valid, rejectedFiles } = loadAndSortCaptures(files);
    const rejectedCaptures = [...rejectedFiles];

    if (options.dryRun && !existsSync(resolve(options.dbPath))) {
      conn = openDatabase(":memory:");
      runMigrations(conn.db);
    } else {
      conn = openDatabase(options.dbPath);
      if (!options.dryRun) {
        runMigrations(conn.db);
      }
    }

    const results: ImportCaptureStats[] = [];
    for (const item of valid) {
      try {
        const stats = importDiscoveryCapture(conn.db, item.capture, {
          registry,
          dryRun: options.dryRun,
        });
        results.push(stats);
      } catch (err: unknown) {
        rejectedCaptures.push({
          filePath: item.filePath,
          error: err instanceof Error ? err.message : "Import failed",
        });
      }
    }

    if (options.json) {
      process.stdout.write(
        `${JSON.stringify({ dryRun: options.dryRun, results, rejectedCaptures }, null, 2)}\n`,
      );
    } else {
      process.stdout.write(
        `${formatReport(results, rejectedCaptures, options.dryRun)}\n`,
      );
    }

    return rejectedCaptures.length > 0 ? 1 : 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Import error";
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
