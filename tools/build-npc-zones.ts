import { simulatorDatabase } from "./wowsims.ts";
import type { SimulatorDatabase } from "./wowsims.ts";
import { writePublicData } from "./public-data.ts";

const OUTPUT_FILE = "npc-zones.js";
const FIRST_NEW_CREATURE_ID = 200000;

export function npcZones(database: SimulatorDatabase): Record<string, number> {
  const zoneIds: Record<string, number> = {};
  for (const npc of database.npcs || []) {
    if (npc.id && npc.zoneId) {
      zoneIds[npc.id] = npc.zoneId;
    }
  }
  return zoneIds;
}

export function newNpcNames(database: SimulatorDatabase): Record<string, string> {
  const names: Record<string, string> = {};
  for (const npc of database.npcs || []) {
    if (npc.id >= FIRST_NEW_CREATURE_ID && npc.name) {
      names[npc.id] = npc.name.trim();
    }
  }
  return names;
}

async function main(): Promise<void> {
  const database = await simulatorDatabase();
  const zones = npcZones(database);
  const names = newNpcNames(database);
  writePublicData(OUTPUT_FILE, { FOREVER_NPC_ZONES: zones, FOREVER_NPC_NAMES: names });
  console.log("Wrote " + Object.keys(zones).length + " creature zones and " + Object.keys(names).length + " names to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
