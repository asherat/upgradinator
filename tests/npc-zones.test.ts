import test from "node:test";
import assert from "node:assert/strict";

import { npcZones } from "../tools/build-npc-zones.ts";

const ZONES = { 1584: "Blackrock Depths", 1517: "Uldaman", 40: "Westfall" };
const AREA_NAMES = new Map([["1337", "Uldaman"], ["2367", "Old Hillsbrad Foothills"]]);

test("keeps each simulator creature's zone and leaves out creatures without one", function keepsEachSimulatorCreatureS() {
  const database = { items: [], npcs: [{ id: 9018, name: "High Interrogator Gerstahn ", zoneId: 1584 }, { id: 1, name: "Nowhere", zoneId: 0 }] };
  assert.deepEqual(npcZones(database, ZONES, AREA_NAMES), { 9018: 1584 });
  assert.deepEqual(npcZones({ items: [] }, ZONES, AREA_NAMES), {});
});

test("a creature in an area our zone list lacks takes the zone of the same name, like a dungeon's instance", function takesZoneOfSameName() {
  const database = { items: [], npcs: [{ id: 7228, name: "Ironaya", zoneId: 1337 }, { id: 17862, name: "Captain Skarloc", zoneId: 2367 }] };
  assert.deepEqual(npcZones(database, ZONES, AREA_NAMES), { 7228: 1517, 17862: 2367 });
});
