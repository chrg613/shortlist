# College beta

Invitation-only by default. To allow new Google accounts without invitations, run
[open-google.sql](../supabase/operator/open-google.sql) in Supabase SQL Editor after 001.
Keep email login disabled. The script expects Auth to set the Google provider in
raw_app_meta_data at signup. Verify with a fresh Google account. Google OAuth
testing restrictions still apply. There is no enrollment cap. Existing explicit
blocks take precedence. To block a previously unlisted address, upsert its
lowercase email with enabled=false. To close registration, run
[invite-only.sql](../supabase/operator/invite-only.sql). This restores invitation checks
on existing sessions too. It keeps account data and session rows, so an unexpired
session can work again if access is restored.

Use one always-on Linux container behind an HTTPS reverse proxy and a dedicated Supabase project. Fastify serves the production Vite build and API at one origin. A small existing college VM with Docker and persistent storage is sufficient to start testing. Check the provider's current quotas and charges before creating resources. An existing VM avoids adding a separate frontend host. A sleeping service cannot guarantee a daily refresh.

## 1. Create the backend

1. Choose the final HTTPS origin, for example `https://beta.example.org`. Use a dedicated domain with no other applications on it.
2. In Supabase create a **new, empty** project for this beta. Choose a region appropriate for your students and a free option if available. Save the database password only in your password manager. Never point the migration at a shared Auth project.
3. In SQL Editor run [001_beta.sql](../supabase/migrations/001_beta.sql) once as the project owner. This installs a login role without bypass privileges, a private schema, a signup trigger on Auth users and ownership policies. Leave `shortlist` out of the Data API's exposed schemas. Never grant browser roles access. The signup trigger rejects uninvited accounts, including those created through the dashboard.
4. Set a long random password for `shortlist_app` using a secured admin connection with `\password shortlist_app` in psql. Do not put a password in a tracked SQL file or shell history.
5. In Connect, use the direct PostgreSQL connection if reachable or the **session** pooler. Substitute the restricted role and its URL-encoded password. For direct access the username is `shortlist_app`, for the pooler use `shortlist_app.PROJECT_REF`. Keep the host, port and database from Connect. Omit query parameters. TLS certificate verification is enabled. If necessary mount the project's database CA read-only and set `NODE_EXTRA_CA_CERTS` to its container path. Never disable verification.
6. Copy the project HTTPS URL and **publishable** key (`sb_publishable_…`) into runtime configuration. No service-role key is needed. Never supply a postgres administrator URL.
7. Add each invitation before the student signs in. Use the SQL Editor as project owner. Invitations are an allowlist. No message is sent by this statement.

```sql
insert into shortlist.invites(email) values (lower('student@example.org'))
on conflict(email) do update set enabled=true;
```

## 2. Authentication

1. In Authentication → URL Configuration set Site URL to your HTTPS origin and add exactly `https://beta.example.org/auth/callback` to allowed redirects, substituting your domain. Avoid wildcards.
2. Leave SHORTLIST_EMAIL_ENABLED=false until SMTP is ready. For optional email login, set it to true and enable email authentication and new registrations, with email verification enabled. Use a numeric OTP in **both** the confirmation and magic-link email templates, for example `Your Shortlist code is {{ .Token }}`. Use 6–10 digits. Configure authenticated SMTP with delivery to student addresses and test delivery limits before inviting the cohort. A provider's built-in test mail service may not deliver outside its team.
3. In Google Cloud configure an OAuth consent screen and a web application client. For a testing consent screen add each invited Google account to its test users. Use your app origin as the authorized JavaScript origin. For the authorized redirect URI copy the callback from Supabase's Google provider settings, normally `https://PROJECT_REF.supabase.co/auth/v1/callback`. This is separate from the app callback above.
4. Enable Google in Supabase Auth and paste the Google client ID and secret **there only**. Keep PKCE and email verification enabled. Disable anonymous login and unused providers.
5. The server verifies the returned access token with Supabase Auth's user endpoint. It issues an independent eight-hour, secure, HttpOnly, host-only cookie. Only its digest is stored. Each API call checks the live invitation and session. Sign-out revokes the app session. Closing a browser alone is insufficient on a shared computer.

## 3. Build and run one service

Build from the repository root. The allowlisted Docker context omits local data, credentials, examples and tests. The image installs Chromium and fonts and smoke-tests a synthetic PDF and the public database migrations during build.

