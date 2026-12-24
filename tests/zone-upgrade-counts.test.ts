import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { sampleItem, tsmPrices } from "./helpers/fixtures.ts";
import { placeUpgradeCounts } from "../web/src/upgrades.ts";
import { resetSourceCaches } from "../web/src/sources.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { zoneChoicesView } from "../web/src/ui/route-views.ts";
import type { GuideZone, Item, ItemSource } from "../web/src/types.ts";

const WESTFALL: GuideZone = { name: "Westfall", tier: "A", minLevel: 15, maxLevel: 20, faction: "", note: "", dungeons: [] };
const REDRIDGE: GuideZone = { name: "Redridge Mountains", tier: "B", minLevel: 15, maxLevel: 25, faction: "", note: "", dungeons: [] };
const DEADMINES: GuideZone = { name: "The Deadmines", tier: "A", minLevel: 17, maxLevel: 21, faction: "", note: "", dungeons: [], isDungeon: true };

function questIn(zone: string, questId: number, level: number): ItemSource {
  return { type: "quest", questId: questId, quest: "Quest " + questId, zone: zone, level: level };
}

function gear(id: number, slot: string, usableLevel: number, source: ItemSource): Item {
  return sampleItem({ id: id, name: "Item " + id, slot: slot, usableLevel: usableLevel, requiredLevel: usableLevel, stats: { AGILITY: 10 }, sources: [source] });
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
  const counts = placeUpgradeCounts([WESTFALL, REDRIDGE], 15, snapshot, character, 10, state);
  assert.equal(counts.Westfall, 2, "boots usable only at 30 come too late for a zone that ends at 20");
  assert.equal(counts["Redridge Mountains"], 1);
});

test("a zone with nothing for you counts nothing, and its line shows no count", function zeroIsHidden() {
  const { character, snapshot, state } = resetPlanner([gear(1, "HEAD", 16, questIn("Westfall", 101, 16))]);
  snapshot.level = 15;
  const counts = placeUpgradeCounts([WESTFALL, REDRIDGE], 15, snapshot, character, 10, state);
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
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 2);
});

test("two trinkets you can wear only one of count once", function limitedPairCountsOnce() {
  const trinkets = [gear(1, "TRINKET", 16, questIn("Westfall", 101, 16)), gear(2, "TRINKET", 17, questIn("Westfall", 102, 17))];
  const { character, snapshot, state } = resetPlanner(trinkets);
  snapshot.level = 15;
  const saved = window.FOREVER_ITEM_LIMITS;
  window.FOREVER_ITEM_LIMITS = { categories: { 1: 714, 2: 714 }, unique: [] };
  try {
    assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 1);
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 2);
});

test("a gear item you already wear or have isn't counted", function wornAndOwnedLeftOut() {
  const helmet = gear(1, "HEAD", 16, questIn("Westfall", 101, 16));
  const { character, snapshot, state } = resetPlanner([helmet]);
  snapshot.level = 15;
  snapshot.equipment = { HEAD: helmet };
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall || 0, 0);
});

test("a dungeon's drop counts only for that dungeon, not for every suggested zone", function dungeonDropStaysInItsDungeon() {
  const items = [gear(1, "HEAD", 18, { type: "drop", npcId: 9, npc: "Edwin VanCleef", zone: "The Deadmines" })];
  const { character, snapshot, state } = resetPlanner(items);
  snapshot.level = 17;
  const counts = placeUpgradeCounts([WESTFALL, DEADMINES], 17, snapshot, character, 10, state);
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
  const counts = placeUpgradeCounts([DEADMINES], 17, snapshot, character, 10, state);
  assert.equal(counts["The Deadmines"], 1);
});

