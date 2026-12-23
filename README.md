# Shortlist

**[Open Shortlist — Live Beta](https://shortlist-production-c6dbd16e.up.railway.app/)**

Access is currently invitation-only.

Local-first discovery, candidate review and deterministic matching with a separate offline triage CLI. Optional public integrations require explicit action.

For an invite-only hosted installation, follow [the beta deployment guide](docs/HOSTED.md). Google is the default hosted login. Keep email sign-in disabled until SMTP is tested. Use a separate Railway variable set and never upload local env files or Management API tokens. Hosted startup requires its own Supabase project and dedicated volume. Local commands remain separate.

## Career Plan

Open `/` or `/career` with normal Vite settings. Use **Edit goal** to set roles, availability, urgency and daily time. Save countries, cities, relocation and your approved evidence under **Profile**. A resume is optional. Your seven actions are editable by status and saved with your local profile. Clear profile also clears these goals and progress. The demonstration overview, legacy records and aggregate statistics are available only in the demo UI with `VITE_DEMO_MODE=true`.

The plan counts explicit skill requirements once per sampled posting. Explore uses review and preparation candidates, or early-career roles when you have no evidence. Selected goals filter by contract, market and title interests. Unknown hours need checking. Watchlist entries, exploratory employers and preparation tasks do not establish eligibility. Check the original listing and all document statements, including after editing a resume. The engine uses language patterns and can miss nuance.

Career Plan works offline. With server AI explicitly enabled, the optional Gemini button asks for confirmation before processing a restricted vocabulary from one public listing. Profile comparison stays in the browser. Suggestions are cached in memory by revision, listing requirements and model. A failed interpretation leaves the local plan unchanged. No personal AI processing is implemented.

## Commands

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build

# Without application history
npm run triage -- --profile examples/demo.json --jobs examples/jobs.json

# With application history
npm run triage -- --profile examples/demo.json --jobs examples/jobs.json --history examples/history.json

# Machine-readable JSON output
npm run --silent triage -- --profile examples/demo.json --jobs examples/jobs.json --json
npm run --silent triage -- --profile examples/demo.json --jobs examples/jobs.json --history examples/history.json --json
```

## Database Commands (Sprint 2A)

```sh
# Generate Drizzle migrations from src/db/schema.ts
npm run db:generate

# Apply migrations (defaults to separate demo DB: data/shortlist-demo.db)
npm run db:migrate
npm run db:migrate -- --db path/to/custom.db

# Seed demo DB idempotently from synthetic examples/ only
npm run db:seed:demo
npm run db:seed:demo -- --db path/to/custom.db
```

## Local API Commands (Sprint 2B)

```sh
# Start local API against demo DB on http://127.0.0.1:3001
npm run api:demo

# Start against an explicit local DB (never auto-seeds or resets)
npm run api:start -- --db path/to/shortlist.db
```

See [docs/API.md](docs/API.md) for endpoints, query filters, response envelopes, and status transition rules.

## Frontend Commands (Sprint 2C)

The React + Vite frontend lives in `web/` with isolated dependencies and proxies `/api` to `http://127.0.0.1:3001`. The sidebar includes Profile, Discovery, Overview, Opportunities (filters, pagination, details drawer, record application), Applications (tracker, timeline, status updates), and Companies (search, verification directory, exact opportunity links).

Run backend and frontend in two separate terminals:

```sh
# Terminal 1 — Backend API (demo DB)
npm run db:migrate
npm run db:seed:demo
npm run build
npm run api:demo

# Terminal 2 — Frontend dev server (http://127.0.0.1:5173)
cd web
npm ci --ignore-scripts
npm run dev
# Optional explicit demo badge:
VITE_DEMO_MODE=true npm run dev
```

Frontend verification:

```sh
cd web
npm run typecheck
npm run build
```

## Private candidate profile

With dependencies and the existing demo database installed, start from the project root in two terminals.

```sh
# Terminal 1
npm run build
DISCOVERY_DB_PATH=data/shortlist-discovery.db npm run api:demo

# Terminal 2
npm --prefix web run dev
```

Open http://127.0.0.1:5173/profile. Choose a UTF-8 TXT or text PDF (2 MiB maximum, 20 PDF pages, 100,000 characters). Alternatively choose a section and select **Add entry**. Review each suggestion and its source line, change the section or text when needed, then approve or reject. Choose market preferences and enter any compensation as an amount plus a three-letter currency code such as INR or JPY. Blank answers stay unknown. Select **Save approved profile**. Reopen Profile to edit preferences. **Clear profile** requires confirmation.

The loopback Fastify API provides GET, PUT and DELETE at `/api/profile` and POST at `/api/profile/preview`. Preview processes the selected bytes in memory. The dashboard merges new suggestions by exact section and value. Reimport can suggest previously rejected or corrected values again. Pending changes disappear on navigation. Saving checks the revision to prevent stale writes from another tab on the same server.

The single profile lives in `data/private/candidate.json`, outside both SQLite databases. It is plaintext, written atomically with owner-only permissions on Unix. Use a trusted local account and one server instance. The demo flag selects the dashboard database only. Profile data persists across demo sessions. Tests override `SHORTLIST_PROFILE_DIR` with temporary storage. No full resume file is saved. Approved entries may retain original supporting lines even after edits. Inspect them before approval. The UI omits source lines shared with rejected entries. Deletion removes the file, without erasing independent backups or the source resume.

Local unpdf and deterministic patterns extract contact details, explicit graduation dates or an inferred education range end for review and section-based entries. Multi-column PDFs, unusual headings and dates can be missed or misclassified. No OCR, automatic verification, proficiency inference or application submission. Claims remain private and self-reported after approval. Preferences are manual. The triage CLI and discovery pipeline do not consume this profile.

### Optional public GitHub enrichment

Under **Profile → Import**, enter a GitHub username or select a suggested profile link, then click **Connect GitHub**. This explicitly requests public account metadata and a page of repositories. Startup and resume import make no GitHub requests. Select repositories or enter another public `owner/repository`, then click **Analyze selected**. The local POST endpoint `/api/profile/github` uses unauthenticated GET requests to api.github.com. GitHub receives account and repository identifiers, never the candidate profile or resume.

Review source signals, choose a project or create one, and select only technologies you have used. **Link for review** preserves existing project fields. Rejecting the pending link restores the original. Approve the project and save at **Confirm** to persist the evidence privately. Return to **Import** for other results before saving. GitHub attribution covers at most ten author-filtered commits from the default branch. It cannot establish identity, individual feature ownership or proficiency.

Analysis reads metadata, language byte counts, a README and up to nine recognized root manifests (64 KiB each). It neither executes files nor follows repository links. Select up to four repositories per batch. Requests time out after eight seconds each. Results are cached in memory for five minutes. A request limit may yield partial evidence and a retry time. Only the reviewed summary, source references, timestamps and sampled commit identifiers and dates are retained with the project.

## Browser Integration Tests (Sprint 2C.4)

Playwright (Chromium only) runs against an isolated temporary SQLite database and dedicated ports (`3101` API, `5273` Vite) without touching `data/shortlist-demo.db`:

```sh
# Install Chromium browser once if not present
npx playwright install chromium

# Headless E2E tests
npm run test:e2e

# Headed E2E tests
npm run test:e2e:headed

# Capture desktop (1440x900) and mobile (390x844) screenshots to artifacts/screenshots/
npm run test:e2e:screenshots

# Run backend typecheck, tests, frontend typecheck, build, and E2E tests
npm run check:all
```

See [docs/TECHNICAL_DEBT.md](docs/TECHNICAL_DEBT.md) for the architectural review and dependency audit summary.

## Personalized discovery

With the discovery database enabled, save approved profile entries and open **Discovery → My matches**. Expand **Why this ranking?** for supporting records, employer excerpts and unresolved questions. Pay preferences are targets unless marked as hard minimums. See [matching rules and offline benchmark](docs/DISCOVERY.md#personalized-discovery).

## Discovery Commands (Sprint 3A & 3B.3)

Read-only Greenhouse and Ashby discovery across seven employers using the reviewed source registry in `config/sources.json` (never writes to `data/shortlist-demo.db` or submits applications):

```sh
npm run discover -- --list
npm run discover -- --source enterpret
npm run discover -- --all --save

# Unified refresh (fetch -> save -> import -> normalize new versions)
npm run discovery:refresh
npm run discovery:refresh -- --source enterpret

# Offline refresh from saved data/discovery/ captures (no external HTTP)
npm run discovery:refresh -- --offline

# Start API + frontend with read-only discovery data enabled
DISCOVERY_DB_PATH=data/shortlist-discovery.db npm run api:demo
npm run web:dev
```

See [docs/DISCOVERY.md](docs/DISCOVERY.md) for field mapping, reliability safeguards, and limitations.

## Architecture

- `src/schemas.ts` — Zod runtime validation schemas, inferred TypeScript types, and sanitized field-path error formatting (never echoes raw record values).
- `src/triage.ts` — Pure decision engine with exhaustive `Decision` union, risk/source precedence, employer+requisition deduplication, optional history matching, eligibility vs. preference exclusions, and deterministic ranking.
- `src/cli.ts` — Argument parsing, UTF-8 JSON loading, fail-closed error handling, and concise terminal or `--json` output.
- `src/db/schema.ts` — Drizzle SQLite schema (`companies`, `opportunities`, `job_snapshots`, `evaluations`, `applications`, `application_events`) with foreign keys, `CHECK` constraints, unique identities, and indexes.
- `src/db/client.ts` — `better-sqlite3` connection wrapper enabling `foreign_keys = ON`, `busy_timeout`, WAL mode for file DBs, and Drizzle migration runner.
- `src/db/hash.ts` — Sprint 1 identity normalization (`trim().toLowerCase()`), canonical key-sorted JSON serialization, and SHA-256 snapshot hashing excluding transient ingestion metadata (timestamps, URLs, lifecycle status, batch row `id`).
- `src/db/repositories/` — Typed, atomic repository operations for companies, versioned opportunity snapshots, evaluations (no raw profile/resume stored), and single-user applications with append-only events.
- `src/db/migrate.ts`, `src/db/seed-demo.ts` — Standalone migration and idempotent demo seeding CLIs.
- `drizzle/` — Generated SQLite migration files.

## Database Design Decisions

- Preserves Sprint 1 identity rules: normalized `employer` and `requisition` (`trim().toLowerCase()`), unique per company and `(company_id, normalized_requisition)`.
- Compares snapshot hashes strictly against the **latest** version so identical re-imports add no snapshot while A→B→A creates versions 1, 2, and 3.
- Stores only validated normalized job payloads, opaque `profile_version` identifiers, and non-sensitive notes—never raw personal profiles or resumes.
- Enforces single-user uniqueness (`applications.opportunity_id`) and keeps `application_events` append-only.
- Uses `better-sqlite3@12` for Node 20 compatibility (`better-sqlite3@13` requires Node ≥ 22).
- Demo seeding uses a separate database (`data/shortlist-demo.db`, ignored by Git) and never reads `../personal`.

## Decision Order

1. `BLOCK` on `risk: "fee"` or `"sensitive_request"` (never suppresses later rows; no evidence attached).
2. `REVIEW` on `source: "conflict"` or `"unverified"` (never suppresses later official rows; no evidence attached).
3. `DUPLICATE` on repeated trimmed case-insensitive `employer + requisition` among remaining official rows (points to first ID; no evidence attached).
4. `ALREADY_APPLIED` if matching a `status: "submitted"` history record by normalized `employer + requisition` (no evidence attached).
5. `SKIP` for eligibility failures (`eligibility_*`) or preference exclusions (`preference_*`). `REVIEW` for unknown year, unknown/omitted required facts, unpaid internships, or unknown India stipend when a minimum is configured.
6. `SHORTLIST` ordered by explicit PPO first, then descending distinct matched skill count, then input order. Other decisions retain input order after the shortlist.

## Policy Limitations

- Operates only on pre-normalized JSON inputs; no free-text scam detection, resume parsing, or posting ingestion.
- A `risk: "none"` or `source: "official"` field is an input assertion, not real verification.
- Exact normalized tag matching only (no fuzzy skill matching).
- Titles alone never establish duplicate or application identity; programs without a requisition require a stable program key.
- Full-time CTC (`target_india_ctc_inr`) and currency conversion are never applied to internship stipends.
- Does not write output files, log profiles, or print history contents.

## Country preferences and optional analysis

In Profile → Preferences, search by English country name or ISO alpha-2 code. Add, remove and reorder countries. Each has independent authorization, sponsorship, relocation, cities, monthly stipend and annual pay settings. Review warnings before saving. Currency checks cover common markets only. No foreign exchange rates are assumed. Remote eligibility always needs verification.

Legacy and structured profiles load directly with their existing country keys and values. New profiles start empty. Only an explicit save writes preferences. No database reset is needed. To populate new country recognition on older postings locally, run `npm run build` and `npm run discovery:normalize`. Older rows remain readable. GitHub confirmations can be changed on the project card and require renewed approval. For older imports without field provenance, check project technologies separately when withdrawing confirmation.

### Server configuration

Use Node 20.12 or newer with the built-in dotenv parser. From the repository root, the npm commands for api:start, api:demo, benchmark:offline and benchmark:live automatically load the allowlisted settings from `.env`. Exported process values take precedence, including empty values. Explicit database arguments take precedence over environment paths. See [.env.example](.env.example) for the complete list. If setting up a fresh checkout without a local file, use `(umask 077 && set -C && cat .env.example > .env)` once.

Keep secrets in the owner-only root `.env`. Never put keys in the example, a VITE_ variable, a command argument, a screenshot or a bug report. The frontend has no automatic environment injection. Interactive AI is disabled by default. Keep `SHORTLIST_AI_ENABLED=false` for the benchmark. Restart the API after any intentional change to application settings.

If explicitly enabled later, Discovery → My matches → Why this ranking? offers optional analysis of a single public job title and description. Common contact strings and URLs are stripped on a best-effort basis. Source checks cannot guarantee correct interpretation. Ranking, safety, approvals and applications remain independent. Candidate profiles and resumes remain local.

The server-only Google GenAI SDK uses shared validated public results in data/analysis/job-analysis.sqlite keyed by content, provider, model, schema and prompt. UTC daily reservations in the same file cover both application and live benchmark requests. Defaults are 10 requests and 80,000 reserved tokens per day. The maximum configurable ceilings are 30 and 300,000. Each attempt reserves input bytes plus schema, prompt, overhead and 2,048 output tokens. Reservations are estimates. Application defaults are one concurrent request, 15 seconds per attempt and one transient retry with jitter and Retry-After handling.

### First controlled Gemini benchmark

1. In the project root, edit the **local** `.env`. Paste your key immediately after `GEMINI_API_KEY=`. Save and close the file. Leave the model at `gemini-3.1-flash-lite`. If your shell already exports a different key, run `unset GEMINI_API_KEY` before starting the benchmark.
2. Run `npm run ai:check` for one synthetic structured request with no retry. Only after `ok: true`, run `npm run benchmark:live` from the project root. No running API or browser is required. Each command explicitly opts into paid requests independently of the application toggle.
3. Review the JSON results. The command sends only seven fixed synthetic job examples and three synthetic candidate examples. There are at most ten HTTP attempts per invocation, one at a time, zero retries, no redirects and no cached answers. Some errors such as invalid credentials or rate limiting stop further calls. The shared daily allowance can stop a run early. The hard cap is on requests, not dollars. An optional SHORTLIST_ESTIMATE_USD_PER_MILLION is a blended estimate only.

`npm run benchmark:offline` uses an in-memory mock and no API calls. Both commands report total time, attempts, HTTP calls and responses, failed attempts, skipped examples, fallbacks, rejected claims and reported token usage. Missing metering leaves cost unknown. Total tokens may include additional provider processing. A run with fallbacks exits nonzero after reporting results.

Precision and recall compare exact category, strength and phrase labels. **deterministic** covers every fixture. **pairedDeterministic**, **providerOnly** and **assisted** use only successful validated responses. The assisted score combines those suggestions with local facts. Valid empty extractions count as misses. Failed and fully rejected responses never earn AI credit. With no successes, AI scores are null. Mock results exercise the harness and cannot establish Gemini quality.

## Opportunity Hunter

Open [Explore Companies](http://127.0.0.1:5173/explore) with the local API and Vite running. No Gemini, job database or paid search service is required. The original Companies page still groups tracked opportunities. [Read the synthetic evaluation and source directory](docs/HUNTER-REPORT.md).

- Review approved project, work, coursework and skill evidence in Profile. The matching vocabulary and the transferable paths in `src/hunter/rank.ts` suggest industries and search directions. These phrases stay local. Direct project and employment evidence has greater weight than coursework or declarations. Confirmed GitHub skills count as self-reported project work. A domain connection is an inference, never proof of proficiency.
- Worth approaching requires relevant work or an adjacent direction supported by market and project or hiring evidence. Ranking also considers official channel availability, freshness, market priorities, reported work rights and early-career relevance. A senior role contributes less than a current local internship. A displayed country can reflect an office or historical presence. Verify actual location, work rights, eligibility and timing with the employer.
- Actively hiring requires an official hiring announcement or vacancy observed within 14 days, before its expiry, at a verified company reviewed within 90 days. Intern programs, product news, open-source activity, funding and expansion alone stay exploratory. Check the dated evidence. Missing vacancy data remains unknown. No automatic refresh or probability estimates.
- Prepare approach opens a local working copy. Edit the full brief at the bottom and select Save brief. The generated reference above it can change with the profile. Unsaved edits disappear on close. Saving, dismissing or restoring a lead preserves its draft. Nothing is sent. Check the official contact policy before sharing anything.

### Directory maintenance

The curated public snapshot in `config/companies.json` is independent of job feeds. The API computes rankings on demand. Private lead state and drafts live in a separate plaintext SQLite file `leads.sqlite` in the local profile directory. Its table is created on first write. Clearing the profile also deletes lead rows. Existing posting and application databases need no migration. Use a trusted local account and one API instance.

Run `npm run build` before the following optional imports from the project root.

```sh
npm run companies:import -- curated reviewed-companies.json
npm run companies:import -- github public-orgs.json 2026-12-22T10:00:00Z
npm run companies:import -- search geospatial
```

Use a JSON array matching the reviewed records for curated imports. Supply actual UTC observation dates and short factual paraphrases. Keep the domain, careers link and official claims on the verified site. Only mark a company verified after manual domain and source review. The importer checks syntax and domain consistency. It cannot independently authenticate a curator. A newer reviewed record for the same name and domain can replace the visible snapshot. Other duplicate names or conflicting domains fail validation. Imports are written atomically to `data/hunter/companies.json`. Reload Explore after importing.

The github mode accepts an array of public GitHub organization API records and their actual observation time. The search mode explicitly contacts the [GitHub REST API](https://docs.github.com/en/rest/orgs/orgs) using one fixed topic from mapping, geospatial, graphics, vision, developer-tools, infrastructure, robotics or backend. It searches up to five organization names, then retrieves public organization metadata sequentially with bounded responses, timeouts and rate-limit handling. No authentication, profile inputs, private repository access or automatic link following. Use only where permitted, respect retry guidance and do not schedule repeated searches. Organizations without usable HTTPS sites are skipped during search. Results are unverified and may include communities. Check All companies before curating them. The [YC directory](https://www.ycombinator.com/companies/industry/developer-tools) and engineering blogs are manual research sources. No crawler or bulk mirror is included.

## Application preparation

Use **Prepare Application** in a Discovery detail or My matches card, or open a company brief in Explore Companies for exploratory outreach. Open **Base resume** in Profile or Applications for a general version. The top of Applications holds private packs and outside records. The separate dashboard below keeps its existing database and workflow.

1. Save approved profile entries. Preparation takes a snapshot of approved evidence and the opportunity. Review missing information and the eligibility notes. Work authorization, sponsorship declarations and consent start blank. Country compensation targets keep their units and currency.
2. Choose projects and skills, reorder them using Up, and select experience bullets. Apply selection rebuilds the resume editor from evidence. Compare with the saved general version for the same profile revision, or with the untailored generated text. Other documents remain independently editable. Review them again if you change the resume.
3. Edit drafts and add employer questions. Use in future drafts explicitly stores a reusable correction for a supported question. Clear it by emptying its field and choosing Clear reusable answer. Custom and legal answers stay in the pack. Existing drafts keep their answers. Check the approved evidence panel before sharing user edits.
4. Save version before navigating away. History opens past versions read-only. Regenerating a draft uses the latest approved profile and preserves saved versions. Manual text is never promoted to approved profile evidence. Review and track requires the checklist to mark a draft ready. A safety or eligibility block prevents readiness. Readiness does not establish eligibility.
5. Download or copy the reviewed documents. No information is filled or sent. Explicitly record an external submission or previous contact only after it happened. Record an outside application supports a past date, or leave the date blank to start a draft. Include the canonical listing URL or requisition when known. The tracker reuses provider, board and posting identity, exact listing paths or employer and requisition. A manual entry without identifiers uses exact normalized employer, role and location. Similar names alone cannot reliably identify cross-source duplicates.

The private preparation SQLite file lives under the profile directory, separate from the shared directory, discovery database and dashboard applications. Versions, reusable answers and private history are local plaintext. Clearing the profile also clears these rows. Files you downloaded remain outside the app. Ownership is scoped to the local user. Do not deploy this server to multiple students until authentication and isolation are implemented.

PDF export needs the existing Playwright dependency and installed Chromium browser on the API host. It runs a single offline print operation with scripts disabled and text escaped. The preview approximates the document, while final pagination depends on the available fonts. Longer resumes flow to additional pages. The server streams PDFs directly without publishing files. For an isolated example with the existing public discovery database, run `npm run build` then `node dist/test/pack-samples.js`. This writes synthetic examples to the ignored output/pdf directory and verifies text extraction. No Gemini setup is needed.
