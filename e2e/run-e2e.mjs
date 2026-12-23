import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const API_PORT = Number(process.env.E2E_API_PORT ?? "3101");
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? "5273");
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

const headed = process.argv.includes("--headed");
const captureScreenshots = process.argv.includes("--screenshots");

function assertPortFree(port, label) {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer();
    server.once("error", () => {
      rejectPromise(
        new Error(
          `Port ${port} (${label}) is already in use. Stop the process or override E2E_API_PORT / E2E_WEB_PORT.`,
        ),
      );
    });
    server.once("listening", () => {
      server.close(() => resolvePromise());
    });
    server.listen(port, "127.0.0.1");
  });
}

function runStep(command, args, env = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("error", rejectPromise);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${command} ${args.join(" ")} exited with ${code}`));
    });
  });
}

async function waitForUrl(url, label, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

function stopChild(child) {
  return new Promise((resolvePromise) => {
    if (!child || child.exitCode !== null) {
      resolvePromise();
      return;
    }
    child.once("exit", () => resolvePromise());
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode === null) {
        child.kill("SIGKILL");
      }
      resolvePromise();
    }, 3_000).unref();
  });
}

async function main() {
  await assertPortFree(API_PORT, "E2E API");
  await assertPortFree(WEB_PORT, "E2E frontend");

  const tempDir = mkdtempSync(join(tmpdir(), "shortlist-e2e-"));
  const tempDbPath = join(tempDir, "shortlist-e2e.db");
  const tempDiscoveryDbPath = join(tempDir, "shortlist-discovery-e2e.db");
  let apiChild = null;
  let webChild = null;
  let apiStderr = "";
  let webStderr = "";

  const cleanup = async () => {
    await Promise.all([stopChild(webChild), stopChild(apiChild)]);
    rmSync(tempDir, { recursive: true, force: true });
  };

  process.once("SIGINT", () => {
    void cleanup().finally(() => process.exit(130));
  });
  process.once("SIGTERM", () => {
    void cleanup().finally(() => process.exit(143));
  });

  try {
    await runStep(process.execPath, ["dist/src/db/migrate.js", "--db", tempDbPath]);
    await runStep(process.execPath, ["dist/src/db/seed-demo.js", "--db", tempDbPath]);

    // Seed isolated synthetic discovery database
    const { openDatabase, runMigrations } = await import("../dist/src/db/client.js");
    const { importDiscoveryCapture } = await import("../dist/src/discovery/ingest.js");
    const { normalizeStoredPostingVersions } = await import(
      "../dist/src/discovery/normalization/repository.js"
    );

    const synthRegistry = [
      {
        companyKey: "alpha-in",
        displayName: "Alpha India",
        provider: "greenhouse",
        boardToken: "alphain",
        officialDomain: "alpha.example",
        careersUrl: "https://alpha.example/careers",
        targetMarkets: ["IN"],
        enabled: true,
        mappingProvenance: "Synthetic E2E test source",
        mappingReviewedAt: "2026-12-21",
      },
      {
        companyKey: "beta-jp",
        displayName: "Beta Japan",
        provider: "greenhouse",
        boardToken: "betajp",
        officialDomain: "beta.example",
        careersUrl: "https://beta.example/careers",
        targetMarkets: ["JP"],
        enabled: true,
        mappingProvenance: "Synthetic E2E test source",
        mappingReviewedAt: "2026-12-21",
      },
    ];

    const discConn = openDatabase(tempDiscoveryDbPath);
    try {
      runMigrations(discConn.db);
      importDiscoveryCapture(
        discConn.db,
        {
          ok: true,
          provider: "greenhouse",
          companyKey: "alpha-in",
          displayName: "Alpha India",
          boardToken: "alphain",
          retrievedAt: "2026-12-21T10:00:00.000Z",
          durationMs: 25,
          totalReturned: 1,
          validCount: 1,
          rejectedCount: 0,
          rejectedRecords: [],
          opportunities: [
            {
              provider: "greenhouse",
              companyKey: "alpha-in",
              boardToken: "alphain",
              externalPostingId: "101",
              internalJobId: "501",
              requisitionId: "REQ-IN-1",
              title: "Backend Software Engineering Intern",
              locationText: "Bengaluru, Onsite",
              postingUrl: "https://boards.greenhouse.io/alphain/jobs/101",
              descriptionHtml: "<p>Build distributed backend services.</p>",
              departments: ["Engineering"],
              offices: ["Bangalore"],
              publishedAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-10T00:00:00.000Z",
              retrievedAt: "2026-12-21T10:00:00.000Z",
              metadata: {},
            },
          ],
        },
        { registry: synthRegistry },
      );
      importDiscoveryCapture(
        discConn.db,
        {
          ok: true,
          provider: "greenhouse",
          companyKey: "beta-jp",
          displayName: "Beta Japan",
          boardToken: "betajp",
          retrievedAt: "2026-12-21T10:01:00.000Z",
          durationMs: 30,
          totalReturned: 2,
          validCount: 2,
          rejectedCount: 0,
          rejectedRecords: [],
          opportunities: [
            {
              provider: "greenhouse",
              companyKey: "beta-jp",
              boardToken: "betajp",
              externalPostingId: "201",
              internalJobId: "601",
              requisitionId: null,
              title: "ゲームエンジン開発インターン",
              locationText: "Tokyo, Japan",
              postingUrl: "https://boards.greenhouse.io/betajp/jobs/201",
              descriptionHtml: "<p>C++ とレンダリングエンジンの開発</p>",
              departments: ["Core Tech"],
              offices: ["Tokyo"],
              publishedAt: "2026-12-05T00:00:00.000Z",
              updatedAt: "2026-12-12T00:00:00.000Z",
              retrievedAt: "2026-12-21T10:01:00.000Z",
              metadata: {},
            },
            {
              provider: "greenhouse",
              companyKey: "beta-jp",
              boardToken: "betajp",
              externalPostingId: "202",
              internalJobId: "602",
              requisitionId: null,
              title: "Graduate Software Engineer",
              locationText: "Tokyo, Japan",
              postingUrl: "https://boards.greenhouse.io/betajp/jobs/202",
              descriptionHtml: "<p>Full-stack product engineering.</p>",
              departments: ["Product"],
              offices: ["Tokyo"],
              publishedAt: "2026-12-06T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
              retrievedAt: "2026-12-21T10:01:00.000Z",
              metadata: {},
            },
          ],
        },
        { registry: synthRegistry },
      );
      normalizeStoredPostingVersions(discConn.db);
    } finally {
      discConn.close();
    }

    apiChild = spawn(
      process.execPath,
      [
        "dist/src/api/server.js",
        "--db",
        tempDbPath,
        "--discovery-db",
        tempDiscoveryDbPath,
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: { ...process.env, SHORTLIST_AI_ENABLED: "false", PORT: String(API_PORT), SHORTLIST_PROFILE_DIR: join(tempDir, 'private') },
      },
    );
    apiChild.stderr?.on("data", (chunk) => {
      apiStderr += String(chunk);
    });

    webChild = spawn(
      process.execPath,
      [
        resolve("web/node_modules/vite/bin/vite.js"),
        "--host",
        "127.0.0.1",
        "--port",
        String(WEB_PORT),
        "--strictPort",
        "--bypass-lock",
      ],
      {
        cwd: resolve("web"),
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env,
          VITE_API_TARGET: API_URL,
          VITE_DEMO_MODE: "true",
        },
      },
    );
    webChild.stderr?.on("data", (chunk) => {
      webStderr += String(chunk);
    });

    try {
      await waitForUrl(`${API_URL}/api/health`, "E2E API");
    } catch (err) {
      if (apiStderr.trim()) {
        process.stderr.write(`API stderr:\n${apiStderr}\n`);
      }
      throw err;
    }

    try {
      await waitForUrl(`${WEB_URL}/`, "E2E frontend");
    } catch (err) {
      if (webStderr.trim()) {
        process.stderr.write(`Web stderr:\n${webStderr}\n`);
      }
      throw err;
    }

    const pwArgs = [
      resolve("node_modules/@playwright/test/cli.js"),
      "test",
      ...(headed ? ["--headed"] : []),
    ];

    await runStep(process.execPath, pwArgs, {
      E2E_TEMP_PROFILE: "true",
      E2E_BASE_URL: WEB_URL,
      E2E_API_URL: API_URL,
      E2E_CAPTURE_SCREENSHOTS: captureScreenshots ? "true" : "false",
    });
  } finally {
    await cleanup();
  }
}

main().catch((err) => {
  process.stderr.write(`E2E Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
