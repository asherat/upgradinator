import type { Recipe } from "../web/src/crafting-plan.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";

type CraftProduct = [number, number, number, string];

const WEAPON_CLASS = "2";
const ARMOR_CLASS = "4";

export function recipeProductIds(recipes: Recipe[]): Set<string> {
  const ids = new Set<string>();
  for (const recipe of recipes) {
    if (recipe.itemId !== null) {
      ids.add(String(recipe.itemId));
    }
  }
  return ids;
}

function kindOf(itemClass: string | undefined): string {
  if (itemClass === WEAPON_CLASS) {
    return "weapon";
  }
  if (itemClass === ARMOR_CLASS) {
    return "armor";
  }
  return "";
}

export function craftProducts(wanted: Set<string>, itemRows: WagoRow[], sparseRows: WagoRow[]): Record<string, CraftProduct> {
  const classes = new Map<string, string>();
  for (const row of itemRows) {
    if (wanted.has(row.ID)) {
      classes.set(row.ID, row.ClassID);
    }
  }
  const products: Record<string, CraftProduct> = {};
  for (const row of sparseRows) {
    if (wanted.has(row.ID)) {
      products[row.ID] = [Number(row.SellPrice) || 0, Number(row.OverallQualityID) || 0, Number(row.ItemLevel) || 0, kindOf(classes.get(row.ID))];
    }
  }
  return products;
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const wanted = recipeProductIds(publicData("recipes.js", "FOREVER_RECIPES"));
  const products = craftProducts(wanted, await wagoTable("Item", build), await wagoTable("ItemSparse", build));
  const missing = Array.from(wanted).filter(function isMissing(itemId) {
    return products[itemId] === undefined;
  });
  writePublicData("craft-products.js", { FOREVER_CRAFT_PRODUCTS: products });
  console.log("Build " + build + ": sell price, quality, item level and kind for " + Object.keys(products).length + " of " + wanted.size + " recipe products; missing: " + (missing.slice(0, 10).join(", ") || "none"));
}

if (import.meta.main) {
  await main();
}
