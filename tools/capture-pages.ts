import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import { describeError, folderSeed, isInside, launchOptions, originOf, seedWowFolder, startServer } from "../tests/release/site.ts";
import type { FolderSeed } from "../tests/release/site.ts";

interface Site {
  label: string;
  directory: string;
}

interface Visit {
  page: Page;
  origin: string;
  folder: string;
  seed: FolderSeed;
}

const REPOSITORY = path.join(import.meta.dirname, "..");
const USAGE = "Usage: node tools/capture-pages.ts \"<WoW folder>\" <base site folder> <branch site folder> [output folder]";
const FROZEN_TIME = "2026-12-04T12:00:00Z";
const SETTLE_MILLISECONDS = 1200;
const LOAD_TIMEOUT = 30000;
const PLAN_TIMEOUT = 60000;
const CRAFTED_ITEMS = ["Linen Bandage", "Heavy Armor Kit", "Light Leather"];
export const FOLDER_FILES = [
  "Interface/AddOns/QuestieDB/QuestieDB_Forever.toc",
  "Interface/AddOns/QuestieDB/support/Forever/Zones/dungeons.lua",
  "Interface/AddOns/TradeSkillMaster/AppData.lua",
  "Interface/AddOns/TradeSkillMaster_AppHelper/AppData.lua",
  "Interface/AddOns/TradeSkillMaster/LibTSMData/Destroy/Disenchant.lua",
  "Interface/AddOns/TradeSkillMaster/LibTSMData/Item/NonDisenchantable.lua"
];
export const MADE_UP_SAVE: Record<string, string> = { "WTF/Account/Account1/SavedVariables/Upgradinator.lua": readFileSync(path.join(import.meta.dirname, "capture-save.lua"), "utf8") };
export const ENCHANTER_SAVE: Record<string, string> = { "WTF/Account/Account2/SavedVariables/Upgradinator.lua": readFileSync(path.join(import.meta.dirname, "capture-save-enchanter.lua"), "utf8") };

function pageHtml(): string {
  return document.body.innerHTML.replace(/ data-v-[a-z0-9]+=""/g, "");
}

function oneTagPerLine(html: string): string {
  return html.split("><").join(">\n<") + "\n";
}

async function capture(visit: Visit, name: string): Promise<void> {
  await visit.page.waitForTimeout(SETTLE_MILLISECONDS);
  await writeFile(path.join(visit.folder, name + ".html"), oneTagPerLine(await visit.page.evaluate(pageHtml)), "utf8");
}

async function gearPage(visit: Visit): Promise<void> {
  const page = visit.page;
  await page.goto(visit.origin + "/index.html");
  await capture(visit, "01-gear-first-visit");
  await page.evaluate(seedWowFolder, visit.seed);
  await page.reload();
  await page.locator("#character-name").waitFor({ timeout: LOAD_TIMEOUT });
  await capture(visit, "02-gear-loaded");
  await page.locator("#priority-list .pick-toggle").first().click();
  await page.locator("#priority-list .pick-toggle").nth(3).click();
  await capture(visit, "03-gear-two-picks");
  await page.locator("#lookahead-input").fill("6");
  await page.locator("#lookahead-input").dispatchEvent("change");
  await capture(visit, "04-gear-lookahead-6");
  await page.locator("#settings-button").click();
  await capture(visit, "05-gear-settings");
}

async function professionsPage(visit: Visit): Promise<void> {
  const page = visit.page;
  await page.goto(visit.origin + "/professions.html");
  const makePlan = page.getByRole("button", { name: /Make/ }).first();
  await makePlan.waitFor({ timeout: LOAD_TIMEOUT });
  await capture(visit, "06-professions-loaded");
  await makePlan.click();
  await page.locator(".guide-stage h2").first().waitFor({ timeout: PLAN_TIMEOUT });
  await capture(visit, "07-professions-plan");
  await page.locator(".guide-tabs button").nth(1).click();
  await page.locator(".guide-stage h2").first().waitFor({ timeout: PLAN_TIMEOUT });
  await capture(visit, "08-professions-profit");
}

async function craftingPage(visit: Visit): Promise<void> {
  const page = visit.page;
  await page.goto(visit.origin + "/crafting.html");
  await page.locator("#crafting-search").waitFor();
  for (const name of CRAFTED_ITEMS) {
    await page.locator("#crafting-search").fill(name);
    await page.locator("#crafting-add-button").click();
    await page.waitForTimeout(SETTLE_MILLISECONDS / 2);
  }
  await capture(visit, "09-crafting-list");
}

