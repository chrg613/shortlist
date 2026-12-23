import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const SCREENSHOTS_DIR = resolve("artifacts/screenshots");
const CAPTURE = process.env.E2E_CAPTURE_SCREENSHOTS === "true";

async function assertNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > window.innerWidth + 1;
  });
  expect(hasOverflow, "Page should not overflow horizontally").toBe(false);
}

async function maybeCapture(page: Page, filename: string) {
  if (!CAPTURE) return;
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  await page.screenshot({
    path: resolve(SCREENSHOTS_DIR, filename),
    fullPage: true,
  });
}

test.describe("Overview", () => {
  test("displays seeded stats, recommended roles, attention links, and pipeline links", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.url().includes("/api/") && res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByText("API connected")).toBeVisible();
    await expect(page.getByText("Demo mode")).toBeVisible();

    const metrics = page.getByRole("region", { name: "Summary metrics" });
    await expect(metrics.getByText("Total opportunities")).toBeVisible();
    await expect(metrics.getByText("10", { exact: true })).toBeVisible();
    await expect(metrics.getByText("Shortlisted")).toBeVisible();
    await expect(metrics.getByText("2", { exact: true })).toBeVisible();
    await expect(metrics.getByText("Needs review")).toBeVisible();
    await expect(metrics.getByText("3", { exact: true })).toBeVisible();
    await expect(metrics.getByText("Local records only")).toBeVisible();

    // Recommended opportunities shows River Atlas & Maybe Maps, excludes applied Kite Systems
    const recSection = page.getByRole("region", {
      name: "Recommended opportunities",
    });
    await expect(recSection.getByText("River Atlas")).toBeVisible();
    await expect(recSection.getByText("Maybe Maps")).toBeVisible();
    await expect(recSection.getByText("Kite Systems")).toHaveCount(0);

    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "desktop-overview.png");

    // Needs attention link navigates to the matching opportunity details drawer
    const attention = page.getByRole("region", { name: "Needs attention" });
    await expect(attention.getByText("South Loop")).toBeVisible();
    await attention.getByRole("link", { name: /South Loop/ }).click();

    await expect(page).toHaveURL(/\/opportunities\?decision=REVIEW&selected=/);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "SDE intern" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Close opportunity details" }).click();

    // Pipeline status link navigates to filtered Applications
    await page.goto("/");
    await page
      .getByRole("region", { name: "Application pipeline" })
      .getByRole("link", { name: /Submitted/ })
      .click();
    await expect(page).toHaveURL(/\/applications\?status=submitted/);
    await expect(page.getByText("Kite Systems")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});

