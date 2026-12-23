import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DEMO_DB_PATH,
  openDatabase,
  openReadonlyDatabase,
} from "../db/client.js";
import type { DatabaseConnection } from "../db/client.js";
import { buildApp } from "./app.js";

const BIND_HOST = "127.0.0.1";
const DEFAULT_PORT = 3001;

interface ServerConfig {
  readonly dbPath: string;
  readonly discoveryDbPath: string | null;
  readonly port: number;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim().length === 0) {
    return DEFAULT_PORT;
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
}

function parseArgs(argv: readonly string[]): ServerConfig {
  let dbPath: string | null = null;
  let discoveryDbPath: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--demo") {
      dbPath = DEFAULT_DEMO_DB_PATH;
    } else if (arg === "--db") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Missing value for --db");
      }
      dbPath = value;
      i += 1;
    } else if (arg === "--discovery-db") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Missing value for --discovery-db");
      }
      discoveryDbPath = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }

  if (dbPath === null) {
    throw new Error("Specify --demo or --db <path>");
  }

  const envDiscoveryPath = process.env.DISCOVERY_DB_PATH?.trim();
  const effectiveDiscoveryPath =
    discoveryDbPath ??
    (envDiscoveryPath && envDiscoveryPath.length > 0 ? envDiscoveryPath : null);

  return {
    dbPath,
    discoveryDbPath: effectiveDiscoveryPath,
    port: parsePort(process.env.PORT),
  };
}

async function main(argv: readonly string[]): Promise<void> {
  if(process.env.SHORTLIST_MODE==="hosted"){
    const {startHosted}=await import("../hosted/server.js");
    return startHosted();
  }
  if(process.env.NODE_ENV==="production"||(process.env.SHORTLIST_MODE&&process.env.SHORTLIST_MODE!=="local"))throw Error("Hosted mode required");
  const config = parseArgs(argv);
  const resolvedDbPath = resolve(config.dbPath);
  if (!existsSync(resolvedDbPath)) {
    throw new Error(
      "Database file does not exist. Run migrations explicitly before starting the API.",
    );
  }

  // Never automatically seed, migrate, or reset an existing database on startup.
  const conn = openDatabase(resolvedDbPath);
  let discoveryConn: DatabaseConnection | null = null;
  if (config.discoveryDbPath !== null) {
    const resolvedDiscoveryPath = resolve(config.discoveryDbPath);
    if (existsSync(resolvedDiscoveryPath)) {
      discoveryConn = openReadonlyDatabase(resolvedDiscoveryPath);
    }
  }
  const app = buildApp({ db: conn, discoveryDb: discoveryConn,
    profileDirectory: process.env.SHORTLIST_PROFILE_DIR || "data/private" });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stdout.write(`Shutting down (${signal})...\n`);
    try {
      await app.close();
    } finally {
      conn.close();
      discoveryConn?.close();
    }
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  try {
    await app.listen({ host: BIND_HOST, port: config.port });
    process.stdout.write(
      `Shortlist API listening on http://${BIND_HOST}:${config.port}\n`,
    );
  } catch (err) {
    await app.close();
    conn.close();
    discoveryConn?.close();
    throw err;
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint) {
  main(process.argv.slice(2)).catch(() => {
    process.stderr.write("Failed to start API. Check the port, arguments and database configuration.\n");
    process.exit(1);
  });
}
