import { expect, test } from "@playwright/test";

test.skip(process.env.E2E_TEMP_PROFILE !== "true", "Requires the isolated project test runner");

test.beforeEach(async ({ request }) => {
  // The runner assigns a fresh temporary profile directory for this suite.
  const response = await request.get("/api/profile");
  const { revision } = (await response.json()).data;
  if (revision) await request.delete("/api/profile", { data: { revision, confirm: true } });
});

test("profile reviews synthetic resume, preserves corrections on reimport and clears only on confirmation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Profile" }).click();
  const upload = () => page.locator('input[type="file"]').setInputFiles({
    name: "synthetic.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic Person\nSkills: SQL"),
  });
  await upload();
  const save = page.getByRole("button", { name: "Save approved profile" });
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  const reject = page.getByRole("button", { name: "Reject", exact: true });
  await expect(page.getByRole("button", { name: "4. Confirm" })).toBeDisabled();
  await page.getByRole("button", { name: /Name · Synthetic Person/ }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Edited Person");
  await approve.first().click();
  await reject.last().click();
  await page.getByRole("button", { name: "3. Preferences" }).click();
  await page.getByLabel("Search countries").fill("India");
  await page.getByRole("button", { name: "Add India (IN)" }).click();
  await page.getByLabel("Monthly internship stipend").first().fill("22000");
  await page.getByLabel("IN monthlyStipend currency").fill("INR");
  await page.getByRole("button", { name: "4. Confirm" }).click();
  await save.click();
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "2. Review profile" }).click();
  await expect(page.getByRole("region", { name: "Skills" })).toHaveCount(0);
  await page.getByRole("button", { name: "3. Preferences" }).click();
  await expect(page.getByLabel("Monthly internship stipend").first()).toHaveValue("22000");
  await page.getByRole("button", { name: "1. Import" }).click();
  await upload();
  await expect(page.getByText("2 new suggestions.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Name · Edited Person/ })).toBeVisible();
  await reject.last().click();
  await reject.nth(1).click();
  await page.getByLabel("New entry section").selectOption("Availability");
  await page.getByRole("button", { name: "Add entry" }).click();
  await page.getByRole("textbox", { name: "Availability", exact: true }).fill("Summer 2027");
  await page.getByRole("article").filter({ hasText: "Availability" }).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "4. Confirm" }).click();
  await save.click();
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "2. Review profile" }).click();
  await page.getByRole("button", { name: /Availability · Summer/ }).click();
  await expect(page.getByRole("textbox", { name: "Availability", exact: true })).toHaveValue("Summer 2027");
  const clear = page.getByRole("button", { name: "Clear profile" });
  page.once("dialog", dialog => dialog.dismiss());
  await clear.click();
  await expect(page.getByRole("textbox", { name: "Availability", exact: true })).toHaveValue("Summer 2027");
  page.once("dialog", dialog => dialog.accept());
  await clear.click();
  await expect(page.getByText("Profile cleared.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "3. Preferences" }).click();
  await expect(page.getByLabel("Monthly internship stipend")).toHaveCount(0);
  await expect(page.locator("textarea")).toHaveCount(0);
});

test("manual profile and later preference edits on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/profile");
  await page.getByRole("button", { name: "Enter manually" }).click();
  await page.getByRole("button", { name: "Add entry" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Synthetic Person");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const save = page.getByRole("button", { name: "Save approved profile" });
  await page.getByRole("button", { name: "4. Confirm" }).click();
  await save.click();
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "3. Preferences" }).click();
  for (const name of ["Canada","Singapore"]) {
    await page.getByLabel("Search countries").fill(name);
    await page.getByRole("button", { name: "Add " + name + " (" }).click();
  }
  await page.getByRole("button", { name: "Move up" }).last().click();
  await page.getByLabel("Consider remote roles worldwide").check();
  await page.getByLabel("Willing to relocate").last().selectOption("no");
  await page.getByRole("button", { name: "4. Confirm" }).click();
  await save.click();
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "3. Preferences" }).click();
  await expect(page.getByLabel("Consider remote roles worldwide")).toBeChecked();
  await expect(page.getByLabel("Willing to relocate").last()).toHaveValue("no");
  await expect(page.getByLabel("Willing to relocate").first()).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Clear profile" }).click();
  await expect(page.getByText("Profile cleared.")).toBeVisible();
});

import { engineering } from "../test/engineering";

