import fs from "node:fs";
import path from "node:path";
import { ROOT, wait } from "./wago.ts";
import { PROFESSIONS, WOWHEAD_RECIPES_FILE, gameRecipeFiles, hasTooManyMismatches, hasTrainerSource, recipeData, reportCheck, trainersOfRanks, writeRecipeData } from "./build-recipe-levels.ts";
import type { WowheadRecipe, WowheadRecipes } from "./build-recipe-levels.ts";
import { publicData } from "./public-data.ts";
import { BROWSER_USER_AGENT, WOWHEAD_CACHE_DIRECTORY, browserOf, cachedList, closeBrowser, isFresh } from "./wowhead.ts";
import type { ListRow, OpenBrowser } from "./wowhead.ts";

interface PageRecipe extends WowheadRecipe {
  id: number;
  name: string;
}

interface WowheadRank {
  id: number;
  rank: string;
  learnedAt: number;
  trainingCost: number;
}

interface SkillPage {
  recipes: PageRecipe[] | null;
  ranks: WowheadRank[];
}

interface WowheadRow {
  id: number;
  name: string;
  colors: number[];
  learnedat: number;
  trainingcost?: number;
  source?: number[];
  rank?: unknown;
}

interface WowheadWindow {
  g_listviews?: Record<string, { id: string; data?: WowheadRow[] }>;
}

const WOWHEAD_SKILL_URL = "https://www.wowhead.com/forever/skill=";
const WOWHEAD_SPELL_URL = "https://www.wowhead.com/forever/spell=";
const WOWHEAD_NPC_URL = "https://www.wowhead.com/forever/npc=";
const NO_LEARN_LEVEL = 9999;
const PAGE_SETTLE_MILLISECONDS = 6000;
const PAGE_PAUSE_MILLISECONDS = 4000;

function cacheFile(skillId: number): string {
  return path.join(WOWHEAD_CACHE_DIRECTORY, "skill-" + skillId + "-v4.json");
}

function readSkillPage(): SkillPage {
  const views = Object.values((window as unknown as WowheadWindow).g_listviews || {});
  const page: SkillPage = { recipes: null, ranks: [] };
  for (const view of views) {
    if (view.id === "recipes" && view.data) {
      page.recipes = view.data.map(function rowOf(row) {
        return { id: row.id, name: row.name, colors: row.colors, learnedAt: row.learnedat, trainingCost: row.trainingcost || 0, source: row.source || [] };
      });
    }
    if (view.id === "spells" && view.data) {
      page.ranks = view.data.filter(function isRank(row) {
        return typeof row.rank === "string";
      }).map(function rankOf(row) {
        return { id: row.id, rank: String(row.rank), learnedAt: row.learnedat, trainingCost: row.trainingcost || 0 };
      });
    }
  }
  return page;
}

async function professionPage(open: OpenBrowser, name: string, skillId: number): Promise<SkillPage> {
  const file = cacheFile(skillId);
  if (isFresh(file)) {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }
  const browser = await browserOf(open);
  const page = await browser.newPage({ userAgent: BROWSER_USER_AGENT });
  await page.goto(WOWHEAD_SKILL_URL + skillId, { waitUntil: "domcontentloaded", timeout: 60000 });
  await wait(PAGE_SETTLE_MILLISECONDS);
  const skillPage = await page.evaluate(readSkillPage);
  await page.close();
  if (skillPage.recipes === null || skillPage.recipes.length === 0) {
    throw new Error("No recipe list on Wowhead's " + name + " page");
  }
  fs.mkdirSync(WOWHEAD_CACHE_DIRECTORY, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(skillPage));
  await wait(PAGE_PAUSE_MILLISECONDS);
  return skillPage;
}

function idOf(row: ListRow): number {
  return row.id;
}

function nonEmpty(npcIds: number[], what: string, file: string): number[] {
  if (npcIds.length === 0) {
    throw new Error("No " + what + " on Wowhead's page; delete " + path.relative(WOWHEAD_CACHE_DIRECTORY, file) + " from the cache if the page didn't load");
  }
  return npcIds;
}

function taughtByFile(spellId: number | string): string {
  return path.join(WOWHEAD_CACHE_DIRECTORY, "spell-" + spellId + "-taught-by.json");
}

async function trainersOfSpell(open: OpenBrowser, spellId: number | string): Promise<number[]> {
  return (await cachedList(open, taughtByFile(spellId), WOWHEAD_SPELL_URL + spellId, "taught-by-npc")).map(idOf);
}

async function rankTrainers(open: OpenBrowser, name: string, rank: WowheadRank): Promise<number[]> {
  return nonEmpty(await trainersOfSpell(open, rank.id), "trainers for " + rank.rank + " " + name, taughtByFile(rank.id));
}

