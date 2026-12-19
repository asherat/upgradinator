import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { sampleItem } from "./helpers/fixtures.ts";
import { placeUpgradeCounts } from "../web/src/upgrades.ts";
import { zoneChoicesView } from "../web/src/ui/route-views.ts";
import type { GuideZone, Item, ItemSource } from "../web/src/types.ts";

const WESTFALL: GuideZone = { name: "Westfall", tier: "A", minLevel: 15, maxLevel: 20, faction: "", note: "", dungeons: [] };
const REDRIDGE: GuideZone = { name: "Redridge Mountains", tier: "B", minLevel: 15, maxLevel: 25, faction: "", note: "", dungeons: [] };
const DEADMINES: GuideZone = { name: "The Deadmines", tier: "A", minLevel: 17, maxLevel: 21, faction: "", note: "", dungeons: [], isDungeon: true };

function questIn(zone: string, questId: number, level: number): ItemSource {
  return { type: "quest", questId: questId, quest: "Quest " + questId, zone: zone, level: level };
}

function gear(id: number, slot: string, usableLevel: number, source: ItemSource): Item {
  return sampleItem({ id: id, slot: slot, usableLevel: usableLevel, requiredLevel: usableLevel, stats: { AGILITY: 10 }, sources: [source] });
}

test("each suggested zone counts the gear slots its quests and drops would upgrade while you level there", function countsSlotsPerZone() {
  const items = [
    gear(1, "HEAD", 16, questIn("Westfall", 101, 16)),
    gear(2, "CHEST", 18, questIn("Westfall", 102, 18)),
    gear(3, "LEGS", 20, { type: "drop", npcId: 7, npc: "Bandit Chief", zone: "Redridge Mountains" }),
    gear(4, "FEET", 30, questIn("Westfall", 103, 18))
  ];
  const { character, snapshot, state } = resetPlanner(items);
  snapshot.level = 15;
  const counts = placeUpgradeCounts([WESTFALL, REDRIDGE], 15, snapshot, character, state);
  assert.equal(counts.Westfall, 2, "boots usable only at 30 come too late for a zone that ends at 20");
  assert.equal(counts["Redridge Mountains"], 1);
});

test("a zone with nothing for you counts nothing, and its line shows no count", function zeroIsHidden() {
  const { character, snapshot, state } = resetPlanner([gear(1, "HEAD", 16, questIn("Westfall", 101, 16))]);
  snapshot.level = 15;
  const counts = placeUpgradeCounts([WESTFALL, REDRIDGE], 15, snapshot, character, state);
  assert.equal(counts["Redridge Mountains"] || 0, 0);
  state.zoneUpgradeCounts = counts;
  const panel = { suggestions: { ready: [WESTFALL, REDRIDGE], later: [] }, dungeons: false } as unknown as Parameters<typeof zoneChoicesView>[0];
  const view = zoneChoicesView(panel, true);
  assert.deepEqual(view.ready.map(function countOf(row) { return row.upgrades; }), [1, 0]);
});

test("rings and trinkets count up to their two slots, not one per item", function pairedSlotsCap() {
  const rings = [
    gear(1, "FINGER", 16, questIn("Westfall", 101, 16)),
    gear(2, "FINGER", 17, questIn("Westfall", 102, 17)),
    gear(3, "FINGER", 18, questIn("Westfall", 103, 18))
  ];
  const { character, snapshot, state } = resetPlanner(rings);
  snapshot.level = 15;
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, state).Westfall, 2);
});

test("a gear item you already wear or have isn't counted", function wornAndOwnedLeftOut() {
  const helmet = gear(1, "HEAD", 16, questIn("Westfall", 101, 16));
  const { character, snapshot, state } = resetPlanner([helmet]);
  snapshot.level = 15;
  snapshot.equipment = { HEAD: helmet };
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, state).Westfall || 0, 0);
});

test("a dungeon's drop counts only for that dungeon, not for every suggested zone", function dungeonDropStaysInItsDungeon() {
  const items = [gear(1, "HEAD", 18, { type: "drop", npcId: 9, npc: "Edwin VanCleef", zone: "The Deadmines" })];
  const { character, snapshot, state } = resetPlanner(items);
  snapshot.level = 17;
  const counts = placeUpgradeCounts([WESTFALL, DEADMINES], 17, snapshot, character, state);
  assert.equal(counts.Westfall || 0, 0);
  assert.equal(counts["The Deadmines"], 1);
});

test("in Dungeons mode a suggested dungeon counts its own drops, never a zone's quests", function dungeonCountsItsDrops() {
  const items = [
    gear(1, "HEAD", 18, { type: "drop", npcId: 9, npc: "Edwin VanCleef", zone: "The Deadmines" }),
    gear(2, "CHEST", 18, questIn("Westfall", 102, 18))
  ];
  const { character, snapshot, state } = resetPlanner(items, { playstyle: "dungeons" });
  snapshot.level = 17;
  const counts = placeUpgradeCounts([DEADMINES], 17, snapshot, character, state);
  assert.equal(counts["The Deadmines"], 1);
});
