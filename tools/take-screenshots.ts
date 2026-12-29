import path from "node:path";
import { chromium } from "playwright-core";
import type { BrowserContext, Page } from "playwright-core";
import { ENCHANTER_SAVE, FOLDER_FILES, MADE_UP_SAVE, folderFileOf } from "./capture-pages.ts";
import { folderSeed, launchOptions, originOf, seedWowFolder, startServer } from "../tests/release/site.ts";
import { NEWEST_ADDON_VERSION } from "../web/src/addon.ts";

const USAGE = "Usage: node tools/take-screenshots.ts \"<WoW folder>\" <version> [portrait.png] [race]\nBuild the site first (npm run build).";
const REPOSITORY = path.join(import.meta.dirname, "..");
const SITE = path.join(REPOSITORY, "dist");
const IMAGES = path.join(REPOSITORY, "docs/images");
const VIEWPORT = { width: 1600, height: 900 };
const LOAD_TIMEOUT = 30000;
const SETTLE_MILLISECONDS = 1500;
const PLANNED_SLOTS = [0, 1, 3, 5];
const TARGET_SKILL = "225";
const CRAFTED_ITEM = "Dusky Leather Leggings";
const LIST_HEADING = "#priorities h2";

interface Shot {
  page: Page;
  origin: string;
  version: string;
  save: Record<string, string>;
}

function saveOfToday(race: string | undefined): Record<string, string> {
  const files: Record<string, string> = {};
  for (const file of Object.keys(MADE_UP_SAVE)) {
    let text = MADE_UP_SAVE[file].replace(/\["savedAt"\] = \d+/, "[\"savedAt\"] = " + Math.floor(Date.now() / 1000));
    text = text.replace(/\["addonVersion"\] = "[^"]*"/, "[\"addonVersion\"] = \"" + NEWEST_ADDON_VERSION + "\"");
    if (race !== undefined) {
      text = text.replace(/\["raceName"\] = "[^"]*"/, "[\"raceName\"] = \"" + race + "\"");
    }
    files[file] = text;
  }
  return files;
}

async function save(shot: Shot, name: string, showFrom = "body"): Promise<void> {
  await shot.page.locator(showFrom).evaluate(function toTop(element) {
    element.scrollIntoView({ block: "start" });
  });
  await shot.page.mouse.move(0, 0);
  await shot.page.waitForTimeout(SETTLE_MILLISECONDS);
  await shot.page.locator(".version-tag").evaluate(function stamp(tag, version) {
    tag.textContent = version;
  }, shot.version);
  await shot.page.screenshot({ path: path.join(IMAGES, "screenshot-" + name + ".png") });
}

async function gear(shot: Shot): Promise<void> {
  const page = shot.page;
  await page.goto(shot.origin + "/index.html");
  await page.evaluate(seedWowFolder, folderSeed(shot.save, FOLDER_FILES));
  await page.reload();
  await page.locator("#character-name").waitFor({ timeout: LOAD_TIMEOUT });
  await page.locator(".zone-choice").first().click();
  for (const position of PLANNED_SLOTS) {
    await page.locator("#priority-list .pick-toggle").nth(position).click();
  }
  await save(shot, "gear");
}

async function professions(shot: Shot): Promise<void> {
  const page = shot.page;
  await page.goto(shot.origin + "/professions.html");
  const makePlan = page.getByRole("button", { name: /Make/ }).first();
  await makePlan.waitFor({ timeout: LOAD_TIMEOUT });
  await page.getByLabel("To skill").fill(TARGET_SKILL);
  await makePlan.click();
  await page.locator(".guide-tabs button").nth(1).waitFor({ timeout: LOAD_TIMEOUT });
  await page.locator(".guide-stage h2").first().waitFor({ timeout: LOAD_TIMEOUT });
  await save(shot, "professions");
}

async function crafting(shot: Shot): Promise<void> {
  const page = shot.page;
  await page.goto(shot.origin + "/crafting.html");
  await page.locator("#crafting-search").waitFor({ timeout: LOAD_TIMEOUT });
  await page.waitForTimeout(SETTLE_MILLISECONDS);
  await page.locator("#crafting-search").fill(CRAFTED_ITEM);
  await page.locator("#crafting-add-button").click();
  await save(shot, "crafting");
}

async function buyAndEnchant(shot: Shot): Promise<void> {
  const page = shot.page;
  await page.goto(shot.origin + "/index.html");
  await page.evaluate(seedWowFolder, folderSeed(ENCHANTER_SAVE, []));
  await page.reload();
  await page.getByRole("radio", { name: "Buy and enchant" }).check({ timeout: LOAD_TIMEOUT });
  await page.locator("#buy-list .buy-row").first().waitFor({ timeout: LOAD_TIMEOUT });
  await save(shot, "buy-and-enchant", LIST_HEADING);
}

async function usePortrait(context: BrowserContext, portrait: string | undefined): Promise<void> {
  if (portrait === undefined) {
    return;
  }
  await context.route("https://render.worldofwarcraft.com/**/character/**", function answerWithPortrait(route) {
    return route.fulfill({ path: portrait, contentType: "image/png" });
  });
}

async function main(): Promise<void> {
  const [wowFolder, version, portrait, race] = process.argv.slice(2);
  if (!wowFolder || !version) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  const server = await startServer(SITE, folderFileOf(wowFolder));
  const browser = await chromium.launch(launchOptions());
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: "dark" });
    await usePortrait(context, portrait);
    const page = await context.newPage();
    const shot: Shot = { page: page, origin: originOf(server), version: version, save: saveOfToday(race) };
    for (const takeShot of [gear, professions, crafting, buyAndEnchant]) {
      await takeShot(shot);
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log("Wrote the gear, professions, crafting and Buy and enchant screenshots to docs/images. Look at them before committing.");
}

if (import.meta.main) {
  await main();
}
