import { fileURLToPath } from "node:url";
import { DEFAULT_DEMO_DB_PATH, openDatabase, runMigrations } from "./client.js";

function parseDbPath(argv: readonly string[]): string {
  let dbPath = DEFAULT_DEMO_DB_PATH;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Missing value for --db");
      }
      dbPath = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }
  return dbPath;
}

function main(argv: readonly string[]): number {
  let conn: ReturnType<typeof openDatabase> | null = null;
  try {
    const dbPath = parseDbPath(argv);
    conn = openDatabase(dbPath);
    runMigrations(conn.db);
    process.stdout.write(`Migrations applied to ${conn.filePath}\n`);
    return 0;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected error";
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
