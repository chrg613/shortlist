# Shortlist Local REST API (Sprint 2B)

Local-only JSON API bound exclusively to `127.0.0.1` (default port `3001`, configurable via `PORT`). No authentication, no wildcard CORS, no external network calls, and no employer submissions. Application endpoints are strictly for **local record keeping**.

## Local Startup Commands

```sh
# Ensure DB is migrated (and optionally seeded for demo)
npm run db:migrate
npm run db:seed:demo

# Start against demo database (data/shortlist-demo.db)
npm run api:demo

# Start against an explicit local database (never auto-seeds or resets)
npm run api:start -- --db path/to/shortlist.db

# Start with read-only discovery database enabled (for /api/discovery/*)
DISCOVERY_DB_PATH=data/shortlist-discovery.db npm run api:demo
# or:
npm run api:start -- --db data/shortlist-demo.db --discovery-db data/shortlist-discovery.db

# Override port
PORT=3010 npm run api:demo
```

## Response Envelopes

- Single resource: `{ "data": { ... } }`
- Paginated collection: `{ "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 0, "totalPages": 0 } }`
- Error: `{ "error": { "code": "NOT_FOUND", "message": "Opportunity not found" } }` (optional `details` array on validation failures; never leaks raw input, SQL, stack traces, or paths).

Status codes used: `200`, `201`, `400`, `404`, `409`, `500`.

## Safety Controls

- Binds strictly to `127.0.0.1`.
- Validates `Host` header (`127.0.0.1`, `localhost`, `[::1]`).
- Rejects foreign `Origin` headers on write requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- Requires `Content-Type: application/json` on write requests.
- Rejects unknown query parameters and unknown JSON body keys.
- Disables request body logging; never exposes raw personal profiles or resumes.

## Endpoints

### `GET /api/health`
Returns service and database health.

```json
{ "data": { "status": "ok", "database": "ok" } }
```

### `GET /api/overview`
Non-duplicated counts across unique opportunities using each opportunity's **latest snapshot** and **latest evaluation** for that snapshot. Applied opportunities are counted under `alreadyAppliedOpportunities` and excluded from `shortlistedOpportunities` (unless `BLOCK`, which always remains `blockedOpportunities`). Unevaluated current snapshots are counted under `unevaluatedOpportunities`.

```json
{
  "data": {
    "totalCompanies": 9,
    "totalOpportunities": 10,
    "activeOpportunities": 0,
    "shortlistedOpportunities": 2,
    "reviewOpportunities": 3,
    "blockedOpportunities": 2,
    "skippedOpportunities": 2,
    "duplicateOpportunities": 0,
    "alreadyAppliedOpportunities": 1,
    "unevaluatedOpportunities": 0,
    "totalApplications": 1,
    "applicationsByStatus": {
      "submitted": 1,
      "assessment": 0,
      "interview": 0,
      "rejected": 0,
      "offer": 0,
      "withdrawn": 0
    }
  }
}
```

### `GET /api/companies`
Paginated companies with `opportunityCount`.

Query parameters: `page` (default `1`), `pageSize` (default `20`, max `100`), `search` (case-insensitive substring match against company name or official domain; wildcards escaped).

### `GET /api/opportunities`
Paginated opportunities with SQL-level filtering and deterministic sorting.

Query parameters:
- `page` (default `1`)
- `pageSize` (default `20`, max `100`)
- `companyId` (exact positive integer company ID filter)
- `search` (case-insensitive substring match against employer or title; wildcards escaped)
- `market` (case-insensitive exact match, e.g. `IN`, `JP`)
- `decision` (`SHORTLIST`, `REVIEW`, `BLOCK`, `DUPLICATE`, `SKIP`, `ALREADY_APPLIED`, `UNEVALUATED`) — filters by effective decision (`SHORTLIST` excludes applied and explicitly closed opportunities)
- `lifecycleStatus` (`active`, `closed`, `unknown`)
- `ppo` (`explicit`, `unknown`, `no`)
- `sort` (`decision_asc` default, `id_asc`, `id_desc`, `last_seen_desc`, `last_seen_asc`, `employer_asc`, `title_asc`)

Each opportunity item also includes `reasons` and `questions` from the latest evaluation for the current snapshot.

### `GET /api/opportunities/:id`
Returns `{ data: { company, opportunity, latestSnapshot, latestEvaluation, effectiveDecision, application } }`. `latestEvaluation` is `null` if the latest snapshot has not been evaluated.