async function buyAndEnchantList(visit: Visit): Promise<void> {
  const page = visit.page;
  await page.goto(visit.origin + "/index.html");
  await page.locator("#character-name").waitFor({ timeout: LOAD_TIMEOUT });
  const listChoice = page.getByRole("radio", { name: "Buy and enchant" });
  if (await listChoice.count() === 0) {
    return;
  }
  await page.evaluate(seedWowFolder, folderSeed(ENCHANTER_SAVE, []));
  await page.reload();
  await page.locator("#character-name").waitFor({ timeout: LOAD_TIMEOUT });
  await listChoice.check();
  await page.locator("#buy-list .buy-row").first().waitFor({ timeout: LOAD_TIMEOUT });
  await capture(visit, "10-gear-buy-and-enchant");
}

const PAGE_STEPS = [gearPage, professionsPage, craftingPage, buyAndEnchantList];

export function folderFileOf(wowFolder: string): (relative: string) => string | null {
  return function folderFile(relative: string): string | null {
    if (FOLDER_FILES.indexOf(relative) === -1) {
      return null;
    }
    return path.join(wowFolder, relative);
  };
}

async function captureSite(browser: Browser, site: Site, wowFolder: string, outputFolder: string): Promise<string[]> {
  const folder = path.join(outputFolder, site.label);
  await mkdir(folder, { recursive: true });
  const server = await startServer(site.directory, folderFileOf(wowFolder));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const problems: string[] = [];
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(FROZEN_TIME));
    page.on("pageerror", function pageError(error) {
      problems.push(site.label + ": page error: " + error.message);
    });
    const visit: Visit = { page: page, origin: originOf(server), folder: folder, seed: folderSeed(MADE_UP_SAVE, FOLDER_FILES) };
    for (const step of PAGE_STEPS) {
      try {
        await step(visit);
      } catch (error) {
        problems.push(site.label + ": " + step.name + ": " + describeError(error));
      }
    }
  } finally {
    await context.close();
    server.close();
  }
  return problems;
}

async function capturedNames(folder: string): Promise<string[]> {
  return (await readdir(folder)).filter(function isCapture(name) { return name.endsWith(".html"); });
}

async function readCapture(outputFolder: string, site: Site, name: string): Promise<string | null> {
  try {
    return await readFile(path.join(outputFolder, site.label, name), "utf8");
  } catch {
    return null;
  }
}

async function comparison(outputFolder: string, base: Site, branch: Site, name: string): Promise<string> {
  const before = await readCapture(outputFolder, base, name);
  const after = await readCapture(outputFolder, branch, name);
  if (before === null) {
    return "missing " + name + " in " + base.label;
  }
  if (after === null) {
    return "missing " + name + " in " + branch.label;
  }
  if (before === after) {
    return "same    " + name;
  }
  return "differs " + name;
}

async function differences(outputFolder: string, base: Site, branch: Site): Promise<string[]> {
  const names = new Set([...await capturedNames(path.join(outputFolder, base.label)), ...await capturedNames(path.join(outputFolder, branch.label))]);
  const lines: string[] = [];
  for (const name of Array.from(names).sort()) {
    lines.push(await comparison(outputFolder, base, branch, name));
  }
  return lines;
}

async function main(): Promise<void> {
  const [wowFolder, baseSite, branchSite] = process.argv.slice(2);
  const outputFolder = path.resolve(process.argv[5] || path.join(os.tmpdir(), "upgradinator-captures"));
  if (!wowFolder || !baseSite || !branchSite) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (isInside(outputFolder, REPOSITORY)) {
    console.error("The captures hold data from your WoW folder: write them outside the repository.");
    process.exitCode = 1;
    return;
  }
  const base: Site = { label: "base", directory: path.resolve(baseSite) };
  const branch: Site = { label: "branch", directory: path.resolve(branchSite) };
  const browser = await chromium.launch(launchOptions());
  const problems: string[] = [];
  try {
    for (const site of [base, branch]) {
      problems.push(...await captureSite(browser, site, wowFolder, outputFolder));
    }
  } finally {
    await browser.close();
  }
  console.log((await differences(outputFolder, base, branch)).join("\n"));
  console.log("\nCaptures in " + outputFolder);
  if (problems.length > 0) {
    console.error("\n" + problems.join("\n"));
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await main();
}
