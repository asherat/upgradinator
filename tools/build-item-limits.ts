import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { simulatorDatabase } from "./wowsims.ts";
import type { SimulatorItem } from "./wowsims.ts";
import { publicData, writePublicData } from "./public-data.ts";
import type { ItemLimits } from "../web/src/item-limits.ts";
import type { Item } from "../web/src/types.ts";

const UNIQUE_EQUIPPED_FLAG = 0x80000;
const ONE_HANDED_SLOT = "WEAPON";

interface ItemLimit {
  category: number;
  unique: boolean;
}

function singleCategories(categoryRows: WagoRow[]): Set<number> {
  const categories = new Set<number>();
  for (const row of categoryRows) {
    if (row.Quantity === "1") {
      categories.add(Number(row.ID));
    }
  }
  return categories;
}

function gameFileLimits(sparseRows: WagoRow[]): Map<number, ItemLimit> {
  const limits = new Map<number, ItemLimit>();
  for (const row of sparseRows) {
    limits.set(Number(row.ID), { category: Number(row.LimitCategory), unique: row.MaxCount === "1" || (Number(row.Flags_0) & UNIQUE_EQUIPPED_FLAG) !== 0 });
  }
  return limits;
}

function simulatorLimits(simulatorItems: SimulatorItem[]): Map<number, ItemLimit> {
  const limits = new Map<number, ItemLimit>();
  for (const item of simulatorItems) {
    limits.set(item.id, { category: item.limitCategory || 0, unique: item.unique === true });
  }
  return limits;
}

export function itemLimits(items: Item[], sparseRows: WagoRow[], categoryRows: WagoRow[], simulatorItems: SimulatorItem[]): ItemLimits {
  const categories = singleCategories(categoryRows);
  const fromGameFiles = gameFileLimits(sparseRows);
  const fromSimulator = simulatorLimits(simulatorItems);
  const result: ItemLimits = { categories: {}, unique: [] };
  for (const item of items) {
    const limit = fromGameFiles.get(item.id) || fromSimulator.get(item.id);
    if (limit !== undefined && categories.has(limit.category)) {
      result.categories[item.id] = limit.category;
    } else if (limit !== undefined && limit.unique && item.slot === ONE_HANDED_SLOT) {
      result.unique.push(item.id);
    }
  }
  return result;
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const simulator = await simulatorDatabase();
  const limits = itemLimits(publicData("items.js", "FOREVER_ITEMS"), await wagoTable("ItemSparse", build), await wagoTable("ItemLimitCategory", build), simulator.items);
  const categoryCount = Object.keys(limits.categories).length;
  if (categoryCount === 0 || limits.unique.length === 0) {
    throw new Error("ItemSparse, ItemLimitCategory and wowsims give no limit category or no unique weapon: item-limits.js is not written");
  }
  writePublicData("item-limits.js", { FOREVER_ITEM_LIMITS: limits });
  console.log("Build " + build + ": " + categoryCount + " items in a category you wear one of, " + limits.unique.length + " unique one-handers");
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error(error);
    process.exit(1);
  });
}
