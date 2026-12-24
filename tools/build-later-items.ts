import { simulatorDatabase, simulatorPhase } from "./wowsims.ts";
import type { SimulatorDatabase, SimulatorItem } from "./wowsims.ts";
import { publicData, writePublicData } from "./public-data.ts";

const OUTPUT_FILE = "later-items.js";
const LARGEST_SHARE = 0.25;

export function laterItemIds(database: SimulatorDatabase, gearIds: Set<number>, currentPhase: number): number[] {
  const ids: number[] = [];
  for (const item of database.items) {
    if (item.phase !== undefined && item.phase > currentPhase && gearIds.has(item.id)) {
      ids.push(item.id);
    }
  }
  return ids.sort(function ascending(first, second) {
    return first - second;
  });
}

function hasPhase(item: SimulatorItem): boolean {
  return Boolean(item.phase);
}

export function laterItemsProblem(database: SimulatorDatabase, laterCount: number, gearCount: number): string | null {
  if (!database.items.some(hasPhase)) {
    return "The simulator database gives no item a phase: has its format changed?";
  }
  if (laterCount > gearCount * LARGEST_SHARE) {
    return "The simulator database marks " + laterCount + " of " + gearCount + " items as a later phase, too many to be right.";
  }
  return null;
}

async function main(): Promise<void> {
  const gearIds = new Set(publicData("items.js", "FOREVER_ITEMS").map(function idOf(item) {
    return item.id;
  }));
  const database = await simulatorDatabase();
  const ids = laterItemIds(database, gearIds, simulatorPhase());
  const problem = laterItemsProblem(database, ids.length, gearIds.size);
  if (problem !== null) {
    throw new Error(problem);
  }
  writePublicData(OUTPUT_FILE, { FOREVER_LATER_ITEMS: ids });
  console.log("Wrote " + ids.length + " of " + gearIds.size + " items that can't be had yet to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
