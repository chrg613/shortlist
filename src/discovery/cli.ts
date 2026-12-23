import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInternshipLikeTitle } from "./classify.js";
import { AshbyConnector } from "./connectors/ashby.js";
import { GreenhouseConnector } from "./connectors/greenhouse.js";
import { DEFAULT_SOURCES_PATH, loadSourceRegistry } from "./registry.js";
import type { SourceEntry } from "./registry.js";
import type { DiscoveryConnector, DiscoveryResult } from "./types.js";

export const DEFAULT_DISCOVERY_OUTPUT_DIR = "data/discovery";
export const MIN_BOARD_INTERVAL_MS = 1_000;

interface CliOptions {
  readonly mode: "list" | "source" | "all";
  readonly sourceKey: string | null;
  readonly json: boolean;
  readonly save: boolean;
  readonly sourcesPath: string;
}

function parseArgs(argv: readonly string[]): CliOptions {
  let list = false;
  let all = false;
  let sourceKey: string | null = null;
  let json = false;
  let save = false;
  let sourcesPath = DEFAULT_SOURCES_PATH;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--list") {
      list = true;
    } else if (arg === "--all") {
      all = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--save") {
      save = true;
    } else if (arg === "--source") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Missing value for --source");
      }
      sourceKey = value;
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

  const modeCount = Number(list) + Number(all) + Number(sourceKey !== null);
  if (modeCount !== 1) {
    throw new Error("Specify exactly one of --list, --source <key>, or --all");
  }

  const mode = list ? "list" : all ? "all" : "source";
  return { mode, sourceKey, json, save, sourcesPath };
}

function safeTimestampForFilename(isoTimestamp: string): string {
  return isoTimestamp.replace(/[:.]/g, "-");
}

function buildSafeFilename(companyKey: string, retrievedAt: string): string {
  const safeKey = companyKey.replace(/[^a-z0-9-]/g, "");
  if (safeKey.length === 0) {
    throw new Error("Invalid company key for output filename");
  }
  return `${safeKey}-${safeTimestampForFilename(retrievedAt)}.json`;
}

