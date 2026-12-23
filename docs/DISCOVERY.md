# Discovery Layer (Sprint 3A)

Read-only company source registry and Greenhouse and Ashby public board connectors. Discovered postings are reported (and optionally saved to `data/discovery/`) without modifying the SQLite database or eligibility pipeline.

## Source Registry (`config/sources.json`)

Validated strictly with Zod (`src/discovery/registry.ts`). Rejects duplicate `companyKey`, duplicate `provider + boardToken`, invalid tokens (must be simple alphanumeric identifiers, never URLs or paths), empty names, non-HTTPS `careersUrl`, and unsupported providers.

A reviewed mapping (`mappingReviewedAt`) confirms only the public careers-to-board mapping—it does not verify individual listings or employers.

## Connector Architecture

- `src/discovery/types.ts` — Provider-independent `DiscoveryConnector` interface, normalized `DiscoveredOpportunity`, `DiscoveryResult`, structured `DiscoveryError`, and `FetchLike` injection type.
- `src/discovery/connectors/greenhouse.ts` — Fixed origin (`https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`), `redirect: "manual"` with 3xx rejection, timeout (`10s`), bounded response size (`10 MiB`), bounded transient retries (`429`, `5xx`, timeout, network) honoring `Retry-After`, and zero retries on `400`/`401`/`403`/`404`.
- `src/discovery/classify.ts` — Reporting-only title heuristic (`intern`, `internship`, `インターン`, `インターンシップ`) using English word boundaries to avoid false positives like `"international"` or `"internal"`.

## Ashby field mapping

The [public posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) uses GET at `https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`. Both connectors use the retry, size, timeout and redirect checks in `connectors/board.ts`. Only explicit `isListed: true` passes. Rejection counts include visibility exclusions.

Ashby id, title, primary location, jobUrl and HTML map directly. Secondary location names populate offices. Department and team populate departments. Metadata retains their original structure, plain text, employment type, remote and workplace flags, address and public compensation. publishedAt is the last publication time. No update time is inferred. Only HTTPS links on jobs.ashbyhq.com with the exact /board/id path can be opened manually.

## Greenhouse Field Mapping

| Discovered Field | Greenhouse Field | Notes |
|---|---|---|
| `externalPostingId` | `job.id` | Stringified; distinct from `internalJobId` |
| `internalJobId` | `job.internal_job_id` | Nullable string |
| `requisitionId` | `job.requisition_id` | Nullable string |
| `title` | `job.title` | Preserved verbatim (including Japanese) |
| `locationText` | `job.location.name` | Original text, nullable |
| `postingUrl` | `job.absolute_url` | Validated HTTP/HTTPS URL, inert |
| `descriptionHtml` | `job.content` | Inert untrusted HTML, never executed |
| `departments` / `offices` | `departments[].name` / `offices[].name` | Original names |
| `publishedAt` | `job.first_published` | Never substituted with `updated_at` |
| `updatedAt` | `job.updated_at` | Nullable string |

## CLI Commands

```sh
# Offline registry list
npm run discover -- --list

# Single source
npm run discover -- --source enterpret
npm run discover -- --source polyphony-digital
npm run discover -- --source appier

# All enabled sources (sequential, >= 1s interval)
npm run discover -- --all

# Optional JSON output and explicit save to gitignored data/discovery/
npm run discover -- --all --save
npm run --silent discover -- --all --json
```

## Adding a Reviewed Source

1. Manually verify the employer's public careers page links to an official Greenhouse or Ashby board token.
2. Add an entry to `config/sources.json` with a unique kebab-case `companyKey`, `provider`, simple `boardToken`, `officialDomain`, HTTPS `careersUrl`, `targetMarkets`, `enabled`, `mappingProvenance`, and `mappingReviewedAt`.
3. Run `npm run discover -- --list` and `npm test`.

## Limitations

- The registry covers five Greenhouse boards and two Ashby boards.
- Title classification is a preliminary reporting heuristic only; it does not extract eligibility requirements, infer compensation, or discard non-internship roles.
- Failed sources never appear as empty successful boards, and one failed company never hides another company's results.
- Discovery ingestion writes only to the separate `data/shortlist-discovery.db` database and never feeds into `data/shortlist-demo.db`.

## Persistent Discovery Ingestion (Sprint 3B.1)