```sh
docker build -t shortlist-beta .
docker volume create shortlist-public
```

Use the host's secret manager or a permission-0600 server-only env file outside the build context. Replace all placeholders. The production command reads process variables directly. Local `.env` files are never copied.

```dotenv
NODE_ENV=production
SHORTLIST_MODE=hosted
SHORTLIST_EMAIL_ENABLED=false
# Optional base64 PEM for verified database TLS
SUPABASE_DB_CA_BASE64=
PORT=3001
APP_ORIGIN=https://beta.example.org
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE
DATABASE_URL=postgresql://shortlist_app.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres
HOSTED_DISCOVERY_PATH=/state/discovery.db
DISCOVERY_UTC=
SHORTLIST_AI_ENABLED=false
SHORTLIST_CAREER_AI_ENABLED=false
BETA_AI_REQUESTS=3
BETA_AI_TOKENS=40000
BETA_REPOSITORY=
BETA_ISSUES=
```

```sh
docker run -d --name shortlist --restart unless-stopped --init \
  --env-file /etc/shortlist/beta.env --shm-size=256m \
  -v shortlist-public:/state -p 127.0.0.1:3001:3001 shortlist-beta
```

Keep port 3001 private. Terminate TLS at your proxy and preserve the exact Host header. For example, a host-level Caddy configuration with the domain pointing to this machine can use the following.

```caddy
beta.example.org {
    reverse_proxy 127.0.0.1:3001
}
```

Disable request-body, query-string, cookie, authorization and callback logging on proxies, error trackers and the host. Keep browser and API on the same origin. Application request logging is disabled. Do not serve the project directory directly. Verify `GET /api/health` with the configured Host. It checks PostgreSQL role and RLS plus the shared discovery table. A public shell is expected, private requests before sign-in must return 401.

Railway reads `railway.json` at the repository root. It selects the Dockerfile and allows 120 seconds for `/api/health`. Mount a writable volume at `/state`, use one replica, and set `HOSTED_DISCOVERY_PATH=/state/discovery.db`. Supply only runtime variables. Never upload `.env.admin` or set a Management API token on Railway. The exact host `healthcheck.railway.app` is accepted only for GET on that path without a query or Origin header. This public probe conveys no identity. Configure startup grace beyond five seconds and test with the actual database region.

## 4. Refresh and pilot checks

Use one always-on replica, a writable Railway volume mounted at `/state` and `HOSTED_DISCOVERY_PATH=/state/discovery.db`. Never copy a local candidate database into the service. The container creates a writable directory even without a volume. A working health endpoint alone cannot prove persistence. Confirm the mount in Railway and verify that run history and numeric posting IDs survive the next planned restart. A startup warning flags a missing or mismatched Railway volume path.

**Change in this branch** — an absent or blank `DISCOVERY_UTC` schedules daily public board collection at 02:30 UTC. Set `DISCOVERY_UTC=off` before starting this version to prevent outbound discovery. With scheduling enabled, empty storage triggers an immediate first attempt. Otherwise a missed slot catches up after startup. An early bootstrap counts as that day's attempt. Failed sources do not cancel other sources. A daily SQLite claim suppresses duplicates and an unfinished claim becomes retryable after one hour. Check the startup schedule and aggregate results in logs.

For an extra refresh, only an operator with container shell access should signal the running Node process. First verify the deployed version includes the SIGUSR2 handler, scheduling is enabled and the Node process is serving requests. Sending this signal to an earlier build may terminate it. On the current Dockerfile the default Node command runs as PID 1. Check the command before signaling. If the platform wraps Node, use its actual PID.

```sh
node -e 'const args=require("node:fs").readFileSync("/proc/1/cmdline","utf8").split("\0"); if(args[1]!=="dist/src/api/server.js")process.exit(1); process.kill(1,"SIGUSR2")'
```

There is no HTTP refresh endpoint. Requests during another run or within five minutes of a start are ignored. Operators cannot supply board URLs, SQL or output paths through this mechanism. Raw public captures are temporary. Check `beta_runs` for timing and aggregate counts and `beta_source_status` for interrupted or failed boards. Keep backups of the volume because document targets use posting identities. Active counts use the most recent successful or partial board capture within 72 hours. Removed jobs remain in history. A recent observation cannot guarantee availability.