export function saveDiscoveryResult(
  result: DiscoveryResult,
  outputDir: string = DEFAULT_DISCOVERY_OUTPUT_DIR,
): string {
  const dir = resolve(outputDir);
  mkdirSync(dir, { recursive: true });
  const filename = buildSafeFilename(result.companyKey, result.retrievedAt);
  const fullPath = join(dir, filename);
  // Write only public discovery output; never headers, cookies, credentials, or personal data.
  writeFileSync(fullPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return join(outputDir, filename);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export async function runDiscovery(
  sources: readonly SourceEntry[],
  connector: DiscoveryConnector | undefined,
  sleepFn: (ms: number) => Promise<void> = defaultSleep,
  intervalMs: number = MIN_BOARD_INTERVAL_MS,
): Promise<DiscoveryResult[]> {
  const results: DiscoveryResult[] = [];

  for (let i = 0; i < sources.length; i += 1) {
    const source = sources[i];
    if (!source) continue;
    if (i > 0 && intervalMs > 0) {
      await sleepFn(intervalMs);
    }
    const result = await (connector ?? (source.provider === "ashby" ? new AshbyConnector() : new GreenhouseConnector())).listOpportunities({
      companyKey: source.companyKey,
      displayName: source.displayName,
      provider: source.provider,
      boardToken: source.boardToken,
    });
    results.push(result);
  }

  return results;
}

function summarizeResult(result: DiscoveryResult) {
  if (!result.ok) {
    return {
      companyKey: result.companyKey,
      displayName: result.displayName,
      provider: result.provider,
      boardToken: result.boardToken,
      ok: false as const,
      durationMs: result.durationMs,
      retrievedAt: result.retrievedAt,
      error: result.error,
    };
  }

  const internshipLike = result.opportunities
    .filter((opp) => isInternshipLikeTitle(opp.title))
    .map((opp) => ({
      externalPostingId: opp.externalPostingId,
      title: opp.title,
      locationText: opp.locationText,
      postingUrl: opp.postingUrl,
    }));

  const examples = result.opportunities.slice(0, 5).map((opp) => ({
    title: opp.title,
    locationText: opp.locationText,
  }));

  return {
    companyKey: result.companyKey,
    displayName: result.displayName,
    provider: result.provider,
    boardToken: result.boardToken,
    ok: true as const,
    durationMs: result.durationMs,
    retrievedAt: result.retrievedAt,
    totalReturned: result.totalReturned,
    validCount: result.validCount,
    rejectedCount: result.rejectedCount,
    internshipLikeCount: internshipLike.length,
    internshipLike,
    examples,
  };
}

function formatHumanSummary(
  results: readonly DiscoveryResult[],
  savedPaths: ReadonlyMap<string, string>,
): string {
  const lines: string[] = [];

  for (const result of results) {
    const summary = summarizeResult(result);
    if (!summary.ok) {
      lines.push(
        `FAIL  ${summary.displayName} (${summary.provider}/${summary.boardToken}) — ${summary.durationMs}ms`,
      );
      lines.push(
        `  error: ${summary.error.code}${summary.error.statusCode !== null ? ` (HTTP ${summary.error.statusCode})` : ""} — ${summary.error.message}`,
      );
    } else {
      lines.push(
        `OK    ${summary.displayName} (${summary.provider}/${summary.boardToken}) — ${summary.durationMs}ms`,
      );
      lines.push(
        `  total=${summary.totalReturned} valid=${summary.validCount} rejected=${summary.rejectedCount} internship_like=${summary.internshipLikeCount}`,
      );
      if (summary.examples.length > 0) {
        lines.push("  examples:");
        for (const ex of summary.examples) {
          lines.push(`    - ${ex.title} [${ex.locationText ?? "No location"}]`);
        }
      }
      if (summary.internshipLike.length > 0) {
        lines.push("  internship-like titles (preliminary heuristic only):");
        for (const item of summary.internshipLike) {
          lines.push(
            `    - ${item.title} [${item.locationText ?? "No location"}] ${item.postingUrl ?? ""}`.trimEnd(),
          );
        }
      }
    }

    const savedPath = savedPaths.get(result.companyKey);
    if (savedPath) {
      lines.push(`  saved: ${savedPath}`);
    }
  }

  return lines.join("\n");
}

function formatSourceList(sources: readonly SourceEntry[]): string {
  const lines: string[] = [];
  for (const source of sources) {
    lines.push(
      `${source.companyKey} — ${source.displayName} | ${source.provider}/${source.boardToken} | markets=${source.targetMarkets.join(",")} | enabled=${String(source.enabled)} | reviewed=${source.mappingReviewedAt}`,
    );
  }
  return lines.join("\n");
}

async function main(argv: readonly string[]): Promise<number> {
  try {
    const options = parseArgs(argv);
    const registry = loadSourceRegistry(options.sourcesPath);

    if (options.mode === "list") {
      if (options.json) {
        process.stdout.write(`${JSON.stringify(registry, null, 2)}\n`);
      } else {
        process.stdout.write(`${formatSourceList(registry)}\n`);
      }
      return 0;
    }

    let targets: SourceEntry[];
    if (options.mode === "source") {
      const match = registry.find(
        (entry) => entry.companyKey === options.sourceKey,
      );
      if (!match) {
        throw new Error(`Unknown source key: ${String(options.sourceKey)}`);
      }
      targets = [match];
    } else {
      targets = registry.filter((entry) => entry.enabled);
    }

    const results = await runDiscovery(targets, undefined);

    const savedPaths = new Map<string, string>();
    if (options.save) {
      for (const result of results) {
        const savedPath = saveDiscoveryResult(result);
        savedPaths.set(result.companyKey, savedPath);
      }
    }

    if (options.json) {
      const payload = {
        results: results.map((result) => ({
          ...summarizeResult(result),
          savedPath: savedPaths.get(result.companyKey) ?? null,
        })),
      };
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHumanSummary(results, savedPaths)}\n`);
    }

    const anyFailed = results.some((r) => !r.ok);
    return anyFailed && results.length === 1 ? 1 : 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Discovery error";
    process.stderr.write(`Error: ${message}\n`);
    return 1;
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