test("grouped review, split, merge, chip removal, bulk approval and structured reimport", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.goto("/profile");
  const upload = () => page.locator('input[type="file"]').setInputFiles({
    name: "engineering.txt", mimeType: "text/plain", buffer: Buffer.from(engineering),
  });
  const click = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();
  await upload();
  await expect(page.getByText("0 of 9 reviewed · 9 pending")).toBeVisible();
  await click(/Northbridge Institute/);
  await click(/Juniper Systems/);
  await click(/Orbit Board/);
  await click(/technical skills/);
  if (process.env.E2E_CAPTURE_SCREENSHOTS === "true") {
    await page.screenshot({ fullPage: true, path: "artifacts/screenshots/profile-grouped.png" });
    for (const section of ["Education", "Experience", "Projects", "Skills"]) {
      await page.getByRole("region", { name: section, exact: true }).screenshot({
        path: "artifacts/screenshots/profile-" + section.toLowerCase() + ".png",
      });
    }
  }
  const exp = page.getByRole("region", { name: "Experience" });
  await exp.getByRole("button", { name: "Split into two" }).click();
  await expect(exp.getByRole("article")).toHaveCount(2);
  await exp.getByLabel("Merge with").first().selectOption({ index: 1 });
  await exp.getByRole("button", { name: "Merge", exact: true }).first().click();
  await expect(exp.getByRole("article")).toHaveCount(1);
  await expect(exp.getByLabel("Responsibilities")).toHaveValue(/with a cache/);
  await click("Remove SQL");
  await page.getByLabel("Company", { exact: true }).fill("Edited Studio");
  for (const control of await page.getByRole("button", { name: "Approve section" }).all()) await control.click();
  await click("3. Preferences");
  await click("Back");
  await expect(page.getByLabel("Company", { exact: true })).toHaveValue("Edited Studio");
  await click("4. Confirm");
  await click("Save approved profile");
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await upload();
  await expect(page.getByText(/2 new suggestions/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Edited Studio/ })).toBeVisible();
});

test("optional public GitHub review keeps manual fields and requires selection and approval", async ({ page }) => {
  const calls: string[] = [];
  const info = { id: "sample-dev/board", url: "https://github.com/sample-dev/board",
    updated: "2026-12-01T00:00:00Z", fork: true, archived: true, language: "Python", description: "<script>inert</script>" };
  await page.route("**/api/profile/github", async route => {
    const body = route.request().postDataJSON();
    calls.push(body.action);
    expect(body.login).toBe("sample-dev");
    if (body.action === "list") {
      await route.fulfill({ json: { data: { user: { login: "sample-dev", name: null, public_repos: 1 }, repos: [info], more: false } } });
    } else {
      expect(body.id).toBe(info.id);
      await route.fulfill({ json: { data: { info, warnings: ["README missing"], evidence: {
        source: "github", reference: info.url, retrievedAt: info.updated, login: "sample-dev", fork: true,
        archived: true, attribution: "unknown", commits: [], confirmedExperience: [],
        signals: [{ file: "languages", technology: "Python", type: "repository language", bytes: 42 }],
      } } } });
    }
  });
  await page.goto("/profile");
  const click = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "synthetic.txt", mimeType: "text/plain",
    buffer: Buffer.from("https://github.com/sample-dev\nProjects\nBoard | 2025\nStack: Rust\n- Built a demo.") });
  await click(/Board.*2025/);
  await page.getByLabel("Subtitle", { exact: true }).fill("Manual correction");
  for (const control of await page.getByRole("button", { name: "Approve section" }).all()) await control.click();
  await click("1. Import");
  await click("Use @sample-dev");
  expect(calls).toEqual([]);
  await click("Connect GitHub");
  await page.getByRole("checkbox", { name: info.id }).check();
  expect(calls).toEqual(["list"]);
  await click("Analyze selected (1)");
  await expect(page.getByText("README missing")).toBeVisible();
  await expect(page.getByText(/subtitle · Manual correction/)).toBeVisible();
  await click("Link for review");
  const project = page.getByRole("region", { name: "Projects" });
  await project.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(project.getByLabel("Subtitle")).toHaveValue("Manual correction");
  await expect(project.getByLabel("Repository Url")).toHaveValue("");
  await click("1. Import");
  await click("Analyze selected (1)");
  await page.getByRole("checkbox", { name: "Python" }).check();
  await click("Link for review");
  await expect(page.getByRole("button", { name: "4. Confirm" })).toBeDisabled();
  await project.getByRole("button", { name: "Approve", exact: true }).click();
  await click("4. Confirm");
  await click("Save approved profile");
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await click("Use @sample-dev");
  await click("Connect GitHub");
  await page.getByRole("checkbox", { name: info.id }).check();
  await click("Analyze selected (1)");
  await expect(page.getByText("Already linked or pending review.")).toBeVisible();
  await click("2. Review profile");
  await click(/Board.*2025/);
  await expect(project.getByLabel("Subtitle")).toHaveValue("Manual correction");
  await expect(project.getByLabel("Technologies")).toHaveValue("Rust\nPython");
  await project.getByText(/Source evidence/).click();
  await expect(project.getByText("Candidate confirmed · Python")).toBeVisible();
  await project.getByRole("checkbox", { name: "Python" }).uncheck();
  await expect(project.getByLabel("Technologies")).toHaveValue("Rust");
  await project.getByRole("button", { name: "Approve", exact: true }).click();
  await click("4. Confirm");
  await click("Save approved profile");
  await expect(page.getByText("Profile saved locally.")).toBeVisible();
  await page.reload();
  await click("2. Review profile");
  await click(/Board.*2025/);
  await expect(project.getByRole("checkbox", { name: "Python" })).not.toBeChecked();
  await expect(project.getByLabel("Technologies")).toHaveValue("Rust");
});

