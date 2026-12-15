import test from "node:test";
import assert from "node:assert/strict";

import { creatureDrops } from "../tools/build-creature-drops.ts";
import { simulatorPhase } from "../tools/wowsims.ts";

const NPCS = [{ id: 12201, name: "Princess Theradras ", zoneId: 2100 }, { id: 9034, name: "Chest of The Seven", zoneId: 1584 }, { id: 15727, name: "C'Thun", zoneId: 3428 }];

test("keeps who drops each piece of our gear, each creature once", function keepsWhoDropsGear() {
  const database = {
    npcs: NPCS,
    items: [
      { id: 17713, phase: 1, sources: [{ drop: { npcId: 12201 } }, { drop: { npcId: 12201 } }, {}] },
      { id: 11925, phase: 1, sources: [{ drop: { npcId: 9034 } }] },
      { id: 99999, phase: 1, sources: [{ drop: { npcId: 12201 } }] }
    ]
  };
  assert.deepEqual(creatureDrops(database, new Set([17713, 11925]), 1), {
    items: { 17713: [12201], 11925: [9034] },
    names: { 12201: "Princess Theradras", 9034: "Chest of The Seven" }
  });
});

test("leaves out raids that aren't open yet, and drops without a creature the simulator names", function leavesOutLaterPhases() {
  const database = {
    npcs: NPCS,
    items: [
      { id: 1, phase: 2, sources: [{ drop: { npcId: 15727 } }] },
      { id: 2, phase: 1, sources: [{ drop: {} }, { drop: { npcId: 404 } }] },
      { id: 3, phase: 1 }
    ]
  };
  assert.deepEqual(creatureDrops(database, new Set([1, 2, 3]), 1), { items: {}, names: {} });
});

test("the current phase is the one the data builder uses", function readsPhase() {
  assert.ok(Number.isInteger(simulatorPhase()) && simulatorPhase() >= 1);
});
