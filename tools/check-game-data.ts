import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIRECTORY, dataGlobal } from "./public-data.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";
import type { Item } from "../web/src/types.ts";

export interface GameData {
  items: Item[];
  recipes: Recipe[];
  craftingItems: Record<string, unknown>;
  others: Record<string, number>;
}

const LARGEST_DROP = 0.05;
const COMMITTED_DATA = "web/public/data/";
const GIT_OUTPUT_LIMIT = 256 * 1024 * 1024;

function missingReagentIds(data: GameData): Set<number> {
  const missing = new Set<number>();
  for (const recipe of data.recipes) {
    for (const [itemId] of recipe.reagents) {
      if (data.craftingItems[itemId] === undefined) {
        missing.add(itemId);
      }
    }
  }
  return missing;
}

function reagentProblems(recipe: Recipe, data: GameData, knownGaps: Set<number>): string[] {
  const problems: string[] = [];
  for (const [itemId, quantity] of recipe.reagents) {
    if (!(quantity > 0)) {
      problems.push("Recipe " + recipe.id + " needs " + quantity + " of item " + itemId + ".");
    }
    if (data.craftingItems[itemId] === undefined && !knownGaps.has(itemId)) {
      problems.push("Recipe " + recipe.id + " needs item " + itemId + ", which crafting-items.js doesn't list.");
    }
  }
  return problems;
}

function recipeProblems(data: GameData, knownGaps: Set<number>): string[] {
  const problems: string[] = [];
  for (const recipe of data.recipes) {
    problems.push(...reagentProblems(recipe, data, knownGaps));
    if (!(recipe.quantity >= 1)) {
      problems.push("Recipe " + recipe.id + " makes " + recipe.quantity + " items.");
    }
  }
  return problems;
}

function itemProblems(items: Item[]): string[] {
  if (items.length === 0) {
    return ["items.js has no items."];
  }
  const seen = new Set<number>();
  const problems: string[] = [];
  for (const item of items) {
    if (seen.has(item.id)) {
      problems.push("Item " + item.id + " is listed more than once.");
    }
    seen.add(item.id);
  }
  return problems;
}

interface Count {
  name: string;
  before: number;
  now: number;
}

function itemsWithSource(items: Item[]): number {
  let count = 0;
  for (const item of items) {
    if ((item.sources || []).length > 0) {
      count += 1;
    }
  }
  return count;
}

function sourceCount(items: Item[], type: string): number {
  let count = 0;
  for (const item of items) {
    for (const source of item.sources || []) {
      if (source.type === type) {
        count += 1;
      }
    }
  }
  return count;
}

function otherCounts(now: GameData, before: GameData): Count[] {
  return Object.keys(before.others).map(function countOf(name) {
    return { name: name, before: before.others[name], now: now.others[name] || 0 };
  });
}

function counts(now: GameData, before: GameData): Count[] {
  return [
    { name: "Items", before: before.items.length, now: now.items.length },
    { name: "Recipes", before: before.recipes.length, now: now.recipes.length },
    { name: "Crafting items", before: Object.keys(before.craftingItems).length, now: Object.keys(now.craftingItems).length },
    { name: "Items with a source", before: itemsWithSource(before.items), now: itemsWithSource(now.items) },
    { name: "Quest rewards", before: sourceCount(before.items, "quest"), now: sourceCount(now.items, "quest") },
    { name: "Crafted items", before: sourceCount(before.items, "craft"), now: sourceCount(now.items, "craft") }
  ].concat(otherCounts(now, before));
}

function gapCount(now: GameData, before: GameData): Count {
  return { name: "Reagents crafting-items.js lacks", before: missingReagentIds(before).size, now: missingReagentIds(now).size };
}

function isLargeDrop(count: Count): boolean {
  return count.before > 0 && count.now < count.before * (1 - LARGEST_DROP);
}

function dropText(count: Count): string {
  return count.name + " fell from " + count.before + " to " + count.now + ".";
}

export function gameDataProblems(now: GameData, before: GameData | null): string[] {
  let knownGaps = new Set<number>();
  if (before !== null) {
    knownGaps = missingReagentIds(before);
  }
  const problems = recipeProblems(now, knownGaps).concat(itemProblems(now.items));
  if (before !== null) {
    problems.push(...counts(now, before).filter(isLargeDrop).map(dropText));
  }
  return problems;
}

function changeText(count: Count): string {
  const change = count.now - count.before;
  let sign = "";
  if (change > 0) {
    sign = "+";
  }
  return count.name + " " + count.now + " (" + sign + change + ")";
}

export function gameDataSummary(now: GameData, before: GameData): string {
  return counts(now, before).concat([gapCount(now, before)]).map(changeText).join(", ");
}

function dungeonQuestCount(dungeons: { questIds: number[] }[]): number {
  let count = 0;
  for (const dungeon of dungeons) {
    count += dungeon.questIds.length;
  }
  return count;
}

function otherData(read: (fileName: string) => string | null): Record<string, number> {
  const others: Record<string, number> = {};
  const quests = read("quests.js");
  if (quests !== null) {
    others["Elite quests"] = dataGlobal(quests, "FOREVER_ELITE_QUEST_IDS").length;
  }
  const dungeons = read("dungeons.js");
  if (dungeons !== null) {
    others["Dungeons"] = dataGlobal(dungeons, "FOREVER_DUNGEONS").length;
    others["Dungeon quests"] = dungeonQuestCount(dataGlobal(dungeons, "FOREVER_DUNGEONS"));
  }
  const zones = read("zones.js");
  if (zones !== null) {
    others["Zones"] = Object.keys(dataGlobal(zones, "FOREVER_ZONES")).length;
  }
  const levels = read("recipe-levels.js");
  if (levels !== null) {
    others["Recipe levels"] = Object.keys(dataGlobal(levels, "FOREVER_RECIPE_LEVELS")).length;
  }
  return others;
}

function gameDataFrom(read: (fileName: string) => string | null): GameData | null {
  const items = read("items.js");
  const recipes = read("recipes.js");
  const craftingItems = read("crafting-items.js");
  if (items === null || recipes === null || craftingItems === null) {
    return null;
  }
  return { items: dataGlobal(items, "FOREVER_ITEMS"), recipes: dataGlobal(recipes, "FOREVER_RECIPES"), craftingItems: dataGlobal(craftingItems, "FOREVER_CRAFTING_ITEMS"), others: otherData(read) };
}

function rebuiltFile(fileName: string): string | null {
  const filePath = path.join(DATA_DIRECTORY, fileName);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return fs.readFileSync(filePath, "utf8");
}

function committedFile(fileName: string): string | null {
  try {
    return execFileSync("git", ["show", "HEAD:" + COMMITTED_DATA + fileName], { encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT });
  } catch {
    return null;
  }
}

function main(): void {
  const now = gameDataFrom(rebuiltFile) as GameData;
  const before = gameDataFrom(committedFile);
  if (before !== null) {
    console.log(gameDataSummary(now, before));
  }
  const problems = gameDataProblems(now, before);
  for (const problem of problems) {
    console.error(problem);
  }
  if (problems.length > 0) {
    console.error(problems.length + " problems in the rebuilt game data: it isn't released.");
    process.exit(1);
  }
  console.log("The rebuilt game data holds together.");
}

if (import.meta.main) {
  main();
}
