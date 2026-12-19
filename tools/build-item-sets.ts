import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { writePublicData } from "./public-data.ts";

const ITEM_COLUMNS = 17;

export interface ItemSets {
  items: Record<string, number>;
  sets: Record<string, [string, number[]]>;
}

function compareNumbers(first: number, second: number): number {
  return first - second;
}

function setThresholds(spellRows: WagoRow[]): Map<string, number[]> {
  const thresholds = new Map<string, number[]>();
  for (const row of spellRows) {
    const threshold = Number(row.Threshold);
    if (threshold > 0) {
      const known = thresholds.get(row.ItemSetID) || [];
      if (known.indexOf(threshold) === -1) {
        known.push(threshold);
      }
      thresholds.set(row.ItemSetID, known);
    }
  }
  for (const known of thresholds.values()) {
    known.sort(compareNumbers);
  }
  return thresholds;
}

export function itemSets(setRows: WagoRow[], spellRows: WagoRow[]): ItemSets {
  const thresholds = setThresholds(spellRows);
  const result: ItemSets = { items: {}, sets: {} };
  for (const row of setRows) {
    const setThresholdList = thresholds.get(row.ID);
    if (setThresholdList !== undefined) {
      result.sets[row.ID] = [row.Name_lang, setThresholdList];
      for (let column = 0; column < ITEM_COLUMNS; column += 1) {
        const itemId = row["ItemID_" + column];
        if (itemId && itemId !== "0" && result.items[itemId] === undefined) {
          result.items[itemId] = Number(row.ID);
        }
      }
    }
  }
  return result;
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const sets = itemSets(await wagoTable("ItemSet", build), await wagoTable("ItemSetSpell", build));
  const setCount = Object.keys(sets.sets).length;
  if (setCount === 0 || Object.keys(sets.items).length === 0) {
    throw new Error("ItemSet and ItemSetSpell give no set with a bonus: item-sets.js is not written");
  }
  writePublicData("item-sets.js", { FOREVER_ITEM_SETS: sets });
  console.log("Build " + build + ": " + setCount + " item sets with a bonus, " + Object.keys(sets.items).length + " items");
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error(error);
    process.exit(1);
  });
}