### Database Isolation
- Discovery data is stored in `data/shortlist-discovery.db` (separate from `data/shortlist-demo.db` and Sprint 1/2 `opportunities`).
- Additive Drizzle migration `drizzle/0001_calm_xavin.sql` introduces 5 tables: `discovery_sources`, `discovery_runs`, `source_postings`, `posting_versions`, and `posting_observations`.

### Schema Relationships & Posting Identity
- `discovery_sources` is unique on `(provider, board_token)` and `company_key`.
- `source_postings` is unique on `(source_id, external_posting_id)` using stringified `externalPostingId`. `internal_job_id` and `requisition_id` are non-unique nullable attributes—multiple postings (e.g., different locations or titles) legitimately share an `internal_job_id` or `requisition_id`.
- `posting_versions` stores immutable snapshots per `(source_posting_id, version)` preserving original Unicode and raw HTML without cleaning.
- `posting_observations` links `(discovery_run_id, source_posting_id, posting_version_id)` with a composite foreign key `(posting_version_id, source_posting_id)` guaranteeing an observation cannot point to another posting's version.

### Versioning & Capture Idempotency
- `computePostingContentHash` hashes meaningful fields (`externalPostingId`, `internalJobId`, `requisitionId`, `postingUrl`, `title`, `locationText`, `descriptionHtml`, `departments`, `offices`, `metadata`) using canonical sorted-key JSON serialization. Transient fields (`retrievedAt`, `publishedAt`, `updatedAt`, `durationMs`) and key order are ignored.
- Compared strictly against the latest version, enabling `A -> B -> A` version history while avoiding redundant versions on unchanged re-captures.
- `discovery_runs.capture_fingerprint` deduplicates exact capture replays (`duplicate_captures_skipped`), while later captures with unchanged listings still create distinct `discovery_runs` and `posting_observations`.
- Out-of-order unseen captures (older `retrievedAt` than the latest imported run for a source) are rejected cleanly. Missing postings in later/partial/failed runs never delete or close existing postings.

### Import & Stats CLI

```sh
# Dry-run all saved exports from data/discovery/
npm run discovery:import -- --all-saved --dry-run

# Import all saved exports into data/shortlist-discovery.db
npm run discovery:import -- --all-saved

# Import a single file
npm run discovery:import -- --file data/discovery/enterpret-....json

# Inspect aggregate discovery statistics
npm run discovery:stats
```

## Deterministic Job Normalization (Sprint 3B.2)

- **Normalizer version**: `normalizer-v5` stored in `normalized_postings` (`drizzle/0002_bouncy_radioactive_man.sql`) keyed by `(posting_version_id, normalizer_version)`. Original `posting_versions` rows are never modified, and multiple normalizer versions coexist cleanly.
- **Description extraction** (`src/discovery/normalization/description.ts`): Single-pass bounded entity decoding when entity-encoded HTML tags are present, followed by `html-to-text` extraction stripping `<script>`, `<style>`, `<iframe>`, and `<noscript>` while preserving headings, lists, Japanese Unicode (`■` markers), and technical symbols (`C++`, `C#`, `.NET`, `Node.js`, `3DGS`, `<=`, `>=`).
- **Location normalization** (`src/discovery/normalization/location.ts`): Version-controlled alias dictionary over `locationText` and `offices` only (never infers physical location from company target market or title keywords). Remote roles emit `remote_requires_country_eligibility_verification` and never imply global remote eligibility.
- **Employment & role-family signals** (`employment.ts`, `role-family.ts`): Separates `employmentType`, `careerStage`, and `seniority` with English word boundaries and Japanese tokens (`インターン`, `新卒`, `アルバイト`), and records per-origin (`title`, `department`, `description`) role-family evidence without making candidate skill claims or eligibility decisions.

### Normalization CLI

```sh
npm run discovery:normalize -- --dry-run
npm run discovery:normalize
npm run discovery:normalize -- --source enterpret
npm run discovery:normalized-stats
npm run discovery:normalized-list -- --market IN --type internship
npm run discovery:normalized-list -- --market JP --type internship
npm run discovery:normalized-list -- --market JP --stage graduate
npm run discovery:normalized-list -- --export all-normalized-v5.json
```

## Unified Refresh & Dashboard (Sprint 3B.3)

