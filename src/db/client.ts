import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";

export type ShortlistDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseConnection {
  readonly sqlite: Database.Database;
  readonly db: ShortlistDatabase;
  readonly filePath: string;
  close(): void;
}

export const DEFAULT_DEMO_DB_PATH = "data/shortlist-demo.db";
export const DEFAULT_DISCOVERY_DB_PATH = "data/shortlist-discovery.db";

// Compiled location: dist/src/db/client.js -> ../../../drizzle
export const DEFAULT_MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);

export function openDatabase(filePath: string): DatabaseConnection {
  const isMemory = filePath === ":memory:";
  const targetPath = isMemory ? ":memory:" : resolve(filePath);

  if (!isMemory) {
    mkdirSync(dirname(targetPath), { recursive: true });
  }

  const sqlite = new Database(targetPath);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  if (!isMemory) {
    sqlite.pragma("journal_mode = WAL");
  }

  const db = drizzle(sqlite, { schema });

  return {
    sqlite,
    db,
    filePath: targetPath,
    close(): void {
      sqlite.close();
    },
  };
}

export function openReadonlyDatabase(filePath: string): DatabaseConnection {
  const targetPath = resolve(filePath);
  const sqlite = new Database(targetPath, { readonly: true, fileMustExist: true });
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });

  return {
    sqlite,
    db,
    filePath: targetPath,
    close(): void {
      sqlite.close();
    },
  };
}

export function runMigrations(
  db: ShortlistDatabase,
  migrationsFolder: string = DEFAULT_MIGRATIONS_FOLDER,
): void {
  migrate(db, { migrationsFolder });
}