### `GET /api/opportunities/:id/snapshots`
Returns all snapshot versions for the opportunity, newest first (`version DESC`).

### `GET /api/opportunities/:id/evaluations`
Returns all evaluations across all snapshots for the opportunity, newest first, including `snapshotVersion`, `snapshotContentHash`, and `isCurrentSnapshot`.

### `GET /api/applications`
Paginated applications with `employer`, `requisition`, `jobTitle`, `status`, and `submittedAt`.

Query parameters: `page` (default `1`), `pageSize` (default `20`, max `100`), `status` (`submitted`, `assessment`, `interview`, `rejected`, `offer`, `withdrawn`).

### `GET /api/applications/:id`
Returns application detail, `allowedNextStatuses`, and chronological `events` timeline (`occurredAt ASC, id ASC`).

### `POST /api/applications`
Manually records an existing local application against a known opportunity. Rejects duplicates with `409 DUPLICATE_APPLICATION`.

Request body:
```json
{
  "opportunityId": 1,
  "status": "submitted",
  "submittedAt": "2026-12-20T05:00:00.000Z",
  "occurredAt": "2026-12-20T05:00:00.000Z",
  "note": "Manual local record"
}
```
Only `opportunityId` is required (`status` defaults to `"submitted"`).

Response: `201 Created` with `{ "data": { ...applicationDetail } }`.

### `POST /api/applications/:id/events`
Atomically appends a status change event and updates `applications.status`. Invalid transitions return `409 INVALID_STATUS_TRANSITION` with zero partial writes.

Request body:
```json
{
  "status": "interview",
  "occurredAt": "2026-12-21T09:00:00.000Z",
  "note": "Technical screen scheduled"
}
```

Response: `201 Created` with `{ "data": { "application": { ... }, "event": { ... } } }`.

## Application Status Transition Rules

| Current Status | Allowed Next Statuses |
|---|---|
| `submitted` | `assessment`, `interview`, `offer`, `rejected`, `withdrawn` |
| `assessment` | `interview`, `offer`, `rejected`, `withdrawn` |
| `interview` | `interview`, `offer`, `rejected`, `withdrawn` |
| `offer` | `rejected`, `withdrawn` |
| `rejected` | *(terminal)* |
| `withdrawn` | *(terminal)* |

Skipping intermediate stages (e.g. `submitted` → `interview` or `offer`) and recording multiple `interview` rounds are allowed. Backward transitions and transitions out of `rejected`/`withdrawn` are rejected.

---

### Read-Only Discovery Endpoints (Sprint 3B.3)

Enabled when the server starts with `--discovery-db <path>` or `DISCOVERY_DB_PATH`. Opened in **read-only** mode, completely isolated from `data/shortlist-demo.db`. Returns `503` (`DISCOVERY_UNAVAILABLE`) when not configured.

#### `GET /api/discovery/overview`
Returns aggregate counts from the latest `posting_versions` and `normalizer-v1` records:
- `distinctPostings`, `normalizedCount`, `pendingNormalizationCount`
- `internshipCount`, `graduateCount`
- `countryDistribution`, `employmentDistribution`, `roleFamilyDistribution`
- `sources[]` with `latestRetrievalAt`, `latestStatus`, and `postingCount`

#### `GET /api/discovery/jobs`
Paginated discovery postings (`page` default `1`, `pageSize` default `20`, max `100`).
Query parameters:
- `search` — case-insensitive match on employer display name, original title, or normalized title
- `country` — exact ISO country membership (`IN`, `JP`, etc.)
- `employmentType` — `internship | full_time | part_time | contract | temporary | unknown`
- `careerStage` — `student | graduate | experienced | unknown`
- `roleFamily` — exact role-family membership (`backend`, `graphics`, `machine_learning`, etc.)
- `workMode` — `onsite | hybrid | remote | unknown`
- `companyKey` — exact source company key (`enterpret`, `polyphony-digital`, `appier`)
- `sort` — `published_desc | published_asc | first_seen_desc | first_seen_asc | last_changed_desc | title_asc`

#### `GET /api/discovery/jobs/:id`
Returns full details for a `source_postings.id`, including latest `posting_versions`, `normalizer-v1` fields (`cleanDescription`, `countries`, `cities`, `workMode`, `roleFamilyEvidence`, `warnings`), `normalizationStatus`, and `safePostingUrl` (validated Greenhouse URL or `null` if unsafe).
