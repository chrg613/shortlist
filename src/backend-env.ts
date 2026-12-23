import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Only the API and benchmark npm commands preload this module.
const names = [
  "SHORTLIST_MODE","SHORTLIST_EMAIL_ENABLED","SUPABASE_DB_CA_BASE64","SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","DATABASE_URL","APP_ORIGIN",
  "HOSTED_DISCOVERY_PATH","DISCOVERY_UTC","BETA_REPOSITORY","BETA_ISSUES","BETA_AI_REQUESTS","BETA_AI_TOKENS",
  "PORT", "DISCOVERY_DB_PATH", "SHORTLIST_PROFILE_DIR", "SHORTLIST_AI_ENABLED", "SHORTLIST_CAREER_AI_ENABLED",
  "SHORTLIST_GEMINI_MODEL", "GEMINI_API_KEY", "SHORTLIST_AI_DAILY_REQUESTS",
  "SHORTLIST_AI_DAILY_TOKENS", "SHORTLIST_AI_CONCURRENCY", "SHORTLIST_AI_TIMEOUT_MS",
  "SHORTLIST_AI_RETRIES", "SHORTLIST_ESTIMATE_USD_PER_MILLION",
];
try {
  const values = parseEnv(readFileSync(".env","utf8"));
  for (const name of names) {
    const value = values[name];
    if (process.env[name] === undefined && value !== undefined) {
      process.env[name] = value;
      if(["GEMINI_API_KEY","SHORTLIST_GEMINI_MODEL"].includes(name))process.env["SHORTLIST_SOURCE_"+name]=".env";
    }
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
    console.error("Cannot load backend configuration. Check .env permissions and format.");
    process.exit(1);
  }
}
