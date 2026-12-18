import path from "node:path";
import type { Recipe } from "../web/src/crafting-plan.ts";
import type { Tools } from "../web/src/profession-tools.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";
import { WOWHEAD_CACHE_DIRECTORY, cachedList, closeBrowser } from "./wowhead.ts";
import type { ListRow, OpenBrowser } from "./wowhead.ts";

const OUTPUT_FILE = "vendor-stock.js";
const WOWHEAD_URL = "https://www.wowhead.com/forever/";
const SOLD_BY_A_VENDOR = "92;1;0";
const WOWHEAD_LIST_LIMIT = 1000;
const UNLIMITED = -1;
const CAN_BUY = 1;
const FACTIONS: [string, number][] = [["A", 0], ["H", 1]];
const LARGEST_DROP = 0.1;

function buyableItemIds(recipes: Recipe[], tools: Tools): Set<number> {
  const itemIds = new Set<number>();
  for (const recipe of recipes) {
    for (const reagent of recipe.reagents) {
      itemIds.add(reagent[0]);
    }
    if (recipe.teachingItemId) {
      itemIds.add(recipe.teachingItemId);
    }
  }
  for (const itemId of Object.keys(tools.items)) {
    itemIds.add(Number(itemId));
  }
  return itemIds;
}

async function itemsByClass(itemIds: Set<number>): Promise<Map<number, number[]>> {
  const byClass = new Map<number, number[]>();
  for (const item of await wagoTable("Item", await latestBuild())) {
    const itemId = Number(item.ID);
    if (itemIds.has(itemId)) {
      const itemClass = Number(item.ClassID);
      byClass.set(itemClass, (byClass.get(itemClass) || []).concat([itemId]));
    }
  }
  return byClass;
}

async function itemsToCheck(open: OpenBrowser, byClass: Map<number, number[]>): Promise<number[]> {
  const itemIds = new Set<number>();
  for (const itemClass of Array.from(byClass.keys()).sort()) {
    const classItemIds = byClass.get(itemClass) || [];
    const file = path.join(WOWHEAD_CACHE_DIRECTORY, "sold-by-vendor-class-" + itemClass + ".json");
    const rows = await cachedList(open, file, WOWHEAD_URL + "items=" + itemClass + "?filter=" + SOLD_BY_A_VENDOR, "items");
    let soldIds = rows.map(function idOf(row) {
      return row.id;
    });
    if (rows.length >= WOWHEAD_LIST_LIMIT) {
      console.error("Item class " + itemClass + " has more vendor items than Wowhead lists; checking its " + classItemIds.length + " recipe items one by one");
      soldIds = classItemIds;
    }
    for (const itemId of soldIds) {
      if (classItemIds.indexOf(itemId) !== -1) {
        itemIds.add(itemId);
      }
    }
  }
  return Array.from(itemIds).sort(function byId(first, second) {
    return first - second;
  });
}

function limitFor(vendors: ListRow[], reactIndex: number): number | null {
  let limit: number | null = null;
  for (const vendor of vendors) {
    if (!Array.isArray(vendor.react) || vendor.react[reactIndex] !== CAN_BUY) {
      continue;
    }
    if (vendor.stock === undefined || vendor.stock === null || vendor.stock === UNLIMITED) {
      return null;
    }
    limit = Math.max(limit || 0, vendor.stock);
  }
  return limit;
}

export function stockLimits(vendors: ListRow[]): Record<string, number> {
  const limits: Record<string, number> = {};
  for (const faction of FACTIONS) {
    const limit = limitFor(vendors, faction[1]);
    if (limit !== null) {
      limits[faction[0]] = limit;
    }
  }
  return limits;
}

export function vendorStockProblem(limitedCount: number, previousCount: number): string | null {
  if (limitedCount < previousCount * (1 - LARGEST_DROP)) {
    return "Only " + limitedCount + " items have limited vendor stock, down from " + previousCount + ": Wowhead's item pages may have changed. Nothing was written; delete the cached sold-by lists in data/cache/wowhead after checking a page.";
  }
  return null;
}

async function main(): Promise<void> {
  const buyable = buyableItemIds(publicData("recipes.js", "FOREVER_RECIPES"), publicData("tools.js", "FOREVER_TOOLS"));
  const byClass = await itemsByClass(buyable);
  const open: OpenBrowser = { browser: null };
  const limited: Record<string, Record<string, number>> = {};
  try {
    const itemIds = await itemsToCheck(open, byClass);
    console.error(itemIds.length + " recipe items are sold by vendors");
    for (let index = 0; index < itemIds.length; index += 1) {
      const itemId = itemIds[index];
      const file = path.join(WOWHEAD_CACHE_DIRECTORY, "sold-by-item-" + itemId + ".json");
      const vendors = await cachedList(open, file, WOWHEAD_URL + "item=" + itemId, "sold-by");
      const limits = stockLimits(vendors);
      if (Object.keys(limits).length > 0) {
        limited[itemId] = limits;
      }
      if ((index + 1) % 50 === 0) {
        console.error((index + 1) + " of " + itemIds.length + " items checked");
      }
    }
  } finally {
    await closeBrowser(open);
  }
  const problem = vendorStockProblem(Object.keys(limited).length, Object.keys(publicData(OUTPUT_FILE, "FOREVER_VENDOR_LIMITS")).length);
  if (problem !== null) {
    throw new Error(problem);
  }
  writePublicData(OUTPUT_FILE, { FOREVER_VENDOR_LIMITS: limited });
  console.error("Wrote " + Object.keys(limited).length + " items with only limited vendor stock to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