1. Test one Google and one email identity on the hosted origin. Confirm a third uninvited account cannot enroll. Verify that consent gates access, sessions survive reload, and two browser profiles cannot exchange draft IDs, PDF data, history, feedback or exports. Test deletion using a disposable account. Confirm the Auth user and private rows disappear before onboarding students.
2. Review private feedback in SQL Editor with an authorized operator. Set optional `BETA_REPOSITORY` and `BETA_ISSUES` to plain GitHub project and issue URLs without query strings. These never include user context.
3. Revoke access by disabling the invitation and deleting that user's sessions in one transaction. Do not leave disabled testers without a way to contact the operator for export or erasure.
4. Supply participants with the operator contact, retention period, backup expiry, subprocessors and incident process before collecting data. The beta keeps the approved profile, evidence excerpts, progress, saved leads, answer bank and version history in one bounded JSONB account document. Updates lock the account row. Feedback is separate. Account deletion removes the invitation and auth user, cascading to the account, sessions and feedback. Backups and provider logs expire under separate policies. Data is accessible to trusted database operators. No private filesystem uploads or persistent personalized AI cache are used.
5. Keep a single replica. The JSONB document has a 15 MB application limit. Export before clearing. Session-independent public job analysis and global limits use the volume. Personal daily AI reservations use PostgreSQL. Shared cache hits do not invoke the provider. Set the global ceilings in [.env.example](../.env.example) before any opt-in. Application AI is off by default.

## Capacity and recovery

Start with one always-on replica, 1 GiB RAM, 0.5 vCPU or more and a writable persistent volume at `/state`. Prefer a full core for interactive bursts. At half a core ten concurrent rankings of 528 synthetic jobs took up to 6.73 seconds. The 512 MiB run reached its memory limit without OOM kills. Docker memory includes reclaimable file cache. PDF exports run one at a time per process. Four additional requests can wait in memory for up to 20 seconds each. Overflow and expired requests return HTTP 503 with Retry-After set to five seconds.

Use SQLite online backups of hosted public discovery data. A future automatic restore should run before startup on an empty volume, verify the snapshot checksum, integrity, foreign keys and schema version, and atomically install the database. Fail closed if an expected snapshot is absent or corrupt. A fresh crawl cannot recreate numeric posting IDs, removed listings, observation history or prior normalizations. Keep scheduler claims and back up the separate shared analysis ledger if enabled. A PostgreSQL migration would also need explicit ID preservation, sequence alignment, equivalent uniqueness constraints and parity checks on historical queries. Neither automated restore nor migration is implemented.

## Optional career enhancement

Both flags default to false. To enable only confirmed Career Plan requests, set `SHORTLIST_CAREER_AI_ENABLED=true`, leave `SHORTLIST_AI_ENABLED=false` and configure the server key and budgets. Only filtered public requirement terms go to the provider. The browser compares validated requirements with profile evidence. Failure leaves the deterministic plan intact. The general switch separately enables Discovery analysis of redacted public posting text. Neither path changes eligibility, profile extraction or application claims.

## Gemini diagnostics

To isolate transport from schema complexity, use `npm run ai:check -- --minimal` for a single string field. The default diagnostic exercises the full claim structure. Both are live, synthetic and independent of the application toggle. Only category, strength, object structure and required fields constrain generation. Shortlist enforces all string and array bounds and checks quoted evidence locally. Provider error reports contain only recognized paths and problem categories. A schema complexity failure can refer to the entire schema.

From a trusted workstation with the backend key configured, `npm run ai:check` deliberately sends **one** synthetic request. It reports the effective configured model, shell or .env source, status and recognized reason codes, quota metrics, limits, values and retry delay in milliseconds. A 429 alone cannot identify a per-minute, daily, token or project restriction. Compare the model and project associated with the key to the dashboard. A zero quota value can indicate unavailable capacity even when daily usage is zero. If no dimension is returned, leave the cause unresolved. Respect retry guidance. The benchmark shares the UTC daily reservation ledger with the app. Skipped fixtures and rejected responses are excluded from provider quality metrics. The unsupported count checks missing verbatim quotes or values, while rejections include other validation failures and duplicates. Run `npm run benchmark:live` only after a successful check and separate authorization for up to ten synthetic requests.
