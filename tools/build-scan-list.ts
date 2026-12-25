import fs from "node:fs";
import path from "node:path";
import type { Item } from "../web/src/types.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";
import { ROOT } from "./wago.ts";
import { publicData } from "./public-data.ts";

const OUTPUT_FILE = path.join(ROOT, "addons", "UpgradinatorScanner", "ScanList.lua");
const ITEMS_PER_LINE = 20;

export interface ScanSource {
  items: Item[];
  recipes: Recipe[];
  craftingItems: Record<string, unknown>;
}

function isFromSimulator(item: Item): boolean {
  return item.fromSimulator === true;
}

function idOf(item: Item): number {
  return item.id;
}

function byNumber(first: number, second: number): number {
  return first - second;
}

function recipeItemIds(recipe: Recipe): number[] {
  const reagentIds = recipe.reagents.map(function reagentId(reagent) {
    return reagent[0];
  });
  if (recipe.itemId === null) {
    return reagentIds;
  }
  return reagentIds.concat(recipe.itemId);
}

function unconfirmedCraftIds(source: ScanSource): number[] {
  const confirmed = new Set(Object.keys(source.craftingItems).map(Number).concat(source.items.map(idOf)));
  return source.recipes.flatMap(recipeItemIds).filter(function isUnconfirmed(itemId) {
    return !confirmed.has(itemId);
  });
}

export function scannedItemIds(source: ScanSource): number[] {
  const ids = new Set(source.items.filter(isFromSimulator).map(idOf).concat(unconfirmedCraftIds(source)));
  return Array.from(ids).sort(byNumber);
}

export function scanSource(): ScanSource {
  return {
    items: publicData("items.js", "FOREVER_ITEMS"),
    recipes: publicData("recipes.js", "FOREVER_RECIPES"),
    craftingItems: publicData("crafting-items.js", "FOREVER_CRAFTING_ITEMS")
  };
}

function luaLines(ids: number[]): string[] {
  const lines: string[] = [];
  for (let start = 0; start < ids.length; start += ITEMS_PER_LINE) {
    lines.push("    " + ids.slice(start, start + ITEMS_PER_LINE).join(", ") + ",");
  }
  return lines;
}

export function scanListLua(ids: number[]): string {
  const lines = ["UpgradinatorScanList = {", "  items = {"].concat(luaLines(ids), ["  }", "}", ""]);
  return lines.join("\r\n");
}

function main(): void {
  const ids = scannedItemIds(scanSource());
  fs.writeFileSync(OUTPUT_FILE, scanListLua(ids));
  console.error("Wrote " + ids.length + " items to " + path.relative(ROOT, OUTPUT_FILE));
}

if (import.meta.main) {
  main();
}
