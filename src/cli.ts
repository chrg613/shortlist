import { readFileSync } from "node:fs";
import type { z } from "zod";
import {
  HistorySchema,
  JobsSchema,
  ProfileSchema,
  validateWithSchema,
} from "./schemas.js";
import type { HistoryEntry, Job } from "./schemas.js";
import { formatDecisionLabel, triageJobs } from "./triage.js";
import type { DecisionRow } from "./triage.js";

interface CliOptions {
  readonly profilePath: string;
  readonly jobsPath: string;
  readonly historyPath: string | null;
  readonly json: boolean;
}

class CliError extends Error {
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[] = []) {
    super(message);
    this.details = details;
  }
}

function parseArgs(argv: readonly string[]): CliOptions {
  let profilePath: string | null = null;
  let jobsPath: string | null = null;
  let historyPath: string | null = null;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--profile" || arg === "--jobs" || arg === "--history") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new CliError(`Missing value for ${arg}`);
      }
      i += 1;
      if (arg === "--profile") {
        if (profilePath !== null) {
          throw new CliError("Duplicate --profile flag");
        }
        profilePath = value;
      } else if (arg === "--jobs") {
        if (jobsPath !== null) {
          throw new CliError("Duplicate --jobs flag");
        }
        jobsPath = value;
      } else {
        if (historyPath !== null) {
          throw new CliError("Duplicate --history flag");
        }
        historyPath = value;
      }
      continue;
    }

    throw new CliError(`Unknown argument: ${arg}`);
  }

  if (profilePath === null) {
    throw new CliError("Missing required flag: --profile <path>");
  }
  if (jobsPath === null) {
    throw new CliError("Missing required flag: --jobs <path>");
  }

  return { profilePath, jobsPath, historyPath, json };
}

function getErrorCode(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
  }
  return null;
}

function loadJsonFile<T>(
  filePath: string,
  label: string,
  schema: z.ZodType<T>,
): T {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (err: unknown) {
    const code = getErrorCode(err);
    const suffix = code ? ` (${code})` : "";
    throw new CliError(`Unable to read ${label} file${suffix}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError(`Invalid JSON in ${label} file`);
  }

  const validation = validateWithSchema(schema, parsed, label);
  if (!validation.ok) {
    throw new CliError(`Validation failed for ${label}`, validation.errors);
  }
  return validation.value;
}

function sanitizeText(value: string): string {
  // Treat job text as inert data and strip ASCII control chars before terminal output.
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
}

function formatHumanOutput(
  results: readonly DecisionRow[],
  jobs: readonly Job[],
): string {
  const jobsById = new Map<string, Job>();
  for (const job of jobs) {
    jobsById.set(job.id, job);
  }

  const lines: string[] = [];
  for (const row of results) {
    const job = jobsById.get(row.id);
    const header = job
      ? `${formatDecisionLabel(row.decision)} [${row.id}] ${sanitizeText(job.employer)} - ${sanitizeText(job.title)}`
      : `${formatDecisionLabel(row.decision)} [${row.id}]`;
    lines.push(header);

    const details: string[] = [];
    if (row.reasons.length > 0) {
      details.push(`reasons=${row.reasons.join(",")}`);
    }
    if (row.duplicate_of !== null) {
      details.push(`duplicate_of=${row.duplicate_of}`);
    }
    const matchedKeys = Object.keys(row.matches);
    if (matchedKeys.length > 0) {
      const matchSummary = matchedKeys
        .map((k) => `${k}:${(row.matches[k] ?? []).join("+")}`)
        .join(",");
      details.push(`matches=${matchSummary}`);
    }
    if (row.gaps.length > 0) {
      details.push(`gaps=${row.gaps.join(",")}`);
    }
    if (row.questions.length > 0) {
      details.push(`next=${row.questions.join(",")}`);
    }
    if (details.length > 0) {
      lines.push(`  ${details.join(" | ")}`);
    }
  }
  return lines.join("\n");
}

function main(argv: readonly string[]): number {
  try {
    const options = parseArgs(argv);
    const profile = loadJsonFile(options.profilePath, "profile", ProfileSchema);
    const jobs = loadJsonFile(options.jobsPath, "jobs", JobsSchema);
    const history: readonly HistoryEntry[] =
      options.historyPath === null
        ? []
        : loadJsonFile(options.historyPath, "history", HistorySchema);

    const results = triageJobs(profile, jobs, history);
    if (options.json) {
      process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHumanOutput(results, jobs)}\n`);
    }
    return 0;
  } catch (err: unknown) {
    if (err instanceof CliError) {
      process.stderr.write(`Error: ${err.message}\n`);
      for (const detail of err.details) {
        process.stderr.write(`  - ${detail}\n`);
      }
      return 1;
    }
    process.stderr.write("Error: Unexpected failure\n");
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