`npm run discovery:refresh` orchestrates registry loading, read-only Greenhouse and Ashby fetching, saving captures to `data/discovery/`, atomic ingestion into `data/shortlist-discovery.db`, and `normalizer-v5` normalization for missing versions. V4 adds ISO country names to the location aliases and keeps explicit internship titles even when Ashby reports FullTime. The provider value is retained in evidence and a warning flags disagreement. The default discovery and matching reads use v4, then v3, then v2 per posting version. Running offline normalization adds missing v4 rows and preserves history.

```sh
# Online unified refresh (all enabled sources or a single source)
npm run discovery:refresh
npm run discovery:refresh -- --source enterpret

# Offline refresh reusing saved captures (no external HTTP requests)
npm run discovery:refresh -- --offline

# Machine-readable JSON summary
npm run discovery:refresh -- --offline --json
```

- One failed board never blocks importing and normalizing other successful sources, and missing postings never close or delete existing postings.
- External listing links in the Discovery UI (`Open original listing`) are validated against `https`, provider-specific hosts including the approved Greenhouse hostnames (`boards.greenhouse.io` / `job-boards.greenhouse.io`), registered `boardToken`, and `externalPostingId` with no credentials or unexpected ports. Invalid URLs render as inert text.

## Personalized discovery

Select **My matches** in Discovery. The separate local endpoint `GET /api/profile/matches?page=1` recomputes against the saved profile, current posting versions and application history on every request. No matches are persisted. Public discovery responses contain no candidate evidence. To reproduce the synthetic benchmark after building, run `node dist/test/synthetic-matching.js`. This opens only the discovery database read-only and measures loading, extraction and sorting without real application history.

The engine recognizes an explicit English/Japanese vocabulary and qualification headings. Original normalized excerpts accompany signals. Responsibilities, examples and company descriptions are context. Alternatives remain ambiguous. Only approved entries are used. Project and employment evidence identifies its record. GitHub signals count only via confirmed experience or separately approved project fields. Coursework alone never fills a gap. A gap means the saved profile lacks evidence.

Safety blocks take precedence, followed by existing applications, then confirmed closure or conflicts. Discovered application packs use provider, board and posting ID. Manual records can use an employer and requisition or a specific listing path. A shared careers URL is insufficient. Missing links cannot establish application status. Disappearance from a feed does not establish closure. Outside-market and senior roles go to WATCHLIST. With no matched evidence the role stays on WATCHLIST. Related evidence with mandatory gaps can yield PREPARE_FOR. Incompatible fixed commute, hours and start dates are excluded where the posting is explicit. Empty preferences permit exploratory review. Other matches with unresolved checks or general roles yield NEEDS_REVIEW. RECOMMENDED requires early-career status and a skill match beyond descriptive context. Unspecified pay and sponsorship are questions. Pay comparisons require compatible currencies and periods. Only a stated hard minimum can exclude a posting on pay.

Sort by decision (recommended, review, prepare, watchlist, skipped, applied, blocked), then descending points and local posting ID. Preparation subtracts 65. Watchlist subtracts 150 and excluded records score −300. Unknown locations with early-career evidence and worldwide remote matches require review. These points describe priority, never probability.

- First interested country +40, unspecified interest +28. Lower priorities lose 3 per position up to 15. Preferred city +5. Worldwide remote outside selected countries +24 with work rights unresolved. Internship +35 or graduate +24. Potential return offer +9. Matching cohort +8.
- Per distinct skill, use the strongest mention. Required +6, preferred +4, inferred or ambiguous +2, descriptive +1. Employment, project or confirmed GitHub evidence adds 2 per skill. Skill points cap at 30. Missing required skills subtract 5 each up to 20.
- Comparable pay meeting a preference adds 4. Below-target pay subtracts 4. Senior titles subtract 25. An unevidenced 4+ year minimum or postgraduate requirement subtracts 50 and puts the role on the watchlist. Preferred criteria alone do not trigger these gates. Years use non-overlapping calendar years with known endpoints. Programming language evidence can support programming, framework plus database or API evidence can support backend, and 3D Gaussian Splatting can support graphics and reconstruction. Review inferred evidence in the ranking explanation.

Text patterns cannot verify current availability, work rights, school equivalence or proficiency. Inspect the excerpts and source before acting.
