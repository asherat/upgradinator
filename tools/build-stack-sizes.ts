import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";

function craftingItemIds(): Set<string> {
  return new Set(Object.keys(publicData("crafting-items.js", "FOREVER_CRAFTING_ITEMS")));
}

export function stackSizes(wanted: Set<string>, sparseRows: WagoRow[]): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const row of sparseRows) {
    const stackable = Number(row.Stackable);
    if (wanted.has(row.ID) && stackable > 0) {
      sizes[row.ID] = stackable;
    }
  }
  return sizes;
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const wanted = craftingItemIds();
  const sizes = stackSizes(wanted, await wagoTable("ItemSparse", build));
  const missing = Array.from(wanted).filter(function isMissing(itemId) {
    return sizes[itemId] === undefined;
  });
  writePublicData("stack-sizes.js", { FOREVER_STACK_SIZES: sizes });
  console.log("Build " + build + ": stack sizes for " + Object.keys(sizes).length + " of " + wanted.size + " crafting items; missing: " + (missing.slice(0, 10).join(", ") || "none"));
}

if (import.meta.main) {
  await main();
}