test("discovery matches use only current approved profile data and remain private", async ({ page, request }) => {
  await page.goto("/discovery");
  await page.getByRole("button", { name: "My matches" }).click();
  await expect(page.getByText(/Save approved entries/)).toBeVisible();
  const project = { kind: "Projects", details: { name: "Synthetic Map", technologies: ["Backend"] },
    evidence: [{ source: "manual", reference: "Fixture" }], method: "manual",
    basis: "self-reported", sharing: "private", review: "approved" };
  const profile = { version: 2, claims: [], entities: [project], preferences: { IN: {}, JP: {} } };
  const saved = await request.put("/api/profile", { data: { revision: null, profile } });
  expect(saved.ok()).toBeTruthy();
  await page.getByRole("button", { name: "All discovered jobs" }).click();
  await page.getByRole("button", { name: "My matches" }).click();
  const card = page.getByRole("article").filter({ hasText: "Backend Software Engineering Intern" });
  await expect(card.getByText("RECOMMENDED")).toBeVisible();
  await card.getByText("Why this ranking?").click();
  await expect(card.getByText(/Project — Synthetic Map/)).toBeVisible();
  for (const path of ["overview", "jobs", "jobs/1"]) {
    expect(await (await request.get("/api/discovery/" + path)).text()).not.toContain("Synthetic Map");
  }
  project.details.technologies = ["Redis"];
  const updated = await request.put("/api/profile", { data: { revision: (await saved.json()).data.revision, profile } });
  expect(updated.ok()).toBeTruthy();
  const result = await (await request.get("/api/profile/matches")).json();
  expect(result.data.items.find((item: { company: string }) => item.company === "Alpha India").decision).toBe("WATCHLIST");
});

import { synthetic } from "../test/synthetic-matching";

test("company explorer filters, edits, saves, dismisses and clears local drafts",async({page,request})=>{
  await page.setViewportSize({width:1440,height:960});
  const saved=await request.put("/api/profile",{data:{revision:null,profile:synthetic}});
  expect(saved.ok()).toBeTruthy();
  await page.goto("/explore");
  const cards=page.getByRole("article");
  await expect(cards.first()).toBeVisible();
  const shot=async(name:string)=>{
    if(process.env.E2E_CAPTURE_SCREENSHOTS==="true") await page.screenshot({path:"artifacts/hunter/"+name+".png"});
  };
  await shot("companies");
  const name=await cards.first().getByRole("heading").innerText();
  await cards.first().getByText("Prepare approach").click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("What you could contribute");
  await shot("brief");
  await dialog.getByRole("textbox").fill("Local synthetic draft");
  await dialog.getByText("Save brief").click();
  await expect(dialog.getByRole("status")).toContainText("saved locally");
  await dialog.getByLabel("Close brief").click();
  await page.reload();
  await page.getByRole("button",{name:/^Saved /}).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(name);
  await cards.getByText("Prepare approach").click();
  await expect(dialog.getByRole("textbox")).toHaveValue("Local synthetic draft");
  await dialog.getByLabel("Close brief").click();
  await cards.getByText("Dismiss").click();
  await expect(cards).toHaveCount(0);
  await page.getByRole("button",{name:/^Dismissed /}).click();
  await cards.getByText("Restore").click();
  await expect(cards).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:/^Exploratory /}).click();
  await page.getByLabel("Company country").selectOption("JP");
  await expect(cards.first()).toContainText("Japan");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await shot("mobile");
  const deleted=await request.delete("/api/profile",{data:{revision:(await saved.json()).data.revision,confirm:true}});
  expect(deleted.ok()).toBeTruthy();
  expect(await (await request.get("/api/profile/explore")).text()).not.toContain("Local synthetic draft");
});