test.describe("Opportunities explorer and keyboard accessibility", () => {
  test("supports search, filters, clear, empty state, drawer, deep links, back/forward, history, and blocked evidence withholding", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/opportunities");

    await expect(
      page.getByRole("heading", { name: "Opportunities" }),
    ).toBeVisible();
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "desktop-opportunities.png");

    // Search River Atlas -> 2 opportunities
    const searchInput = page.getByLabel(/Search by employer or role/);
    await searchInput.fill("River Atlas");
    await expect(page.getByText("Showing 1–2 of 2")).toBeVisible();

    // Clear filters restores all 10
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();

    // Market Japan -> 3 opportunities
    await page.getByLabel("Filter by market").selectOption("JP");
    await expect(page.getByText("Showing 1–3 of 3")).toBeVisible();

    // Combined filter: Japan + explicit PPO + Review -> 2 opportunities
    await page.getByLabel("Filter by PPO").selectOption("explicit");
    await page.getByLabel("Filter by decision").selectOption("REVIEW");
    await expect(page.getByText("Showing 1–2 of 2")).toBeVisible();

    // Browser back/forward restores previous filter state
    await page.goBack();
    await expect(page.getByLabel("Filter by decision")).toHaveValue("");
    await page.goForward();
    await expect(page.getByLabel("Filter by decision")).toHaveValue("REVIEW");

    // Previously applied role is never listed under SHORTLIST
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();
    await page.getByLabel("Filter by decision").selectOption("SHORTLIST");
    await expect(page.getByText("Showing 1–2 of 2")).toBeVisible();
    await expect(page.getByText("Kite Systems")).toHaveCount(0);

    // Empty result state
    await page.getByLabel("Filter by market").selectOption("JP");
    await expect(
      page.getByText("No matching opportunities"),
    ).toBeVisible();
    await page
      .getByRole("search", { name: "Filter opportunities" })
      .getByRole("button", { name: "Clear filters" })
      .click();
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();

    // Open River Atlas Geospatial intern drawer and expand history
    await page.getByRole("button", { name: "Geospatial intern" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Profile evidence ref:")).toHaveCount(3);

    await dialog
      .getByRole("button", { name: /Snapshots and evaluation history/ })
      .click();
    await expect(dialog.getByText("Version 1")).toBeVisible();
    await maybeCapture(page, "desktop-opportunity-drawer.png");

    // Deep link survives refresh
    const deepUrl = page.url();
    await page.reload();
    await expect(page).toHaveURL(deepUrl);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Close opportunity details" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Blocked opportunity withholds matching evidence
    await page.getByLabel("Filter by decision").selectOption("BLOCK");
    await expect(page.getByText("Showing 1–2 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Developer intern" }).click();
    const blockedDialog = page.getByRole("dialog");
    await expect(blockedDialog).toBeVisible();
    await expect(
      blockedDialog.getByText(/Matching evidence is withheld/),
    ).toBeVisible();
    await expect(blockedDialog.getByText(/Fee request flagged/)).toBeVisible();
  });

  test("keyboard shortcuts focus search, navigate rows, open/close dialog, trap focus, and ignore typing", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/opportunities");
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();

    // "/" focuses search input
    await page.keyboard.press("/");
    const searchInput = page.getByLabel(/Search by employer or role/);
    await expect(searchInput).toBeFocused();

    // Typing "j" / "k" inside input does not trigger row navigation
    await page.keyboard.type("jk");
    await expect(searchInput).toHaveValue("jk");
    await searchInput.fill("");
    await searchInput.blur();

    // Wait for debounced clear to restore rows
    await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();

    // J moves to row 0, J moves to row 1, K moves back to row 0, Enter opens drawer
    await page.keyboard.press("j");
    await expect(
      page.locator('tr[data-opportunity-row]').nth(0),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("j");
    await expect(
      page.locator('tr[data-opportunity-row]').nth(1),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("k");
    await expect(
      page.locator('tr[data-opportunity-row]').nth(0),
    ).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Tab focus remains contained inside the dialog
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      const inside = await dialog.evaluate((el) =>
        el.contains(document.activeElement),
      );
      expect(inside).toBe(true);
    }

    // Escape closes dialog
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});

test.describe("Companies directory", () => {
  test("searches companies, opens drawer with exact opportunities, and navigates to opportunity details", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/companies");

    await expect(
      page.getByRole("heading", { name: "Companies" }),
    ).toBeVisible();
    await expect(page.getByText("Showing 1–9 of 9")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "desktop-companies.png");

    await page.getByLabel("Search companies by name or domain").fill("River");
    await expect(page.getByText("Showing 1–1 of 1")).toBeVisible();

    await page.getByRole("button", { name: "River Atlas" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Geospatial intern").first()).toBeVisible();
    await expect(dialog.getByText("A-01")).toBeVisible();
    await expect(dialog.getByText("L-01")).toBeVisible();
    await expect(dialog.getByText("SDE intern")).toHaveCount(0);
    await maybeCapture(page, "desktop-company-drawer.png");

    await dialog.getByRole("link", { name: /Geospatial intern/ }).first().click();
    await expect(page).toHaveURL(/\/opportunities\?selected=/);
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});

test.describe("Mobile responsiveness and screenshots", () => {
  test("renders all pages and drawers cleanly at 390x844 without overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-overview.png");

    // Open mobile navigation drawer and navigate to Opportunities
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Opportunities" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Opportunities" }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-opportunities.png");

    await page.getByRole("button", { name: "Geospatial intern" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-opportunity-drawer.png");

    await page.goto("/applications");
    await expect(
      page.getByRole("heading", { name: "Applications" }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-applications.png");

    await page.getByRole("button", { name: "Details" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-application-drawer.png");

    await page.goto("/companies");
    await expect(
      page.getByRole("heading", { name: "Companies" }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-companies.png");

    await page.getByRole("button", { name: "River Atlas" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await maybeCapture(page, "mobile-company-drawer.png");
  });
});

test.describe("Error handling", () => {
  test("recovers from mocked API read failure on retry and preserves form data on failed mutation", async ({
    page,
  }) => {
    let failOverview = true;
    await page.route("**/api/overview", async (route) => {
      if (failOverview) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "INTERNAL_ERROR", message: "Simulated API outage" },
          }),
        });
      } else {
        await route.continue();
      }
    });

    await page.goto("/");
    await expect(page.getByText("Overview unavailable")).toBeVisible();
    await expect(page.getByText("Simulated API outage")).toBeVisible();

    failOverview = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(
      page.getByRole("region", { name: "Summary metrics" }),
    ).toBeVisible();

    // Failed mutation preserves entered note and never shows success
    await page.route("**/api/applications", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "INTERNAL_ERROR", message: "Simulated write failure" },
          }),
        });
      } else {
        await route.continue();
      }
    });

    await page.goto("/opportunities?decision=SHORTLIST");
    await page.getByRole("button", { name: "Data intern" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Record application" }).click();
    await dialog.getByLabel(/Non-sensitive note/).fill("Keep this note");
    await dialog.getByRole("button", { name: "Confirm local record" }).click();

    await expect(dialog.getByText("Simulated write failure")).toBeVisible();
    await expect(
      dialog.getByText("Application recorded locally."),
    ).toHaveCount(0);
    await expect(dialog.getByLabel(/Non-sensitive note/)).toHaveValue(
      "Keep this note",
    );
  });
});

test.describe("Applications write lifecycle (mutating)", () => {
  test("records local application with unknown date, enforces blocked warning ack, updates status timeline, and persists after refresh", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Record application on River Atlas (A-01) with blank submission date
    await page.goto("/opportunities?decision=SHORTLIST");
    await page.getByRole("button", { name: "Geospatial intern" }).click();
    const oppDialog = page.getByRole("dialog");
    await oppDialog.getByRole("button", { name: "Record application" }).click();
    await expect(
      oppDialog.getByText(
        "This records an application you have already submitted. Nothing will be sent to the employer.",
      ),
    ).toBeVisible();
    await oppDialog
      .getByLabel(/Non-sensitive note/)
      .fill("Recorded via E2E test");
    await oppDialog
      .getByRole("button", { name: "Confirm local record" })
      .click();

    // Record button replaced by View application
    await expect(
      oppDialog.getByRole("link", { name: "View application" }),
    ).toBeVisible();
    await expect(
      oppDialog.getByRole("button", { name: "Record application" }),
    ).toHaveCount(0);

    // Navigate to Applications drawer via View application
    await oppDialog.getByRole("link", { name: "View application" }).click();
    await expect(page).toHaveURL(/\/applications\?selected=/);
    const appDialog = page.getByRole("dialog");
    await expect(appDialog).toBeVisible();
    await expect(appDialog.getByText("Not recorded")).toBeVisible();

    // Update submitted -> assessment
    await appDialog.getByRole("button", { name: "Update status" }).click();
    await appDialog.getByLabel("Next status").selectOption("assessment");
    await appDialog
      .getByLabel("Non-sensitive note (optional)")
      .fill("Coding challenge");
    await appDialog.getByRole("button", { name: "Save update" }).click();
    await expect(
      appDialog.getByText("Status updated to Assessment."),
    ).toBeVisible();

    // Update assessment -> interview (verify submitted is no longer offered)
    await appDialog.getByRole("button", { name: "Update status" }).click();
    const options = await appDialog
      .getByLabel("Next status")
      .locator("option")
      .allTextContents();
    expect(options).not.toContain("Submitted");
    expect(options).not.toContain("Assessment");
    await appDialog.getByLabel("Next status").selectOption("interview");
    await appDialog
      .getByLabel("Non-sensitive note (optional)")
      .fill("Technical interview");
    await appDialog.getByRole("button", { name: "Save update" }).click();
    await expect(
      appDialog.getByText("Status updated to Interview."),
    ).toBeVisible();

    // Refresh preserves timeline and status
    await page.reload();
    const reloadedDialog = page.getByRole("dialog");
    await expect(reloadedDialog).toBeVisible();
    const timelineText = await reloadedDialog
      .locator("ol li")
      .allTextContents();
    expect(timelineText.length).toBe(3);
    expect(timelineText[0]).toContain("Submitted");
    expect(timelineText[1]).toContain("Assessment");
    expect(timelineText[2]).toContain("Interview");
    await maybeCapture(page, "desktop-application-drawer.png");

    await page.getByRole("button", { name: "Close application details" }).click();
    await maybeCapture(page, "desktop-applications.png");

    // Overview now reflects 1 shortlisted and 2 applications
    await page.goto("/");
    const metrics = page.getByRole("region", { name: "Summary metrics" });
    await expect(metrics.getByText("Shortlisted")).toBeVisible();
    await expect(metrics.getByText("1", { exact: true }).first()).toBeVisible();
    await expect(metrics.getByText("2", { exact: true }).first()).toBeVisible();

    // Blocked opportunity requires warning acknowledgment and keeps risk flag
    await page.goto("/opportunities?decision=BLOCK");
    await page.getByRole("button", { name: "Developer intern" }).click();
    const blockDialog = page.getByRole("dialog");
    await blockDialog
      .getByRole("button", { name: "Record application" })
      .click();
    const confirmBtn = blockDialog.getByRole("button", {
      name: "Confirm local record",
    });
    await expect(confirmBtn).toBeDisabled();
    await blockDialog.getByRole("checkbox").check();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();
    await expect(
      blockDialog.getByRole("link", { name: "View application" }),
    ).toBeVisible();
    await expect(blockDialog.getByText("Fee request flagged")).toBeVisible();
    await expect(
      blockDialog.getByText("Blocked").first(),
    ).toBeVisible();
  });
});