async function recipesTaughtBy(open: OpenBrowser, npcId: number): Promise<number[]> {
  const file = path.join(WOWHEAD_CACHE_DIRECTORY, "npc-" + npcId + "-teaches.json");
  return nonEmpty((await cachedList(open, file, WOWHEAD_NPC_URL + npcId, "teaches-recipe")).map(idOf), "recipes for trainer " + npcId, file);
}

function rankListsOf(ranks: Record<string, number[]>): number[][] {
  return Object.values(ranks);
}

function isTrainerRecipe(row: WowheadRecipe): boolean {
  return row.trainingCost > 0 || hasTrainerSource(row);
}

async function recipeTrainers(open: OpenBrowser, facts: WowheadRecipes): Promise<Record<string, number[]>> {
  const trainers: Record<string, number[]> = {};
  for (const npcId of trainersOfRanks(Object.values(facts.rankTrainers).flatMap(rankListsOf))) {
    for (const spellId of await recipesTaughtBy(open, npcId)) {
      if (facts.recipes[spellId] !== undefined) {
        trainers[spellId] = (trainers[spellId] || []).concat([npcId]);
      }
    }
  }
  for (const spellId of Object.keys(facts.recipes)) {
    if (trainers[spellId] === undefined && isTrainerRecipe(facts.recipes[spellId])) {
      const taughtBy = await trainersOfSpell(open, spellId);
      if (taughtBy.length > 0) {
        trainers[spellId] = taughtBy;
      }
    }
  }
  return trainers;
}

function hasLearnLevel(rank: WowheadRank): boolean {
  return rank.learnedAt < NO_LEARN_LEVEL;
}

function recipeFacts(row: PageRecipe): WowheadRecipe {
  return { colors: row.colors, learnedAt: row.learnedAt, trainingCost: row.trainingCost, source: row.source };
}

async function wowheadRecipes(): Promise<WowheadRecipes> {
  const open: OpenBrowser = { browser: null };
  const facts: WowheadRecipes = { ranks: {}, rankTrainers: {}, recipeTrainers: {}, recipes: {} };
  try {
    for (const name of Object.keys(PROFESSIONS)) {
      const skillPage = await professionPage(open, name, PROFESSIONS[name]);
      for (const row of skillPage.recipes || []) {
        facts.recipes[row.id] = recipeFacts(row);
      }
      facts.ranks[name] = {};
      facts.rankTrainers[name] = {};
      for (const rank of skillPage.ranks) {
        const rankName = rank.rank.trim();
        facts.ranks[name][rankName] = Math.max(facts.ranks[name][rankName] || 0, rank.trainingCost);
        if (hasLearnLevel(rank)) {
          facts.rankTrainers[name][rankName] = await rankTrainers(open, name, rank);
        }
      }
      console.error(name + ": " + (skillPage.recipes || []).length + " recipes and " + skillPage.ranks.length + " ranks on Wowhead");
    }
    facts.recipeTrainers = await recipeTrainers(open, facts);
    console.error("Trainers known for " + Object.keys(facts.recipeTrainers).length + " recipes");
  } finally {
    await closeBrowser(open);
  }
  return facts;
}

function keyedBlock(name: string, record: Record<string, unknown>): string {
  const entries = Object.keys(record).map(function entryLine(key) {
    return "    \"" + key + "\": " + JSON.stringify(record[key]);
  });
  return "  \"" + name + "\": {\n" + entries.join(",\n") + "\n  }";
}

function wowheadRecipesText(facts: WowheadRecipes): string {
  const blocks = ["  \"ranks\": " + JSON.stringify(facts.ranks), "  \"rankTrainers\": " + JSON.stringify(facts.rankTrainers), keyedBlock("recipeTrainers", facts.recipeTrainers), keyedBlock("recipes", facts.recipes)];
  return "{\n" + blocks.join(",\n") + "\n}\n";
}

async function main(): Promise<void> {
  const wowhead = await wowheadRecipes();
  const data = recipeData(publicData("recipes.js", "FOREVER_RECIPES"), publicData("crafting-items.js", "FOREVER_CRAFTING_ITEMS"), await gameRecipeFiles(), wowhead);
  reportCheck(data.check);
  if (hasTooManyMismatches(data.check)) {
    throw new Error("Too many recipes disagree with the game files; not writing " + path.relative(ROOT, WOWHEAD_RECIPES_FILE));
  }
  fs.writeFileSync(WOWHEAD_RECIPES_FILE, wowheadRecipesText(wowhead));
  console.error("Wrote " + Object.keys(wowhead.recipes).length + " Wowhead recipes to " + path.relative(ROOT, WOWHEAD_RECIPES_FILE));
  writeRecipeData(data, wowhead);
}

if (import.meta.main) {
  await main();
}
