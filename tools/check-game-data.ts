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

function counts(now: GameData, before: GameData): Count[] {
  return [
    { name: "Items", before: before.items.length, now: now.items.length },
    { name: "Recipes", before: before.recipes.length, now: now.recipes.length },
    { name: "Crafting items", before: Object.keys(before.craftingItems).length, now: Object.keys(now.craftingItems).length }
  ];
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
  return count.name.toLowerCase() + " " + count.now + " (" + sign + change + ")";
}

export function gameDataSummary(now: GameData, before: GameData): string {
  const text = counts(now, before).concat([gapCount(now, before)]).map(changeText).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function gameDataFrom(read: (fileName: string) => string | null): GameData | null {
  const items = read("items.js");
  const recipes = read("recipes.js");
  const craftingItems = read("crafting-items.js");
  if (items === null || recipes === null || craftingItems === null) {
    return null;
  }
  return { items: dataGlobal(items, "FOREVER_ITEMS"), recipes: dataGlobal(recipes, "FOREVER_RECIPES"), craftingItems: dataGlobal(craftingItems, "FOREVER_CRAFTING_ITEMS") };
}

function rebuiltFile(fileName: string): string | null {
  return fs.readFileSync(path.join(DATA_DIRECTORY, fileName), "utf8");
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