test.describe("Discovery", () => {
  test("supports filtering India/Japan internships, opening details with safe external link, and mobile layout", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/discovery");

    await expect(
      page.getByRole("heading", { name: "Discovery", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("3 postings across 2 sources")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Backend Software Engineering Intern" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ゲームエンジン開発インターン" }),
    ).toBeVisible();

    // Filter India + Internships
    await page.getByRole("button", { name: /^India \(/ }).click();
    await page.getByRole("button", { name: /^Internships \(/ }).click();
    await expect(
      page.getByRole("button", { name: "Backend Software Engineering Intern" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "ゲームエンジン開発インターン" }),
    ).toHaveCount(0);

    // Switch to Japan + Internships
    await page.getByRole("button", { name: /^India \(/ }).click();
    await page.getByRole("button", { name: /^Japan \(/ }).click();
    await expect(
      page.getByRole("button", { name: "ゲームエンジン開発インターン" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Graduate Software Engineer" }),
    ).toHaveCount(0);

    // Open details drawer and verify external link attributes without navigating
    await page
      .getByRole("button", { name: "ゲームエンジン開発インターン" })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("C++ とレンダリングエンジンの開発"),
    ).toBeVisible();

    const extLink = dialog.getByRole("link", {
      name: /Open original listing/,
    });
    await expect(extLink).toHaveAttribute(
      "href",
      "https://boards.greenhouse.io/betajp/jobs/201",
    );
    await expect(extLink).toHaveAttribute("target", "_blank");
    await expect(extLink).toHaveAttribute("rel", /noopener/);
    await expect(extLink).toHaveAttribute("rel", /noreferrer/);

    await dialog
      .getByRole("button", { name: "Close discovered posting details" })
      .click();
    await expect(dialog).toHaveCount(0);

    // Mobile layout verification (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/discovery");
    await expect(
      page.getByRole("heading", { name: "Discovery", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});
