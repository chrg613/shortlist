# Technical Debt & Architectural Review (Sprint 2C.4)

This document records known technical debt, dependency advisories, and future hardening items identified during Sprint 2C.4.

## Application Architecture Review

- **No duplicated triage logic in frontend**: `web/` consumes `effectiveDecision`, `reasons`, `questions`, `allowedNextStatuses`, and `overview` counts directly from the Fastify API. Formatting helpers in `web/src/lib/format.ts` handle display labels only.
- **No N+1 query patterns**: `GET /api/overview`, `GET /api/opportunities`, `GET /api/companies`, and `GET /api/applications` use SQLite CTEs, window functions (`ROW_NUMBER()`), and `GROUP BY` aggregates. Opportunity snapshot/evaluation history loads lazily only when expanded in the drawer.
- **Safe evaluation aggregation**: Current snapshot selection (`version DESC`) and latest evaluation selection (`evaluated_at DESC, id DESC`) prevent double-counting from joins and cleanly distinguish unevaluated new snapshots (`UNEVALUATED`).
- **Transaction & race-condition safety**: `applications.opportunity_id` has a unique index backed by `SQLITE_CONSTRAINT_UNIQUE` → `409 DUPLICATE_APPLICATION`. Status updates append `application_events` and update `applications` atomically inside a Drizzle transaction.
- **Untrusted content safety**: All job text and source URLs render as plain React text nodes (no `dangerouslySetInnerHTML`, no auto-visited links). API binds strictly to `127.0.0.1`, validates `Host` and write `Origin`, enforces `application/json`, caps request body size at `64 KiB`, disables request body logging, and sanitizes errors.

## Outstanding Technical Debt

1. **`application_events` append-only enforcement is application-level only** — SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers are not yet added to block direct SQL mutations outside the repository layer.
2. **Duplicate focus-trap helper across drawers** — `OpportunityDetailsDrawer`, `ApplicationDetailsDrawer`, and `CompanyDetailsDrawer` each duplicate ~40 lines of focus-trap and Escape/restore-focus boilerplate. Extract a small shared `useDrawerFocus` hook when next touching drawers.
3. **Hardcoded market options in `OpportunityFilters`** — `IN` and `JP` are static `<option>` entries matching current synthetic fixtures; when external job ingestion adds more markets, derive or serve distinct markets from the API.
4. **No explicit `company` detail endpoint** — `CompanyDetailsDrawer` currently resolves the selected company from the paginated `useCompaniesQuery` results. Direct deep-linking to `/companies?selected=<id>` on a later page or outside the current search filter will not open the drawer until a `GET /api/companies/:id` endpoint is added.
5. **No server-side `submittedAt` vs `createdAt` sorting option** — Applications list sorts by `COALESCE(submitted_at, created_at) DESC, id DESC`. Fine for single-user volume, worth exposing configurable sort if needed later.
6. **Legacy `drizzle-kit` dev-dependency advisories** — `npm audit` reports 4 moderate vulnerabilities in the root devDependency chain (`drizzle-kit` → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild`). Production runtime dependencies (`better-sqlite3`, `drizzle-orm`, `fastify`, `zod`) and all `web/` dependencies report 0 vulnerabilities. Do not run `npm audit fix --force`; track an upstream `drizzle-kit` upgrade instead.
7. **Transitive `cookie@2.0.2` engine warning under Node 20** — Logged during `npm install` on Node 20.20.0 (package declares Node ≥ 22, unused by the API). Upgrading the runtime to Node 22 LTS resolves both this warning and unlocks `better-sqlite3@13`.
8. **Native `better-sqlite3` build toolchain requirement** — Node 20 arm64 lacks a prebuilt binary for `better-sqlite3@12`, requiring Python 3 and Xcode Command Line Tools on macOS when rebuilding.
