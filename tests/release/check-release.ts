import path from "node:path";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";
import { CHARACTER_NAME, WOW_FILES } from "./fixtures.ts";
import { SETUP_FLOWS, pickFromPrivateFolder } from "./setup-flows.ts";
import { describeError, folderSeed, launchOptions, originOf, seedWowFolder, startServer } from "./site.ts";

const SITE_DIRECTORY = path.join(import.meta.dirname, "..", "..", "dist");
const TIMEOUT_MILLISECONDS = 20000;
const PHONE_SIZE = { width: 390, height: 844 };

function watchProblems(page: Page, origin: string, problems: string[]): void {
  page.on("pageerror", function pageError(error) {
    problems.push("page error: " + error.message);
  });
  page.on("console", function consoleMessage(message) {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      problems.push("console error: " + message.text());
    }
  });
  page.on("response", function response(answer) {
    if (answer.url().startsWith(origin) && answer.status() >= 400) {
      problems.push("missing file: " + answer.url().slice(origin.length) + " (" + answer.status() + ")");
    }
  });
}

async function checkGearPage(page: Page, origin: string): Promise<void> {
  await page.goto(origin + "/index.html");
  await page.locator("#character-name").filter({ hasText: CHARACTER_NAME }).waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.getByRole("heading", { name: "What to get next" }).waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.getByRole("heading", { name: "Your gear plan" }).waitFor({ timeout: TIMEOUT_MILLISECONDS });
}

async function checkBuyAndEnchantList(page: Page, origin: string): Promise<void> {
  await page.goto(origin + "/index.html");
  await page.getByRole("radio", { name: "Buy and enchant" }).check();
  await page.locator("#buy-list .buy-row").first().waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.getByRole("radio", { name: "All upgrades" }).check();
  await page.locator("#priority-list .priority").first().waitFor({ timeout: TIMEOUT_MILLISECONDS });
}

async function checkProfessionsPage(page: Page, origin: string): Promise<void> {
  await page.goto(origin + "/professions.html");
  await page.getByRole("heading", { name: "Professions", level: 1 }).waitFor({ timeout: TIMEOUT_MILLISECONDS });
  const makePlan = page.getByRole("button", { name: "Make a plan" });
  await makePlan.waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.locator("select").filter({ has: page.locator("option", { hasText: "First Aid" }) }).selectOption({ value: "First Aid" });
  await page.waitForFunction(function enabled() {
    return Array.from(document.querySelectorAll("button")).some(function isReady(button) {
      return button.textContent === "Make a plan" && !button.disabled;
    });
  }, null, { timeout: TIMEOUT_MILLISECONDS });
  await makePlan.click();
  await page.locator(".guide-stage h2").first().waitFor({ timeout: TIMEOUT_MILLISECONDS });
}

async function checkSettingsOnEveryPage(page: Page, origin: string): Promise<void> {
  for (const pageName of ["index.html", "professions.html", "crafting.html"]) {
    await page.goto(origin + "/" + pageName);
    await page.locator("#settings-button").click();
    await page.locator("#settings-dialog").getByText(CHARACTER_NAME).waitFor({ timeout: TIMEOUT_MILLISECONDS });
  }
}

async function checkCraftingPage(page: Page, origin: string): Promise<void> {
  await page.goto(origin + "/crafting.html");
  await page.getByRole("heading", { name: "Crafting", level: 1 }).waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.locator("#crafting-search").fill("Linen Bandage");
  await page.locator("#crafting-search-list").waitFor({ timeout: TIMEOUT_MILLISECONDS });
  await page.locator("#crafting-add-button").click();
  await page.locator(".crafting-entry").filter({ hasText: "Linen Bandage" }).first().waitFor({ timeout: TIMEOUT_MILLISECONDS });
}

async function checkCraftingPageOnPhone(page: Page, origin: string): Promise<void> {
  const size = page.viewportSize();
  await page.setViewportSize(PHONE_SIZE);
  try {
    await checkCraftingPage(page, origin);
  } finally {
    if (size !== null) {
      await page.setViewportSize(size);
    }
  }
}

async function checkLicences(page: Page, origin: string): Promise<void> {
  const answer = await page.request.get(origin + "/licences.txt");
  if (!answer.ok() || !(await answer.text()).includes("@vue/runtime-core")) {
    throw new Error("licences.txt lacks Vue's licence");
  }
}

function checkVersionStamp(html: string): string[] {
  if (process.env.EXPECT_STAMPED_VERSION === "1" && html.includes("__VERSION__")) {
    return ["the version wasn't stamped into the page"];
  }
  return [];
}

type PageCheck = (page: Page, origin: string) => Promise<void>;

async function runCheck(name: string, check: PageCheck, page: Page, origin: string, problems: string[]): Promise<void> {
  try {
    await check(page, origin);
    console.log("ok   " + name);
  } catch (error) {
    problems.push(name + ": " + describeError(error));
    console.log("FAIL " + name);
  }
}

async function main(): Promise<void> {
  const server = await startServer(SITE_DIRECTORY);
  const origin = originOf(server);
  const browser = await chromium.launch(launchOptions());
  const problems: string[] = [];
  try {
    const page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(TIMEOUT_MILLISECONDS);
    watchProblems(page, origin, problems);
    await page.goto(origin + "/index.html");
    await page.evaluate(seedWowFolder, folderSeed(WOW_FILES, []));
    await runCheck("gear page shows the addon's character", checkGearPage, page, origin, problems);
    problems.push(...checkVersionStamp(await page.content()));
    await runCheck("gear page lists what to buy and enchant, and goes back", checkBuyAndEnchantList, page, origin, problems);
    await runCheck("professions page makes a First Aid plan", checkProfessionsPage, page, origin, problems);
    await runCheck("crafting page plans a Linen Bandage", checkCraftingPage, page, origin, problems);
    await runCheck("settings open on every page", checkSettingsOnEveryPage, page, origin, problems);
    await runCheck("the licences of the bundled packages are there", checkLicences, page, origin, problems);
    await runCheck("crafting page adds with suggestions open on a phone", checkCraftingPageOnPhone, page, origin, problems);
    for (const flow of SETUP_FLOWS) {
      const context = await browser.newContext();
      await context.addInitScript(pickFromPrivateFolder);
      const setupPage = await context.newPage();
      setupPage.setDefaultTimeout(TIMEOUT_MILLISECONDS);
      watchProblems(setupPage, origin, problems);
      await runCheck(flow.name, flow.run, setupPage, origin, problems);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (problems.length > 0) {
    console.error("\nRelease check failed:\n" + problems.join("\n"));
    process.exitCode = 1;
    return;
  }
  console.log("\nRelease check passed");
}

main();
