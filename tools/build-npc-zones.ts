import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { simulatorDatabase } from "./wowsims.ts";
import type { SimulatorDatabase } from "./wowsims.ts";
import { publicData, writePublicData } from "./public-data.ts";

const OUTPUT_FILE = "npc-zones.js";

function zoneIdsByName(zones: Record<string, string>): Map<string, number> {
  const ids = new Map<string, number>();
  const repeated = new Set<string>();
  for (const [zoneId, name] of Object.entries(zones)) {
    if (ids.has(name)) {
      repeated.add(name);
    }
    ids.set(name, Number(zoneId));
  }
  for (const name of repeated) {
    ids.delete(name);
  }
  return ids;
}

function knownZoneId(zoneId: number, zones: Record<string, string>, idsByName: Map<string, number>, areaNames: Map<string, string>): number {
  if (zones[zoneId] !== undefined) {
    return zoneId;
  }
  return idsByName.get(areaNames.get(String(zoneId)) || "") || zoneId;
}

export function npcZones(database: SimulatorDatabase, zones: Record<string, string>, areaNames: Map<string, string>): Record<string, number> {
  const idsByName = zoneIdsByName(zones);
  const npcZoneIds: Record<string, number> = {};
  for (const npc of database.npcs || []) {
    if (npc.id && npc.zoneId) {
      npcZoneIds[npc.id] = knownZoneId(npc.zoneId, zones, idsByName, areaNames);
    }
  }
  return npcZoneIds;
}

function areaNamesOf(rows: WagoRow[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of rows) {
    names.set(row.ID, row.AreaName_lang);
  }
  return names;
}

async function main(): Promise<void> {
  const areaNames = areaNamesOf(await wagoTable("AreaTable", await latestBuild()));
  const zones = npcZones(await simulatorDatabase(), publicData("zones.js", "FOREVER_ZONES"), areaNames);
  writePublicData(OUTPUT_FILE, { FOREVER_NPC_ZONES: zones });
  console.log("Wrote " + Object.keys(zones).length + " creature zones to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
