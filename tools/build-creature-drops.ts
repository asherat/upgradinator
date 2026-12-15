import { simulatorDatabase, simulatorPhase } from "./wowsims.ts";
import type { SimulatorDatabase, SimulatorItem } from "./wowsims.ts";
import { publicData, writePublicData } from "./public-data.ts";
import type { CreatureDrops } from "../web/src/types.ts";

const OUTPUT_FILE = "creature-drops.js";

function creatureNames(database: SimulatorDatabase): Map<number, string> {
  const names = new Map<number, string>();
  for (const npc of database.npcs || []) {
    if (npc.name) {
      names.set(npc.id, npc.name.trim());
    }
  }
  return names;
}

function creatureIds(item: SimulatorItem, names: Map<number, string>): number[] {
  const ids = new Set<number>();
  for (const source of item.sources || []) {
    if (source.drop && source.drop.npcId && names.has(source.drop.npcId)) {
      ids.add(source.drop.npcId);
    }
  }
  return Array.from(ids);
}

export function creatureDrops(database: SimulatorDatabase, gearIds: Set<number>, currentPhase: number): CreatureDrops {
  const names = creatureNames(database);
  const drops: CreatureDrops = { items: {}, names: {} };
  for (const item of database.items) {
    if (item.phase !== currentPhase || !gearIds.has(item.id)) {
      continue;
    }
    const ids = creatureIds(item, names);
    if (ids.length > 0) {
      drops.items[item.id] = ids;
    }
    for (const id of ids) {
      drops.names[id] = names.get(id) || "";
    }
  }
  return drops;
}

async function main(): Promise<void> {
  const gearIds = new Set(publicData("items.js", "FOREVER_ITEMS").map(function idOf(item) {
    return item.id;
  }));
  const drops = creatureDrops(await simulatorDatabase(), gearIds, simulatorPhase());
  if (Object.keys(drops.items).length === 0) {
    throw new Error("The simulator database names no creature for any item: has its format changed?");
  }
  writePublicData(OUTPUT_FILE, { FOREVER_CREATURE_DROPS: drops });
  console.log("Wrote who drops " + Object.keys(drops.items).length + " items to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