test("a suggestion's count follows the upgrade list as if that zone were your next leg: look-ahead, gold limit and the 2.5% bar for a free upgrade on the way", function countsLikeTheList() {
  const items = [
    gear(1, "HEAD", 16, questIn("Westfall", 101, 16)),
    gear(2, "CHEST", 20, questIn("Westfall", 102, 20)),
    sampleItem({ id: 3, slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 16, requiredLevel: 16, stats: { AGILITY: 103 }, sources: [questIn("Westfall", 103, 16)] })
  ];
  const { character, snapshot, state } = resetPlanner(items, { maxGoldPerUpgrade: 1 });
  snapshot.level = 15;
  snapshot.equipment.NECK = sampleItem({ id: 9, slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 3, state).Westfall, 2, "the chest usable at 20 is past a 3-level look-ahead; the neck clears 2.5% as a free upgrade on the way");
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 3);
  window.FOREVER_CRAFTING_ITEMS = { 5000: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Quest-101-S", encodeBase64({ 1: "Quest 101" })),
    tocLine("Quest-102-S", encodeBase64({ 1: "Quest 102" })),
    tocLine("Quest-103-S", encodeBase64({ 1: "Quest 103" })),
    tocLine("Quest-101-10", encodeBase64({ 3: [[5000, ""]] })),
    tocLine("Quest-101-8", encodeBase64(["Bring 2 Arcane Crystals."])),
    tocLine("Item-5000-S", encodeBase64({ 1: "Arcane Crystal" }))
  ]), [], {}, [101, 102, 103]);
  state.tsm = tsmPrices({ prices: { 5000: { marketValue: 80000, minBuyout: 0, numAuctions: 0 } } });
  resetSourceCaches();
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 2, "the helm's quest asks for 16g of crystals, over the 1g limit");
});

function weapon(id: number, slot: string, stamina: number, source: ItemSource | null): Item {
  const sources: ItemSource[] = [];
  if (source !== null) {
    sources.push(source);
  }
  return sampleItem({ id: id, name: "Weapon " + id, slot: slot, itemClass: "Weapon", itemSubclass: "Mace", usableLevel: 15, requiredLevel: 15, stats: { STAMINA: stamina }, sources: sources });
}

function protectionPaladinWith(items: Item[]): ReturnType<typeof resetPlanner> {
  const planner = resetPlanner(items);
  planner.snapshot.level = 15;
  planner.snapshot.className = "Paladin";
  planner.snapshot.talentSpecs = ["paladin-protection"];
  planner.snapshot.equipment.MAIN_HAND = weapon(10, "TWOHWEAPON", 20, null);
  resetSourceCaches();
  return planner;
}

test("behind a worn two-hander, a zone's one-hander counts with the off hand you can get now, and a lone shield never counts", function countsWeaponPair() {
  const shield = Object.assign(weapon(12, "SHIELD", 15, { type: "vendor", npcId: 8, npc: "Trader", zone: "Tanaris", price: 100 }), { itemClass: "Armor", itemSubclass: "Shield" });
  const sword = weapon(11, "WEAPON", 12, questIn("Westfall", 111, 15));
  const withShield = protectionPaladinWith([sword, shield]);
  assert.equal(placeUpgradeCounts([WESTFALL], 15, withShield.snapshot, withShield.character, 10, withShield.state).Westfall, 1);
  const westfallShield = Object.assign(weapon(13, "SHIELD", 15, questIn("Westfall", 113, 15)), { itemClass: "Armor", itemSubclass: "Shield" });
  const loneShield = protectionPaladinWith([westfallShield]);
  assert.equal(placeUpgradeCounts([WESTFALL], 15, loneShield.snapshot, loneShield.character, 10, loneShield.state).Westfall || 0, 0);
});

test("a quest in your quest log adds to no zone's count, since its reward counts whatever path you take", function carriedQuestCountsForNoZone() {
  const { character, snapshot, state } = resetPlanner([gear(1, "HEAD", 16, questIn("Westfall", 101, 16)), gear(2, "CHEST", 16, questIn("Westfall", 102, 20))]);
  snapshot.level = 15;
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall, 2);
  snapshot.questLog = [{ questId: 101, complete: false }, { questId: 102, complete: false }];
  resetSourceCaches();
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 10, state).Westfall || 0, 0);
  assert.equal(placeUpgradeCounts([WESTFALL], 15, snapshot, character, 3, state).Westfall || 0, 0);
});