import {student} from "../test/pack-samples";
test("prepare from a match, edit, export, review and track separately from demo records",async({page,request})=>{
  await page.setViewportSize({width:1440,height:960});
  expect((await request.put("/api/profile",{data:{revision:null,profile:student}})).ok()).toBeTruthy();
  const shot=async(name:string)=>{
    if(process.env.E2E_CAPTURE_SCREENSHOTS==="true")await page.screenshot({path:"artifacts/preparation/"+name+".png"});
  };
  const click=async(name:string)=>page.getByRole("button",{name,exact:true}).click();
  await page.goto("/discovery");
  await click("My matches");
  const match=page.getByRole("article").filter({hasText:"Backend Software Engineering Intern"});
  await match.getByText("Prepare Application").click();
  await expect(page.getByLabel("Resume editor")).toHaveValue(/Queue Notes/);
  await shot("workspace");
  await click("Compare with base");
  await expect(page.getByText("Base resume",{exact:true})).toBeVisible();
  await click("Compare with base");
  const download=page.waitForEvent("download");
  await click("Download PDF");
  expect((await download).suggestedFilename()).toBe("resume.pdf");
  await click("Cover letter");
  await page.getByLabel("Cover letter editor").fill("A local edit for Alpha India.");
  await click("Save version");
  await expect(page.getByText("Saved privately.")).toBeVisible();
  await page.reload();
  await click("Cover letter");
  await expect(page.getByLabel("Cover letter editor")).toHaveValue("A local edit for Alpha India.");
  await click("Answers");
  await expect(page.getByLabel("Work authorization")).toHaveValue("");
  await click("Review & track");
  const ready=page.getByRole("button",{name:"Mark ready for review"});
  await expect(ready).toBeDisabled();
  for(const box of await page.getByRole("checkbox").all())await box.check();
  await ready.click();
  await expect(page.getByText("Return to draft to edit")).toBeVisible();
  await shot("review");
  page.once("dialog",d=>d.accept());
  await click("Record external submission");
  await expect(page.getByText("Assessment",{exact:true})).toBeVisible();
  await page.goto("/discovery");
  await expect(page.getByText("Previously submitted").first()).toBeVisible();
  await click("My matches");
  await expect(match).toContainText("ALREADY APPLIED");
  await match.getByText("Prepare Application").click();
  await expect(page.getByText(/workspace · Submitted/)).toBeVisible();
  expect((await (await request.get("/api/preparation")).json()).items.length).toBe(1);
  await page.goto("/applications");
  await expect(page.getByText(/Alpha India · Backend/)).toBeVisible();
  await page.getByText("Record an outside application").click();
  await page.getByLabel("Employer",{exact:true}).fill("Example");
  await page.getByLabel("Role",{exact:true}).fill("Junior designer");
  await page.getByLabel(/Already submitted on/).fill("2026-01-01");
  page.once("dialog",d=>d.accept());
  await click("Create private record");
  await expect(page.getByText(/workspace · Submitted/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.goto("/explore");
  await page.getByLabel("Search companies").fill("Pixxel");
  await click("Prepare approach");
  await click("Prepare Application · outreach");
  await click("Introduction");
  await expect(page.getByLabel("Introduction editor")).toHaveValue(/Pixxel/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await shot("mobile");
  await click("Review & track");
  await expect(page.getByText("Record previous contact")).toBeVisible();
  await expect(page.getByText("Record external submission")).toHaveCount(0);
});

test("career goals and task review persist without a resume",async({page})=>{
  await page.goto("/career");
  await page.getByRole("button",{name:"Edit goal"}).click();
  await page.getByLabel("Roles or interests").fill("GIS");
  await page.getByLabel("I need work now").check();
  await page.getByRole("button",{name:"Save goal"}).click();
  await expect(page.getByText("Explore · GIS")).toBeVisible();
  await page.getByLabel("Day 1 status").selectOption("Done");
  await expect(page.getByText("1 of 7 completed")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Day 1 status")).toHaveValue("Done");
  await page.getByLabel("Day 1 status").selectOption("Irrelevant");
  await expect(page.getByText("0 of 7 completed")).toBeVisible();
  const today=page.getByRole("heading",{name:"Today’s action"}).locator("..").locator("p").first();
  const before=await today.innerText();
  await page.getByRole("button",{name:"Mark today’s action done"}).click();
  await expect(today).not.toHaveText(before);
  await page.reload();
  await expect(page.getByLabel("Day 2 status")).toHaveValue("Done");
  await expect(today).not.toHaveText(before);
});
