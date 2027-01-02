import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import { auction, candidateOf, inventoryCharacter, inventoryOf, listed, questieDetails, sampleItem, slotOf, trainerRecipe, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { GearCopy, InventoryCharacter } from "../web/src/crafting-plan.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { render } from "../web/src/gear.ts";
import { pickedItem } from "../web/src/plan-picks.ts";
import { prunePlans } from "../web/src/plan-pruning.ts";
import { itemWithSuffix } from "../web/src/scoring.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import type { PlannerState } from "../web/src/state.ts";
import { addBestUpgrades, canUndoEmptyPlan, characterPlan, emptiedPlan, emptyPlan, isPicked, planCost, planGroups, plannedItemsBySlot, pruneGearPlan, removePick, toggleBuy, togglePick, undoEmptyPlan } from "../web/src/ui/gear-plan.ts";
import type { PlanEntry, PlanGroup } from "../web/src/ui/gear-plan.ts";
import { paperDollSlotView } from "../web/src/ui/paper-doll-slot.ts";
import { buyListView, buyRowPickView } from "../web/src/ui/buy-list.ts";
import type { BuyCandidate } from "../web/src/ui/buy-list.ts";
import { planEntryView } from "../web/src/ui/plan-entry.ts";
import { chooseGearList } from "../web/src/ui/gear-view.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { describeSource, offPathText } from "../web/src/ui/upgrade-card.ts";
import { offPathCandidates } from "../web/src/upgrades.ts";
import { upgradeRows } from "../web/src/ui/upgrade-rows.ts";
import type { PairedUpgradeRow, SlotUpgradeRow, UpgradeRow } from "../web/src/ui/upgrade-rows.ts";
import type { BuyDetails, Candidate, Character, EnchantChoice, EnchantData, Item, ItemSource, PairedUpgradeOptions, PlanPick, RandomSuffix, Snapshot, UpgradeOptions } from "../web/src/types.ts";

function optionsOf(slotKey: string, best: Item, quicker: Item | null): UpgradeOptions {
  let quickerCandidate: Candidate | null = null;
  if (quicker !== null) {
    quickerCandidate = candidateOf(quicker, { gain: 1 });
  }
  return { slotDefinition: slotOf(slotKey), best: candidateOf(best, { gain: 1 }), quicker: quickerCandidate, onTheWay: null, priority: 1 };
}

function entryPricedAt(price: number | null): PlanEntry {
  return { key: "entry", slotKey: "HEAD", slotLabel: "Head", item: sampleItem({}), kind: "auction", source: null, price: price, enchant: null, offPathNote: "", trainingNote: "", reputationNote: "" };
}

function snapshotWithMoney(money: number | null | undefined): Snapshot {
  return { level: 43, className: "Druid", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {}, money: money };
}

function nameOfEntry(entry: PlanEntry): string {
  return entry.item.name;
}

function entriesOf(group: PlanGroup): PlanEntry[] {
  return group.entries;
}

test("clicking a card picks it, clicking again unpicks it, and a slot can hold several picks", function togglesPicks() {
  const helm = sampleItem({ id: 1, name: "Helm A" });
  const otherHelm = sampleItem({ id: 2, name: "Helm B" });
  const { character, snapshot } = resetPlanner([helm, otherHelm]);
  togglePick("HEAD", helm);
  togglePick("HEAD", otherHelm);
  assert.equal(isPicked(character, "HEAD", helm), true);
  assert.equal(isPicked(character, "HEAD", otherHelm), true);
  assert.equal(planGroups(character, snapshot).flatMap(entriesOf).length, 2);
  togglePick("HEAD", helm);
  assert.equal(isPicked(character, "HEAD", helm), false);
  assert.equal(isPicked(character, "HEAD", otherHelm), true);
  removePick("HEAD", otherHelm);
  assert.deepEqual(Object.keys(characterPlan(character)), []);
});

test("each spec has its own plan, cat and bear included", function keepsPlanPerSpec() {
  const helm = sampleItem({ id: 5, name: "Cat Helm" });
  const robe = sampleItem({ id: 6, name: "Healer Robe", slot: "CHEST" });
  const { character, snapshot } = resetPlanner([helm, robe]);
  snapshot.talentSpecs = ["druid-feral-cat", "druid-restoration"];
  togglePick("HEAD", helm);
  character.spec = "druid-restoration";
  assert.equal(isPicked(character, "HEAD", helm), false);
  togglePick("CHEST", robe);
  assert.equal(planGroups(character, snapshot).flatMap(entriesOf).length, 1);
  character.spec = "druid-feral-cat";
  character.feralForm = "bear";
  assert.equal(isPicked(character, "HEAD", helm), false);
  assert.deepEqual(Object.keys(characterPlan(character)), []);
  character.feralForm = "cat";
  assert.equal(isPicked(character, "HEAD", helm), true);
  assert.equal(isPicked(character, "CHEST", robe), false);
  assert.deepEqual(Object.keys(character.plans as object).sort(), ["druid-feral-cat", "druid-restoration"]);
});

test("a plan made before the first talent carries on in the spec the talents then give, and an emptied plan stays empty", function keepsPlanAtFirstTalent() {
  const helm = sampleItem({ id: 5, name: "Fighter Helm", itemSubclass: "Mail", stats: { STRENGTH: 5 } });
  const { character, snapshot } = resetPlanner([helm]);
  snapshot.className = "Warrior";
  snapshot.talentSpecs = [];
  togglePick("HEAD", helm);
  snapshot.talentSpecs = ["warrior-fury"];
  assert.equal(isPicked(character, "HEAD", helm), false);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.equal(isPicked(character, "HEAD", helm), true);
  emptyPlan();
  pruneGearPlan(character, snapshot);
  assert.deepEqual(characterPlan(character), {});
  snapshot.talentSpecs = ["warrior-arms"];
  assert.equal(isPicked(character, "HEAD", helm), true, "the plan it came from is still there");
});

test("a second spec without a plan starts empty when your first one has its own", function keepsSecondSpecEmpty() {
  const helm = sampleItem({ id: 5, name: "Fighter Helm", itemSubclass: "Mail", stats: { STRENGTH: 5 } });
  const { character, snapshot } = resetPlanner([helm]);
  snapshot.className = "Warrior";
  snapshot.talentSpecs = ["warrior-fury", "warrior-protection"];
  character.plans = { "warrior-arms": { HEAD: [{ itemId: 5 }] }, "warrior-fury": {} };
  character.spec = "warrior-protection";
  pruneGearPlan(character, snapshot);
  assert.deepEqual(characterPlan(character), {});
});

test("choosing bear for the first time doesn't take over the cat plan", function keepsBearPlanEmpty() {
  const helm = sampleItem({ id: 5, name: "Cat Helm", stats: { AGILITY: 5 } });
  const { character, snapshot } = resetPlanner([helm]);
  togglePick("HEAD", helm);
  character.feralForm = "bear";
  pruneGearPlan(character, snapshot);
  assert.deepEqual(characterPlan(character), {});
  character.feralForm = "cat";
  assert.equal(isPicked(character, "HEAD", helm), true);
});

test("a random-suffix pick remembers its suffix", function remembersSuffix() {
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 1, stats: { AGILITY: 3 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [tigerSuffix] });
  const { character, snapshot } = resetPlanner([cloak]);
  const tiger = itemWithSuffix(cloak, tigerSuffix);
  togglePick("BACK", tiger);
  assert.equal(isPicked(character, "BACK", tiger), true);
  assert.equal(isPicked(character, "BACK", cloak), false);
  assert.equal(planGroups(character, snapshot)[0].entries[0].item.name, "Wild Cloak of the Tiger");
});

test("the plan is grouped by where: buy and craft first, then path zones in order with their dungeons, then elsewhere", function groupsPlanByWhere() {
  const items = [
    sampleItem({ id: 10, name: "Tanaris Helm", slot: "HEAD", sources: [{ type: "quest", questId: 100, quest: "Desert Quest", zone: "Tanaris" }] }),
    sampleItem({ id: 11, name: "Vale Boots", slot: "FEET", sources: [{ type: "drop", npcId: 5, npc: "Named Raptor", zone: "Stranglethorn Vale" }] }),
    sampleItem({ id: 12, name: "Far Belt", slot: "WAIST", sources: [{ type: "quest", questId: 101, quest: "Far Quest", zone: "Desolace" }] }),
    sampleItem({ id: 13, name: "Vendor Gloves", slot: "HAND", sources: [{ type: "vendor", npcId: 6, npc: "Trader", zone: "Tanaris", price: 5000 }] }),
    sampleItem({ id: 16, name: "City Cloak", slot: "CLOAK", sources: [{ type: "vendor", npcId: 7, npc: "Tailor", zone: "Orgrimmar", price: 800 }] }),
    sampleItem({ id: 17, name: "Auction Bracers", slot: "WRIST", sources: [] }),
    sampleItem({ id: 14, name: "Crafted Bracers", slot: "WRIST", sources: [{ type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [] }] }),
    sampleItem({ id: 15, name: "Troll Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] })
  ];
  const { character, snapshot, state } = resetPlanner(items, { route: { startLevel: 40, legs: [{ zone: "Stranglethorn Vale", toLevel: 44 }, { zone: "Tanaris", toLevel: 48 }] } });
  useRecipes([trainerRecipe(1, "Leatherworking")]);
  snapshot.level = 40;
  state.tsm = tsmPrices({ prices: { 17: { buyNow: 30000, listed: 4, usual: 30000 } } });
  const picks: [string, Item][] = [["HEAD", items[0]], ["FEET", items[1]], ["WAIST", items[2]], ["HANDS", items[3]], ["WRIST", items[4]], ["FINGER_1", items[5]], ["BACK", items[6]], ["WRIST", items[7]]];
  for (const [slotKey, item] of picks) {
    togglePick(slotKey, item);
  }
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Craft", "Stranglethorn Vale (40–44)", "Tanaris (44–48)", "Zul'Farrak (dungeon in Tanaris)", "Desolace", "Orgrimmar"]);
  assert.equal(groups[0].entries[0].kind, "auction");
  assert.equal(groups[1].entries[0].kind, "craft");
  assert.equal(groups[2].entries[0].kind, "drop");
  assert.deepEqual(groups[3].entries.map(function kindOf(entry) { return entry.kind; }).sort(), ["quest", "vendor"]);
  assert.equal(groups[6].entries[0].price, 800);
});

test("a dungeon pick goes after its zone's leg, the zone taken from Questie's dungeon entrances", function filesDungeonByEntrance() {
  const monasteryHelm = sampleItem({ id: 18, name: "Monastery Helm", slot: "HEAD", sources: [{ type: "drop", npcId: 3975, npc: "Herod", zone: "Scarlet Monastery" }] });
  const { character, snapshot, state } = resetPlanner([monasteryHelm], { route: { startLevel: 43, legs: [{ zone: "Tirisfal Glades", toLevel: 45 }] } });
  togglePick("HEAD", monasteryHelm);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Scarlet Armory (dungeon)"]);
  state.questie = questieDetails({ dungeonEntrances: { "Scarlet Monastery: Library": { zone: "Tirisfal Glades", x: 82.6, y: 33.8 } } });
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Scarlet Armory (dungeon in Tirisfal Glades)"]);
  assert.equal(planGroups(character, snapshot)[0].key, "dungeon:Scarlet Armory");
});

test("picks from two parts of one instance go under each part, and a part on your path under its leg", function filesByPart() {
  const libraryHelm = sampleItem({ id: 29, name: "Library Helm", slot: "HEAD", usableLevel: 33, sources: [{ type: "drop", npcId: 6487, npc: "Arcanist Doan", zone: "Scarlet Monastery" }] });
  const cathedralRing = sampleItem({ id: 30, name: "Cathedral Ring", slot: "FINGER", itemSubclass: "Miscellaneous", usableLevel: 38, sources: [{ type: "drop", npcId: 3977, npc: "High Inquisitor Whitemane", zone: "Scarlet Monastery" }] });
  const { character, snapshot } = resetPlanner([libraryHelm, cathedralRing], { route: { startLevel: 33, legs: [{ zone: "Scarlet Library", toLevel: 36 }] } });
  snapshot.level = 33;
  togglePick("HEAD", libraryHelm);
  togglePick("FINGER_1", cathedralRing);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Scarlet Library (33–36)", "Scarlet Cathedral (dungeon)"]);
});

test("a pick that counts through your own class's quest is filed under that quest, not under another zone of the same quest", function filesUnderClassQuest() {
  const staff = sampleItem({ id: 31, name: "Grove Staff", slot: "MAIN_HAND", itemClass: "Weapon", itemSubclass: "Staff", usableLevel: 44, sources: [{ type: "quest", questId: 905, quest: "Grove Lesson", zone: "Durotar" }, { type: "quest", questId: 905, quest: "Grove Lesson", zone: "Druid" }] });
  const { character, snapshot } = resetPlanner([staff], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  togglePick("MAIN_HAND", staff);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Druid"]);
  assert.equal(groups[0].entries[0].offPathNote, "");
});

test("a pick from a dungeon on your path is filed under that dungeon's leg, in path order", function filesUnderDungeonLeg() {
  const trollRing = sampleItem({ id: 27, name: "Troll Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "drop", npcId: 11, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const vaultHelm = sampleItem({ id: 28, name: "Vault Helm", slot: "HEAD", sources: [{ type: "drop", npcId: 12, npc: "Vault Boss", zone: "Maraudon" }] });
  const { character, snapshot } = resetPlanner([trollRing, vaultHelm], { route: { startLevel: 43, legs: [{ zone: "Zul'Farrak", toLevel: 46 }, { zone: "Maraudon", toLevel: 48 }] } });
  togglePick("HEAD", vaultHelm);
  togglePick("FINGER_1", trollRing);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Zul'Farrak (43–46)", "Maraudon (46–48)"]);
  assert.equal(groups[0].key, "route:Zul'Farrak:43");
});

test("the zone guide decides a dungeon's zone where it names the dungeon, and an entrance without a zone name doesn't count", function prefersGuideDungeonZone() {
  const trollRing = sampleItem({ id: 19, name: "Troll Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "drop", npcId: 11, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const monasteryHelm = sampleItem({ id: 26, name: "Monastery Helm", slot: "HEAD", sources: [{ type: "drop", npcId: 3975, npc: "Herod", zone: "Scarlet Monastery" }] });
  const { character, snapshot, state } = resetPlanner([trollRing, monasteryHelm], { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  state.questie = questieDetails({ dungeonEntrances: { "Zul'Farrak": { zone: "Thousand Needles", x: 38.7, y: 20.1 }, "Scarlet Monastery": { zone: "", x: 82.6, y: 33.8 } } });
  togglePick("FINGER_1", trollRing);
  togglePick("HEAD", monasteryHelm);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Zul'Farrak (dungeon in Tanaris)", "Scarlet Armory (dungeon)"]);
});

test("an item you could also buy is filed under its path zone's leg, so a zone is listed once", function filesBuyableItemUnderLeg() {
  const questHelm = sampleItem({ id: 30, name: "Quest Helm", slot: "HEAD", sources: [{ type: "quest", questId: 300, quest: "Desert Quest", zone: "Tanaris" }] });
  const listedBoots = sampleItem({ id: 31, name: "Listed Boots", slot: "FEET", sources: [{ type: "quest", questId: 301, quest: "Sand Quest", zone: "Tanaris" }] });
  const { character, snapshot, state } = resetPlanner([questHelm, listedBoots], { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  state.tsm = tsmPrices({ prices: { 31: { buyNow: 30000, listed: 4, usual: 30000 } } });
  togglePick("HEAD", questHelm);
  togglePick("FEET", listedBoots);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Tanaris (43–48)"]);
  assert.equal(groups[0].entries.length, 2);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 45 }, { zone: "Feralas", toLevel: 48 }, { zone: "Tanaris", toLevel: 52 }] };
  listedBoots.sources = [{ type: "quest", questId: 301, quest: "Sand Quest", zone: "Tanaris", level: 50 }];
  forgetAllEntries();
  const laterGroups = planGroups(character, snapshot);
  assert.deepEqual(laterGroups.map(function titleOf(group) { return group.title; }), ["Tanaris (43–45)", "Tanaris (48–52)"]);
  assert.equal(laterGroups[1].entries[0].item.name, "Listed Boots");
});

test("with a path, an item you can buy is filed under its quest or drop zone only when that is on your path at a level you can use it", function filesOffPathBuyableItemToBuy() {
  const latePendant = sampleItem({ id: 34, name: "Late Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 46, usableLevel: 46, sources: [{ type: "drop", npcId: 7, npc: "Mad Marrius", zone: "Stranglethorn Vale" }] });
  const farRing = sampleItem({ id: 35, name: "Far Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "quest", questId: 302, quest: "Far Quest", zone: "Desolace" }] });
  const farBelt = sampleItem({ id: 36, name: "Far Belt", slot: "WAIST", sources: [{ type: "quest", questId: 303, quest: "Belt Quest", zone: "Desolace" }] });
  const { character, snapshot, state } = resetPlanner([latePendant, farRing, farBelt], { route: { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 44 }] } });
  state.tsm = tsmPrices({ prices: { 34: { buyNow: 30000, listed: 4, usual: 30000 }, 35: { buyNow: 20000, listed: 4, usual: 20000 } } });
  togglePick("NECK", latePendant);
  togglePick("FINGER_1", farRing);
  togglePick("WAIST", farBelt);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Desolace"]);
  assert.deepEqual(groups[0].entries.map(function priceOf(entry) { return [entry.item.name, entry.price]; }).sort(), [["Far Ring", 20000], ["Late Pendant", 30000]]);
  assert.equal(groups[1].entries[0].item.name, "Far Belt");
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Stranglethorn Vale (43–45)", "Desolace"]);
  character.route = { startLevel: null, legs: [] };
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Desolace", "Stranglethorn Vale"]);
});

test("in Dungeons mode without a path, the plan files gear as on a path: dungeons under their dungeon, a listed world drop to buy, a world-only pick marked", function dungeonsModePlanWithoutPath() {
  const trollHelm = sampleItem({ id: 61, name: "Troll Helm", sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const tradedRing = sampleItem({ id: 62, name: "Traded Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "drop", npcId: 8, npc: "Other Rare", zone: "Tanaris" }] });
  const rareBelt = sampleItem({ id: 63, name: "Rare Belt", slot: "WAIST", sources: [{ type: "drop", npcId: 7, npc: "Rare Spawn", zone: "Desolace" }] });
  const { character, snapshot, state } = resetPlanner([trollHelm, tradedRing, rareBelt], { playstyle: "dungeons" });
  state.tsm = tsmPrices({ prices: { 62: { buyNow: 30000, listed: 4, usual: 30000 } } });
  togglePick("HEAD", trollHelm);
  togglePick("FINGER_1", tradedRing);
  togglePick("WAIST", rareBelt);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Desolace", "Zul'Farrak (dungeon in Tanaris)"]);
  assert.deepEqual([groups[0].entries[0].item.name, groups[0].entries[0].price], ["Traded Ring", 30000]);
  assert.equal(groups[1].entries[0].offPathNote, "Not from a dungeon");
  assert.equal(groups[2].entries[0].offPathNote, "");
  assert.equal(offPathText(rareBelt, snapshot, character), "Not from a dungeon");
});

test("the plan buys gear from a vendor unless the auction house is more than 15% cheaper", function prefersVendorWithinMargin() {
  const cheapOnAuction = sampleItem({ id: 32, name: "Cheap Cloak", slot: "CLOAK", sources: [{ type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", price: 50000 }] });
  const nearlyVendorPrice = sampleItem({ id: 33, name: "Fair Belt", slot: "WAIST", sources: [{ type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", price: 50000 }] });
  const { character, snapshot, state } = resetPlanner([cheapOnAuction, nearlyVendorPrice]);
  state.tsm = tsmPrices({ prices: { 32: { buyNow: 42000, listed: 4, usual: 42000 }, 33: { buyNow: 43000, listed: 4, usual: 43000 } } });
  togglePick("BACK", cheapOnAuction);
  togglePick("WAIST", nearlyVendorPrice);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Orgrimmar"]);
  assert.equal(groups[0].entries[0].item.name, "Cheap Cloak");
  assert.equal(groups[0].entries[0].price, 42000);
  assert.equal(groups[1].entries[0].item.name, "Fair Belt");
  assert.equal(groups[1].entries[0].price, 50000);
});

test("a dungeon comes right after the zone it's in, whatever their names", function ordersDungeonAfterZone() {
  const belt = sampleItem({ id: 41, name: "Field Belt", slot: "WAIST", sources: [{ type: "quest", questId: 101, quest: "Field Quest", zone: "Westfall" }] });
  const boots = sampleItem({ id: 42, name: "Mine Boots", slot: "FEET", sources: [{ type: "drop", npcId: 5, npc: "Mine Boss", zone: "The Deadmines" }] });
  const { character, snapshot } = resetPlanner([belt, boots], { route: { startLevel: 15, legs: [{ zone: "Westfall", toLevel: 22 }] } });
  snapshot.level = 15;
  togglePick("FEET", boots);
  togglePick("WAIST", belt);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Westfall (15–22)", "The Deadmines (dungeon in Westfall)"]);
});

test("gear several vendors sell for the same price is filed with the one on the path", function filesVendorOnPath() {
  const cloak = sampleItem({ id: 32, name: "Trail Cloak", slot: "CLOAK", sources: [
    { type: "vendor", npcId: 8, npc: "Far Tailor", zone: "Winterspring", price: 50000 },
    { type: "vendor", npcId: 9, npc: "Near Tailor", zone: "Tanaris", price: 50000 }
  ] });
  const { character, snapshot } = resetPlanner([cloak], { route: { startLevel: 1, legs: [{ zone: "Tanaris", toLevel: 60 }] } });
  togglePick("BACK", cloak);
  const entry = planGroups(character, snapshot)[0].entries[0];
  assert.equal(planGroups(character, snapshot)[0].title.indexOf("Winterspring"), -1);
  assert.equal(entry.source?.npc, "Near Tailor");
});

test("a quest or drop with no known place is filed under Other with its name, and only an item with no source at all has no known way", function filesPlacelessSource() {
  const visor = sampleItem({ id: 37, name: "Quest Visor", slot: "HEAD", sources: [{ type: "quest", questId: 501, quest: "Voodoo Errand" }] });
  const windband = sampleItem({ id: 38, name: "Drop Band", slot: "WRIST", sources: [{ type: "drop", npcId: 502, npc: "Soul of the Dunes" }] });
  const gone = sampleItem({ id: 39, name: "Lost Boots", slot: "FEET" });
  const listedToo = sampleItem({ id: 40, name: "Listed Belt", slot: "WAIST", sources: [{ type: "drop", npcId: 502, npc: "Soul of the Dunes" }] });
  const { character, snapshot, state } = resetPlanner([visor, windband, gone, listedToo]);
  state.tsm = tsmPrices({ prices: { 40: listed(5000) } });
  togglePick("HEAD", visor);
  togglePick("WRIST", windband);
  togglePick("FEET", gone);
  togglePick("WAIST", listedToo);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Other"]);
  const views = groups[1].entries.map(planEntryView);
  assert.deepEqual(views.map(function questOf(view) { return view.quest?.name; }), ["Voodoo Errand", undefined, undefined]);
  assert.deepEqual(views.map(function npcOf(view) { return view.sourceLine?.npc; }), [undefined, "Soul of the Dunes", undefined]);
  assert.deepEqual(views.map(function unknownOf(view) { return view.unknownText; }), ["", "", "No known way to get it right now"]);
});

test("a pick says the standing it needs, once, also when that standing is out of reach", function saysReputation() {
  const seal = sampleItem({ id: 41, name: "Trader's Seal", slot: "FINGER", itemSubclass: "Miscellaneous", reputation: "Requires Sea Traders - Friendly", reputationRequirement: { factionId: 77, tier: 4 }, sources: [{ type: "vendor", npcId: 8, npc: "Trader", zone: "Orgrimmar", price: 50000 }] });
  const { character, snapshot } = resetPlanner([seal]);
  togglePick("FINGER_1", seal);
  function shownNotes(): string[] {
    const entry = planGroups(character, snapshot)[0].entries[0];
    return [entry.offPathNote, entry.reputationNote];
  }
  snapshot.reputations = { 77: 3 };
  assert.deepEqual(shownNotes(), ["", "Requires Sea Traders - Friendly (you're Neutral)"]);
  snapshot.reputations = { 77: 2 };
  assert.deepEqual(shownNotes(), ["Requires Sea Traders - Friendly (you're Unfriendly)", ""]);
  snapshot.reputations = { 77: 4 };
  assert.deepEqual(shownNotes(), ["", ""]);
});

test("the plan crafts gear unless the auction house is more than 15% cheaper than the materials and the pattern", function prefersCraftWithinMargin() {
  function crafted(id: number, name: string, reagentId: number): Item {
    return sampleItem({ id: id, name: name, slot: "WAIST", sources: [{ type: "craft", profession: "Tailoring", recipeId: id, reagents: [{ id: reagentId, quantity: 1 }] }] });
  }
  const cheapOnAuction = crafted(34, "Cheap Belt", 91);
  const nearlyCraftPrice = crafted(35, "Fair Belt", 91);
  const noMaterialPrice = crafted(36, "Unpriced Belt", 92);
  const { character, snapshot, state } = resetPlanner([cheapOnAuction, nearlyCraftPrice, noMaterialPrice]);
  window.FOREVER_CRAFTING_ITEMS = {};
  useRecipes([Object.assign(trainerRecipe(34, "Tailoring"), { teachingItemId: 90 }), trainerRecipe(35, "Tailoring"), trainerRecipe(36, "Tailoring")]);
  state.tsm = tsmPrices({ prices: { 34: listed(18000), 35: listed(18000), 36: listed(18000), 90: listed(100000), 91: listed(20000) } });
  for (const belt of [cheapOnAuction, nearlyCraftPrice, noMaterialPrice]) {
    togglePick("WAIST", belt);
  }
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Buy on the auction house", "Craft"]);
  assert.deepEqual(groups[0].entries.map(nameOfEntry), ["Cheap Belt"]);
  assert.deepEqual(groups[1].entries.map(nameOfEntry), ["Fair Belt", "Unpriced Belt"]);
  assert.equal(planCost(groups, snapshot)?.total, 38000);
  assert.equal(planCost(groups, snapshot)?.hasUnpriced, true);
});

test("Refresh drops picks you equipped or outgrew", function dropsEquippedPicks() {
  const helm = sampleItem({ id: 20, name: "Picked Helm", slot: "HEAD", stats: { AGILITY: 10 } });
  const boots = sampleItem({ id: 21, name: "Picked Boots", slot: "FEET", stats: { AGILITY: 5 } });
  const ring = sampleItem({ id: 22, name: "Picked Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot } = resetPlanner([helm, boots, ring]);
  togglePick("HEAD", helm);
  togglePick("FEET", boots);
  togglePick("FINGER_1", ring);
  snapshot.equipment.HEAD = helm;
  snapshot.equipment.FEET = sampleItem({ id: 23, name: "Better Boots", slot: "FEET", stats: { AGILITY: 20 } });
  assert.deepEqual(pruneGearPlan(character, snapshot).sort(), ["Picked Boots", "Picked Helm"]);
  assert.equal(Object.keys(characterPlan(character)).length, 1);
});

test("Refresh keeps a pick whose item left the game data, and leaves a plan of a spec the planner no longer knows alone", function keepsPicksItCantJudge() {
  const helm = sampleItem({ id: 20, name: "Picked Helm", slot: "HEAD", stats: { AGILITY: 10 } });
  const { character, snapshot } = resetPlanner([helm]);
  togglePick("HEAD", helm);
  const plans = character.plans as Record<string, Record<string, { itemId: number }[]>>;
  plans["renamed-spec"] = { HEAD: [{ itemId: 20 }] };
  window.FOREVER_ITEMS = [];
  forgetAllEntries();
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.deepEqual(characterPlan(character).HEAD, [{ itemId: 20 }]);
  assert.deepEqual(planGroups(character, snapshot), []);
  assert.deepEqual(plans["renamed-spec"], { HEAD: [{ itemId: 20 }] });
  window.FOREVER_ITEMS = [helm];
  forgetAllEntries();
  assert.equal(planGroups(character, snapshot).length, 1);
});

test("a pick whose random suffix left the game data stays unseen, and shows again once the suffix is back", function keepsPickOfLostSuffix() {
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 1, stats: { AGILITY: 3 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [] });
  const { character, snapshot } = resetPlanner([cloak]);
  character.plans = { "druid-feral-cat": { BACK: [{ itemId: 3, suffixName: "of the Tiger" }] } };
  assert.deepEqual(planGroups(character, snapshot), []);
  assert.deepEqual(plannedItemsBySlot(character), { BACK: [] });
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  window.FOREVER_ITEMS = [Object.assign({}, cloak, { randomSuffixes: [tigerSuffix] })];
  forgetAllEntries();
  assert.equal(planGroups(character, snapshot)[0].entries[0].item.name, "Wild Cloak of the Tiger");
});

test("a pick with a better random suffix stays while you wear the same item with another one, and goes once you wear it", function keepsBetterSuffix() {
  const monkeySuffix: RandomSuffix = { name: "of the Monkey", bonusId: 1, stats: { AGILITY: 3 } };
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 2, stats: { AGILITY: 12 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [monkeySuffix, tigerSuffix] });
  const { character, snapshot } = resetPlanner([cloak]);
  togglePick("BACK", itemWithSuffix(cloak, tigerSuffix));
  snapshot.equipment.BACK = itemWithSuffix(cloak, monkeySuffix);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  snapshot.equipment.BACK = itemWithSuffix(cloak, tigerSuffix);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Wild Cloak of the Tiger"]);
});

const FOR_SALE: Partial<BuyDetails> = { itemCost: 4500 };
const YOURS: Partial<BuyDetails> = { itemCost: null, source: { type: "owned", place: "bags" } };

function buyCandidate(item: Item, details: Partial<BuyDetails>): Candidate {
  const buy: BuyDetails = Object.assign({ enchant: null, itemCost: null, wornUntil: 60, anySuffix: false, worn: false, source: null }, details);
  return candidateOf(item, { gain: 1, buy: buy });
}

function pickToEnchant(slotKey: string, item: Item, enchantId: number): void {
  const enchant: EnchantChoice = { enchantId: enchantId, isKit: false, name: "", maker: { kind: "self" }, cost: 0, materials: [] };
  toggleBuy(slotKey, buyCandidate(withEnchant(item, enchantId), { enchant: enchant }));
}

function useStatEnchants(): void {
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Agility +7", stats: { AGILITY: 7 } }, 6: { text: "Agility +3", stats: { AGILITY: 3 } } }, recipes: {}, items: {}, fits: [] };
}

test("a pick remembers its suffix and the enchant it's meant to get, and is the same pick whatever its enchant", function remembersEnchant() {
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 2, stats: { AGILITY: 12 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [tigerSuffix] });
  const belt = sampleItem({ id: 5, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 5 } });
  const { character } = resetPlanner([cloak, belt]);
  useStatEnchants();
  const tigerCloak = itemWithSuffix(cloak, tigerSuffix);
  pickToEnchant("BACK", tigerCloak, 5);
  pickToEnchant("WAIST", belt, 5);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, suffixName: "of the Tiger", enchantId: 5 }], WAIST: [{ itemId: 5, enchantId: 5 }] });
  assert.equal(isPicked(character, "BACK", tigerCloak), true);
  assert.equal(isPicked(character, "BACK", withEnchant(tigerCloak, 6)), true);
  togglePick("WAIST", belt);
  togglePick("BACK", withEnchant(tigerCloak, 6));
  assert.deepEqual(characterPlan(character), {});
  togglePick("WAIST", belt);
  assert.deepEqual(characterPlan(character), { WAIST: [{ itemId: 5 }] });
});

test("a pick doesn't remember the enchant your copy already has, so a better one put on later is fine", function forgetsOwnEnchant() {
  const belt = sampleItem({ id: 5, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 5 } });
  const { character, snapshot, state } = resetPlanner([belt]);
  useStatEnchants();
  snapshot.faction = "Horde";
  function holdBelt(enchantId: number): void {
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 5: 1 }, gearCopies: { bags: { 5: [{ bonusIds: [], enchantId: enchantId }] } } })]);
    forgetAllEntries();
  }
  function entry(): PlanEntry {
    return planGroups(character, snapshot)[0].entries[0];
  }
  holdBelt(6);
  togglePick("WAIST", withEnchant(belt, 6));
  assert.deepEqual(characterPlan(character), { WAIST: [{ itemId: 5 }] });
  assert.deepEqual([entry().kind, entry().enchant, entry().item.enchantId], ["owned", null, 6]);
  holdBelt(5);
  assert.deepEqual([entry().kind, entry().enchant, entry().item.enchantId], ["owned", null, 5]);
  toggleBuy("WAIST", buyCandidate(withEnchant(belt, 5), YOURS));
  assert.deepEqual(characterPlan(character), {}, "a row of Buy and enchant that suggests no enchant is the same pick");
  toggleBuy("WAIST", buyCandidate(withEnchant(belt, 5), YOURS));
  assert.deepEqual(characterPlan(character), { WAIST: [{ itemId: 5 }] });
});

test("Refresh keeps a pick that beats the worn item only with the enchant your copy has", function keepsPickForOwnEnchant() {
  const belt = sampleItem({ id: 5, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 10 } });
  const { character, snapshot, state } = resetPlanner([belt]);
  useStatEnchants();
  snapshot.faction = "Horde";
  snapshot.equipment.WAIST = sampleItem({ id: 6, name: "Old Belt", slot: "WAIST", stats: { AGILITY: 12 } });
  character.plans = { [CAT]: { WAIST: [{ itemId: 5 }] } };
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 5: 1 }, gearCopies: { bags: { 5: [{ bonusIds: [], enchantId: 5 }] } } })]);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.equal(paperDollSlotView(slotOf("WAIST"), snapshot, character, null).upgrade?.tooltip.lines.some(function saysGain(line) { return line.text === "+17 Agility (+5)"; }), true);
  state.inventory = null;
  forgetAllEntries();
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Belt"]);
});

test("a pick stands for the item with its enchant, and a bare one for the item itself", function picksEnchantedItem() {
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 2, stats: { AGILITY: 12 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [tigerSuffix] });
  const belt = sampleItem({ id: 5, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 5 } });
  resetPlanner([cloak, belt]);
  useStatEnchants();
  assert.deepEqual(pickedItem({ itemId: 5, enchantId: 5 })?.stats, { AGILITY: 12 });
  assert.deepEqual(pickedItem({ itemId: 3, suffixName: "of the Tiger", enchantId: 5 })?.stats, { AGILITY: 19 });
  assert.equal(pickedItem({ itemId: 5 }), belt);
  assert.equal(pickedItem({ itemId: 3, suffixName: "of the Moon", enchantId: 5 }), null);
});

test("Refresh keeps a pick that beats the worn item only with its enchant, and drops it once the worn one is enchanted too", function keepsPickForItsEnchant() {
  const belt = sampleItem({ id: 5, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 10 } });
  const { character, snapshot } = resetPlanner([belt]);
  useStatEnchants();
  const wornBelt = sampleItem({ id: 6, name: "Old Belt", slot: "WAIST", stats: { AGILITY: 12 } });
  snapshot.equipment.WAIST = wornBelt;
  pickToEnchant("WAIST", belt, 5);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.deepEqual(characterPlan(character), { WAIST: [{ itemId: 5, enchantId: 5 }] });
  snapshot.equipment.WAIST = withEnchant(wornBelt, 5);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Belt"]);
  snapshot.equipment.WAIST = wornBelt;
  togglePick("WAIST", belt);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Belt"]);
});

test("a ring picked without a suffix, since none helps, counts as equipped with whichever suffix it came", function dropsWornRingOfAnySuffix() {
  const resistance: RandomSuffix = { name: "of Frost Resistance", bonusId: 1, stats: { FROST_RESISTANCE: 17 } };
  const ring = sampleItem({ id: 4, name: "Opal Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 7 }, randomSuffixes: [resistance] });
  const { character, snapshot } = resetPlanner([ring]);
  togglePick("FINGER_1", ring);
  snapshot.equipment.FINGER_1 = itemWithSuffix(ring, resistance);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Opal Ring"]);
  assert.deepEqual(characterPlan(character), {});
});

test("Refresh keeps a ring pick while it beats either worn ring, filed under the one it beats", function keepsPairPickBeatingOtherSlot() {
  const ring = sampleItem({ id: 71, name: "Middling Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot } = resetPlanner([ring]);
  togglePick("FINGER_1", ring);
  snapshot.equipment.FINGER_1 = sampleItem({ id: 72, name: "Strong Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 20 } });
  snapshot.equipment.FINGER_2 = sampleItem({ id: 73, name: "Weak Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 2 } });
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.equal(characterPlan(character).FINGER_1, undefined);
  assert.deepEqual(characterPlan(character).FINGER_2, [{ itemId: 71 }]);
  snapshot.equipment.FINGER_2 = sampleItem({ id: 74, name: "Strong Ring Two", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 25 } });
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Middling Ring"]);
});

test("Refresh drops a planned trinket of a group you can wear only one of once another is worn, unless it beats that one", function dropsLimitedPick() {
  const planned = sampleItem({ id: 75, name: "Raider's Seal", slot: "TRINKET", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot } = resetPlanner([planned]);
  const saved = window.FOREVER_ITEM_LIMITS;
  window.FOREVER_ITEM_LIMITS = { categories: { 75: 715, 76: 715, 77: 715 }, unique: [] };
  try {
    togglePick("TRINKET_2", planned);
    assert.deepEqual(pruneGearPlan(character, snapshot), []);
    snapshot.equipment.TRINKET_1 = sampleItem({ id: 76, name: "Weak Seal", slot: "TRINKET", stats: { AGILITY: 2 } });
    assert.deepEqual(pruneGearPlan(character, snapshot), []);
    assert.deepEqual(characterPlan(character), { TRINKET_1: [{ itemId: 75 }] });
    snapshot.equipment.TRINKET_1 = sampleItem({ id: 77, name: "Voodoo Seal", slot: "TRINKET", stats: { AGILITY: 8 } });
    assert.deepEqual(pruneGearPlan(character, snapshot), ["Raider's Seal"]);
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
});

test("Refresh drops a ring moved to the other slot when that slot already plans the same ring", function dropsMovedDuplicate() {
  const ring = sampleItem({ id: 79, name: "Twin Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot } = resetPlanner([ring]);
  character.plans = { [CAT]: { FINGER_1: [{ itemId: 79 }], FINGER_2: [{ itemId: 79 }] } };
  snapshot.equipment.FINGER_1 = sampleItem({ id: 80, name: "Strong Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 20 } });
  snapshot.equipment.FINGER_2 = sampleItem({ id: 81, name: "Weak Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 2 } });
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Twin Ring"]);
  assert.equal(characterPlan(character).FINGER_1, undefined);
  assert.deepEqual(characterPlan(character).FINGER_2, [{ itemId: 79 }]);
});

test("adds the best upgrade of every slot, pairs included, and empties the plan with an undo", function addsBestUpgrades() {
  const helm = sampleItem({ id: 61, name: "Best Helm" });
  const quickHelm = sampleItem({ id: 62, name: "Quick Helm" });
  const ringA = sampleItem({ id: 63, name: "Ring A", slot: "FINGER" });
  const ringB = sampleItem({ id: 64, name: "Ring B", slot: "FINGER" });
  const { character, state } = resetPlanner([helm, quickHelm, ringA, ringB]);
  const rings: PairedUpgradeOptions = {
    group: true, slotDefinition: slotOf("FINGER_1"), parts: [optionsOf("FINGER_1", ringA, null), optionsOf("FINGER_2", ringB, null)], priority: 1
  };
  state.upgradeOptions = [optionsOf("HEAD", helm, quickHelm), rings];
  addBestUpgrades();
  assert.equal(isPicked(character, "HEAD", helm), true);
  assert.equal(isPicked(character, "HEAD", quickHelm), false);
  assert.equal(isPicked(character, "FINGER_1", ringA), true);
  assert.equal(isPicked(character, "FINGER_2", ringB), true);
  addBestUpgrades();
  assert.equal(characterPlan(character).HEAD.length, 1);
  emptyPlan();
  assert.deepEqual(Object.keys(characterPlan(character)), []);
  assert.notEqual(emptiedPlan.value, null);
  undoEmptyPlan();
  assert.deepEqual(Object.keys(characterPlan(character)).sort(), ["FINGER_1", "FINGER_2", "HEAD"]);
  assert.equal(emptiedPlan.value, null);
});

test("picking something after emptying the plan takes the Undo away, in either list", function picksWithoutUndo() {
  const helm = sampleItem({ id: 50, name: "Kept Helm", slot: "HEAD" });
  resetPlanner([helm]);
  togglePick("HEAD", helm);
  emptyPlan();
  togglePick("HEAD", helm);
  assert.equal(canUndoEmptyPlan(), false);
  emptyPlan();
  assert.equal(canUndoEmptyPlan(), true);
  toggleBuy("HEAD", buyCandidate(helm, FOR_SALE));
  assert.equal(canUndoEmptyPlan(), false);
});

test("Undo after emptying a plan restores that character's plan, not the one selected when Undo is clicked", function undoesOwnPlan() {
  const helm = sampleItem({ id: 50, name: "Kept Helm", slot: "HEAD" });
  const { character, snapshot, state } = resetPlanner([helm]);
  togglePick("HEAD", helm);
  emptyPlan();
  assert.equal(canUndoEmptyPlan(), true);
  const other = { slug: "other-hero", displayName: "Other Hero", hiddenItemIds: [] };
  state.settings.characters.push(other);
  state.snapshots[other.slug] = Object.assign({}, snapshot);
  state.settings.selectedCharacterSlug = other.slug;
  assert.equal(canUndoEmptyPlan(), false);
  undoEmptyPlan();
  assert.equal(isPicked(character, "HEAD", helm), true);
  assert.deepEqual(Object.keys(characterPlan(other)), []);
});

test("a pick that's no longer on your path is marked in the plan and says why on its card", function marksOffPathPick() {
  const valeBoots = sampleItem({ id: 40, name: "Vale Boots", slot: "FEET", sources: [{ type: "drop", npcId: 5, npc: "Named Raptor", zone: "Stranglethorn Vale" }] });
  const tanarisHelm = sampleItem({ id: 41, name: "Tanaris Helm", slot: "HEAD", sources: [{ type: "quest", questId: 100, quest: "Desert Quest", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([valeBoots, tanarisHelm], { route: { startLevel: 45, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  snapshot.level = 45;
  togglePick("FEET", valeBoots);
  togglePick("HEAD", tanarisHelm);
  const notes: Record<string, string> = {};
  for (const group of planGroups(character, snapshot)) {
    for (const entry of group.entries) {
      notes[entry.item.name] = entry.offPathNote;
    }
  }
  assert.deepEqual(notes, { "Tanaris Helm": "", "Vale Boots": "Not on your path" });
  assert.deepEqual(Object.keys(plannedItemsBySlot(character)).sort(), ["FEET", "HEAD"]);
  assert.equal(plannedItemsBySlot(character).FEET[0].name, "Vale Boots");
  assert.equal(offPathText(valeBoots, snapshot, character), "Stranglethorn Vale isn't on your path");
});

test("the upgrade list puts a pick that's off your path on its slot's row, or gives the slot a row of its own", function listsOffPathPicks() {
  const valeBoots = sampleItem({ id: 50, name: "Vale Boots", slot: "FEET", sources: [{ type: "drop", npcId: 5, npc: "Named Raptor", zone: "Stranglethorn Vale" }] });
  const otherBoots = sampleItem({ id: 51, name: "Other Boots", slot: "FEET", sources: [] });
  const valeRing = sampleItem({ id: 52, name: "Vale Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "quest", questId: 102, quest: "Vale Quest", zone: "Stranglethorn Vale" }] });
  const helm = sampleItem({ id: 53, name: "Tanaris Helm", slot: "HEAD", sources: [{ type: "quest", questId: 100, quest: "Desert Quest", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([valeBoots, otherBoots, valeRing, helm], { route: { startLevel: 45, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  snapshot.level = 45;
  togglePick("FEET", valeBoots);
  togglePick("FINGER_2", valeRing);
  const ranked: UpgradeOptions[] = [
    { slotDefinition: slotOf("HEAD"), best: candidateOf(helm, { gain: 50 }), quicker: null, onTheWay: null, priority: 50 },
    { slotDefinition: slotOf("FEET"), best: candidateOf(otherBoots, { gain: 40 }), quicker: null, onTheWay: null, priority: 40 }
  ];
  function summary(rows: UpgradeRow[]): string[] {
    return rows.map(function rowOf(row) {
      let parts: SlotUpgradeRow[] = [];
      if (!("parts" in row)) {
        parts = [row];
      }
      if ("parts" in row) {
        parts = row.parts;
      }
      return parts.map(function partOf(part) {
        let best = "-";
        if (part.best !== null) {
          best = part.best.item.name;
        }
        return part.slotDefinition.key + " " + best + " / " + part.offPath.map(function nameOf(candidate) { return candidate.item.name; }).join(",");
      }).join(" + ");
    });
  }
  const rows = upgradeRows(ranked, character, snapshot);
  assert.deepEqual(summary(rows).sort(), ["FEET Other Boots / Vale Boots", "FINGER_2 - / Vale Ring", "HEAD Tanaris Helm / "]);
  const rings = rows.find(function isRings(row): row is PairedUpgradeRow { return "group" in row && row.group === true; });
  assert.ok(rings);
  assert.equal(rings.slotDefinition.groupLabel, "Rings");
  assert.equal(rings.priority, rings.parts[0].offPath[0].gain);
  removePick("FEET", valeBoots);
  assert.deepEqual(summary(upgradeRows(ranked, character, snapshot)).sort(), ["FEET Other Boots / ", "FINGER_2 - / Vale Ring", "HEAD Tanaris Helm / "]);
});

test("the plan adds up what its picks cost to buy, and gives the character's gold only when that is more than they have", function addsUpPlanCost() {
  const groups: PlanGroup[] = [
    { key: "auction", title: "Buy", entries: [entryPricedAt(940000), entryPricedAt(307090)] },
    { key: "zone", title: "Tanaris", entries: [entryPricedAt(null), entryPricedAt(27818)] }
  ];
  assert.deepEqual(planCost(groups, snapshotWithMoney(336831)), { total: 1274908, moneyWhenShort: 336831, hasUnpriced: false });
  assert.deepEqual(planCost(groups, snapshotWithMoney(1274908)), { total: 1274908, moneyWhenShort: null, hasUnpriced: false });
  assert.deepEqual(planCost(groups, snapshotWithMoney(2000000)), { total: 1274908, moneyWhenShort: null, hasUnpriced: false });
  assert.deepEqual(planCost(groups, snapshotWithMoney(undefined)), { total: 1274908, moneyWhenShort: null, hasUnpriced: false });
  assert.equal(planCost([{ key: "zone", title: "Tanaris", entries: [entryPricedAt(null)] }], snapshotWithMoney(1)), null);
});

test("behind a worn two-hander, Refresh keeps a one-hander and off hand pair while together they beat it, and drops one left alone when the list has no partner for it", function keepsWeaponPair() {
  const sword = sampleItem({ id: 310, name: "Plain Sword", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", stats: { STAMINA: 12 } });
  const shield = sampleItem({ id: 311, name: "Plain Shield", slot: "SHIELD", itemSubclass: "Shield", stats: { STAMINA: 15 } });
  const { character, snapshot } = resetPlanner([sword, shield]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 312, name: "Worn Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 20 } });
  togglePick("MAIN_HAND", sword);
  togglePick("OFF_HAND", shield);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  removePick("OFF_HAND", shield);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Sword"]);
  togglePick("OFF_HAND", shield);
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Shield"]);
});

test("behind a worn two-hander, Refresh keeps a lone one-hander or off hand while the list still suggests its partner", function keepsLonePairPart() {
  const sword = sampleItem({ id: 310, name: "Plain Sword", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", stats: { STAMINA: 12 }, sources: [{ type: "quest", questId: 310, quest: "A Sword", zone: "Tanaris" }] });
  const shield = sampleItem({ id: 311, name: "Plain Shield", slot: "SHIELD", itemSubclass: "Shield", stats: { STAMINA: 15 }, sources: [{ type: "quest", questId: 311, quest: "A Shield", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([sword, shield]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 312, name: "Worn Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 20 } });
  togglePick("MAIN_HAND", sword);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  removePick("MAIN_HAND", sword);
  togglePick("OFF_HAND", shield);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 313, name: "Better Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 30 } });
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Shield"]);
});

test("of two planned copies, wearing one drops only the pick for that hand", function countsWornCopiesOnce() {
  const dagger = sampleItem({ id: 320, name: "Twin Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", stats: { AGILITY: 12 } });
  const { character, snapshot } = resetPlanner([dagger]);
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  togglePick("MAIN_HAND", dagger);
  togglePick("OFF_HAND", dagger);
  snapshot.equipment.OFF_HAND = dagger;
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Twin Dagger"]);
  assert.deepEqual(Object.keys((character.plans || {})["rogue-combat"]), ["MAIN_HAND"]);
  snapshot.equipment.MAIN_HAND = dagger;
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Twin Dagger"]);
  snapshot.equipment = {};
  togglePick("MAIN_HAND", dagger);
  snapshot.equipment = { OFF_HAND: dagger };
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Twin Dagger"], "one planned copy worn in the other hand is done");
});

test("a second copy picked for the off hand stays until the off hand has it", function keepsSecondCopy() {
  const dagger = sampleItem({ id: 320, name: "Twin Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", stats: { AGILITY: 12 } });
  const { character, snapshot } = resetPlanner([dagger]);
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  snapshot.equipment.MAIN_HAND = dagger;
  togglePick("OFF_HAND", dagger);
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  snapshot.equipment.OFF_HAND = dagger;
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Twin Dagger"]);
});

test("a quest pick whose quest asks for items you buy adds their price to the plan's cost, so the red coin counts it", function addsQuestMaterialsToPlanCost() {
  const cap = sampleItem({ id: 60, name: "Plague Cap", sources: [{ type: "quest", questId: 900, quest: "The Cap", zone: "Eastern Plaguelands" }] });
  const hood = sampleItem({ id: 61, name: "Plague Hood", sources: [{ type: "quest", questId: 901, quest: "The Hood", zone: "Eastern Plaguelands" }] });
  const { character, snapshot, state } = resetPlanner([cap, hood]);
  window.FOREVER_CRAFTING_ITEMS = { 5000: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Quest-900-S", encodeBase64({ 1: "The Cap" })),
    tocLine("Quest-900-10", encodeBase64({ 3: [[5000, ""]] })),
    tocLine("Quest-900-8", encodeBase64(["Bring 2 Arcane Crystals."])),
    tocLine("Quest-901-S", encodeBase64({ 1: "The Hood" })),
    tocLine("Item-5000-S", encodeBase64({ 1: "Arcane Crystal" }))
  ]), [], {}, [900, 901]);
  state.tsm = tsmPrices({ prices: { 5000: auction(80000) } });
  snapshot.money = 200000;
  forgetAllEntries();
  togglePick("HEAD", cap);
  togglePick("HEAD", hood);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["Eastern Plaguelands"]);
  assert.deepEqual(groups[0].entries.map(function priceOf(entry) { return [entry.item.name, entry.kind, entry.price]; }), [["Plague Cap", "quest", 160000], ["Plague Hood", "quest", null]]);
  assert.deepEqual(planCost(groups, snapshot), { total: 160000, moneyWhenShort: null, hasUnpriced: false });
  snapshot.money = 100000;
  assert.deepEqual(planCost(groups, snapshot), { total: 160000, moneyWhenShort: 100000, hasUnpriced: false });
});

test("a pick from a dungeon on your path goes under its leg even when it doesn't come free, so the dungeon is listed once", function filesDungeonUnderItsLeg() {
  const bossHelm = sampleItem({ id: 64, name: "Defias Helm", slot: "HEAD", usableLevel: 17, sources: [{ type: "drop", npcId: 639, npc: "Edwin VanCleef", zone: "The Deadmines" }] });
  const questBoots = sampleItem({ id: 65, name: "Defias Boots", slot: "FEET", usableLevel: 17, sources: [{ type: "quest", questId: 902, quest: "Red Silk Bandanas", zone: "The Deadmines", level: 18 }] });
  const { character, snapshot, state } = resetPlanner([bossHelm, questBoots], { playstyle: "dungeons", route: { startLevel: 17, legs: [{ zone: "The Deadmines", toLevel: 22 }] } });
  snapshot.level = 17;
  window.FOREVER_CRAFTING_ITEMS = { 5000: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Quest-902-S", encodeBase64({ 1: "Red Silk Bandanas" })),
    tocLine("Quest-902-10", encodeBase64({ 3: [[5000, ""]] })),
    tocLine("Quest-902-8", encodeBase64(["Bring 2 Arcane Crystals."])),
    tocLine("Item-5000-S", encodeBase64({ 1: "Arcane Crystal" }))
  ]), [], {}, [902]);
  state.tsm = tsmPrices({ prices: { 5000: auction(80000) } });
  forgetAllEntries();
  togglePick("HEAD", bossHelm);
  togglePick("FEET", questBoots);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function keyOf(group) { return [group.key, group.title]; }), [["route:The Deadmines:17", "The Deadmines (17–22)"]]);
  assert.deepEqual(groups[0].entries.map(function nameOf(entry) { return entry.item.name; }).sort(), ["Defias Boots", "Defias Helm"]);
});

const DUST = 10;
const CLOAK_ENCHANT = 5;
const CLOAK_RECIPE = 101;

function useCloakEnchant(): void {
  window.FOREVER_CRAFTING_ITEMS = { [DUST]: { name: "Strange Dust", quality: "COMMON", icon: null } };
  useRecipes([{ id: CLOAK_RECIPE, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 2]] }]);
  window.FOREVER_ENCHANTS = { effects: { [CLOAK_ENCHANT]: { text: "Agility +7", stats: { AGILITY: 7 } } }, recipes: { [CLOAK_RECIPE]: [CLOAK_ENCHANT, 0] }, items: {}, fits: [[{ slots: ["CLOAK"] }]] };
}

function enchantBrief(entry: PlanEntry): [string, number | null] | null {
  const enchant = planEntryView(entry).enchant;
  if (enchant === null) {
    return null;
  }
  return [enchant.text, enchant.price];
}

test("a pick's enchant shows its maker and counts in the total until your own copy carries it", function planEnchant() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 5 } });
  const { character, snapshot, state } = resetPlanner([cloak]);
  useCloakEnchant();
  snapshot.faction = "Horde";
  state.tsm = tsmPrices({ prices: { 70: listed(49900), [DUST]: listed(500) } });
  const alt = inventoryCharacter("Mira", { professions: [{ name: "Enchanting", recipeIds: [CLOAK_RECIPE] }] });
  state.inventory = inventoryOf([alt]);
  pickToEnchant("BACK", cloak, CLOAK_ENCHANT);
  function shown(): PlanEntry {
    forgetAllEntries();
    return planGroups(character, snapshot)[0].entries[0];
  }
  assert.deepEqual([shown().kind, shown().price, enchantBrief(shown())], ["auction", 49900, ["+ Agility +7, by Mira: ", 1000]]);
  assert.equal(planEntryView(shown()).enchant?.materials, "2 Strange Dust");
  assert.equal(planCost(planGroups(character, snapshot), snapshot)?.total, 50900);
  state.inventory = inventoryOf([alt, inventoryCharacter("Test Hero", { bags: { 70: 1 }, gearCopies: { bags: { 70: [{ bonusIds: [], enchantId: 0 }] } }, unboundGear: { bags: {} } })]);
  assert.deepEqual([shown().kind, shown().price, enchantBrief(shown())], ["owned", null, ["+ Agility +7, by another enchanter: ", 1000]]);
  assert.equal(planCost(planGroups(character, snapshot), snapshot)?.total, 1000);
  state.inventory = inventoryOf([alt, inventoryCharacter("Test Hero", { bags: { 70: 1 }, gearCopies: { bags: { 70: [{ bonusIds: [], enchantId: CLOAK_ENCHANT }] } } })]);
  assert.equal(enchantBrief(shown()), null);
  assert.equal(planCost(planGroups(character, snapshot), snapshot), null);
});

test("a pick whose enchant can't be priced now still names it, and one without an enchant says nothing", function unpricedPlanEnchant() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth" });
  const { character, snapshot } = resetPlanner([cloak]);
  useCloakEnchant();
  pickToEnchant("BACK", cloak, CLOAK_ENCHANT);
  assert.deepEqual(enchantBrief(planGroups(character, snapshot)[0].entries[0]), ["+ Agility +7", null]);
  togglePick("BACK", cloak);
  togglePick("BACK", cloak);
  assert.equal(enchantBrief(planGroups(character, snapshot)[0].entries[0]), null);
});

function buyOptionsOf(slotKey: string, item: Item, worn: boolean): UpgradeOptions {
  return Object.assign(optionsOf(slotKey, item, null), { best: buyCandidate(item, { worn: worn }) });
}

test("filling the plan from the buy list skips the gear you already wear", function skipsWornRows() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK" });
  const belt = sampleItem({ id: 71, name: "Plain Belt", slot: "WAIST" });
  const { character, state } = resetPlanner([cloak, belt]);
  useCloakEnchant();
  state.upgradeOptions = [buyOptionsOf("WAIST", belt, true), buyOptionsOf("BACK", cloak, false)];
  addBestUpgrades();
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 70 }] });
});

test("a change to the plan ranks the buy list again, which counts your picks, and not the list of all upgrades", function rerankOnPick() {
  const helm = sampleItem({ id: 1, name: "Helm A" });
  resetPlanner([helm]);
  let redraws = 0;
  usePageRedraw(function countRedraw() { redraws += 1; });
  togglePick("HEAD", helm);
  assert.equal(redraws, 0);
  chooseGearList("buys");
  assert.equal(redraws, 1);
  removePick("HEAD", helm);
  togglePick("HEAD", helm);
  emptyPlan();
  undoEmptyPlan();
  assert.equal(redraws, 5);
  chooseGearList("upgrades");
  togglePick("HEAD", helm);
  assert.equal(redraws, 6);
});

test("a random-suffix pick for sale is bought at the cheapest version's price, unless that's over your gold limit or you have it", function boughtSuffixPick() {
  const monkeySuffix: RandomSuffix = { name: "of the Monkey", bonusId: 7001, stats: { AGILITY: 3 } };
  const tigerSuffix: RandomSuffix = { name: "of the Tiger", bonusId: 7002, stats: { STRENGTH: 3 } };
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", randomSuffixes: [monkeySuffix, tigerSuffix] });
  const { character, snapshot, state } = resetPlanner([cloak]);
  snapshot.faction = "Horde";
  state.tsm = tsmPrices({ prices: { 3: listed(4500) } });
  const tiger = itemWithSuffix(cloak, tigerSuffix);
  togglePick("BACK", tiger);
  const group = planGroups(character, snapshot)[0];
  assert.equal(group.title, "Buy on the auction house");
  assert.deepEqual([group.entries[0].kind, group.entries[0].price, group.entries[0].offPathNote], ["auction", 4500, ""]);
  assert.equal(planEntryView(group.entries[0]).priceLabel, "Auction house: from ");
  assert.deepEqual(offPathCandidates(slotOf("BACK"), snapshot, character, [tiger], state), [], "its row isn't marked");
  character.maxGoldPerUpgrade = 0;
  forgetAllEntries();
  const tooExpensive = planGroups(character, snapshot)[0];
  assert.deepEqual([tooExpensive.title, tooExpensive.entries[0].offPathNote], ["Other", ""]);
  character.maxGoldPerUpgrade = undefined;
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 3: 1 }, gearCopies: { bags: { 3: [{ bonusIds: [tigerSuffix.bonusId], enchantId: 0 }] } } })]);
  forgetAllEntries();
  assert.equal(planGroups(character, snapshot)[0].title, "You have it");
});

const MONKEY: RandomSuffix = { name: "of the Monkey", bonusId: 7001, stats: { AGILITY: 3 } };
const TIGER: RandomSuffix = { name: "of the Tiger", bonusId: 7002, stats: { STRENGTH: 3 } };

interface PlannedPlace {
  title: string;
  kind: string;
  price: number | null;
  note: string;
  isMarked: boolean;
}

function plannedPlace(fields: Partial<Item>, suffix: RandomSuffix | null, prepare: (state: PlannerState, character: Character) => void): PlannedPlace {
  const cloak = sampleItem(Object.assign({ id: 3, name: "Wild Cloak", slot: "CLOAK", itemSubclass: "Cloth" }, fields));
  let pick = cloak;
  if (suffix !== null) {
    cloak.randomSuffixes = [suffix];
    pick = itemWithSuffix(cloak, suffix);
  }
  const { character, snapshot, state } = resetPlanner([cloak]);
  snapshot.faction = "Horde";
  prepare(state, character);
  togglePick("BACK", pick);
  const [group] = planGroups(character, snapshot);
  const [entry] = group.entries;
  return { title: group.title, kind: entry.kind, price: entry.price, note: entry.offPathNote, isMarked: offPathCandidates(slotOf("BACK"), snapshot, character, [pick], state).length > 0 };
}

function listAt(state: PlannerState, copper: number): void {
  state.tsm = tsmPrices({ prices: { 3: listed(copper) } });
}

const REWARD: Partial<Item> = { sources: [{ type: "quest", questId: 40, quest: "Cloak Quest", zone: "Tanaris", level: 40 }] };

test("a random-suffix pick is filed like any auction house pick, whatever its state", function filesSuffixPicks() {
  const cases: [Partial<Item>, (state: PlannerState, character: Character) => void][] = [
    [{}, function forSale(state) { listAt(state, 4500); }],
    [{}, function soldOut(state) { state.tsm = tsmPrices({}); }],
    [{}, function withoutPrices(state) { state.tsm = null; }],
    [{}, function overTheLimit(state, character) { listAt(state, 45000); character.maxGoldPerUpgrade = 1; }],
    [REWARD, function rewardForSale(state) { listAt(state, 4500); }],
    [REWARD, function rewardOffPath(state, character) { character.route = { startLevel: 40, legs: [{ zone: "Feralas", toLevel: 50 }] }; state.tsm = null; }],
    [REWARD, function rewardOffPathForSale(state, character) { character.route = { startLevel: 40, legs: [{ zone: "Feralas", toLevel: 50 }] }; listAt(state, 4500); }]
  ];
  for (const [fields, prepare] of cases) {
    assert.deepEqual(plannedPlace(fields, MONKEY, prepare), plannedPlace(fields, null, prepare), prepare.name);
  }
  assert.deepEqual(plannedPlace({}, MONKEY, cases[1][1]), { title: "Other", kind: "unknown", price: null, note: "", isMarked: false });
  assert.equal(plannedPlace(REWARD, MONKEY, cases[4][1]).title, "Tanaris", "a quest within reach keeps its own place");
  assert.equal(plannedPlace(REWARD, MONKEY, cases[6][1]).title, "Buy on the auction house");
});

test("a random-suffix pick that binds when picked up is still no longer obtainable once nothing gives it", function marksBoundSuffixPick() {
  assert.deepEqual(plannedPlace({ binding: "ON_ACQUIRE" }, MONKEY, function forSale(state) { listAt(state, 4500); state.questie = questieDetails({}); }), { title: "Other", kind: "unknown", price: null, note: "No longer obtainable", isMarked: true });
});

test("the page ranks the list the switch shows: buying lists gear only the auction house sells for its price", function ranksShownList() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 5 } });
  const { state } = resetPlanner([cloak]);
  state.tsm = tsmPrices({ prices: { 70: listed(4500) } });
  usePageRedraw(render);
  chooseGearList("buys");
  assert.equal(state.upgradesBySlot.BACK.best.buy?.itemCost, 4500);
  chooseGearList("upgrades");
  assert.equal(state.upgradesBySlot.BACK.best.item.name, "Sentry Cloak");
  assert.equal(state.upgradesBySlot.BACK.best.buy, undefined);
});

const CAT = "druid-feral-cat";

test("a pick made in Buy and enchant on an item for sale is one to buy, and one from the other list or that you have isn't", function marksPicksToBuy() {
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK" });
  const { character, state } = resetPlanner([cloak]);
  toggleBuy("BACK", buyCandidate(cloak, FOR_SALE));
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, toBuy: true }] });
  assert.equal(isPicked(character, "BACK", cloak), true, "the other list shows it as picked too");
  togglePick("BACK", cloak);
  assert.deepEqual(characterPlan(character), {}, "a click there takes it out");
  togglePick("BACK", cloak);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3 }] });
  toggleBuy("BACK", buyCandidate(cloak, FOR_SALE));
  toggleBuy("BACK", buyCandidate(cloak, YOURS));
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3 }] });
  emptyPlan();
  state.upgradeOptions = [optionsOf("BACK", cloak, null)];
  addBestUpgrades();
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3 }] });
  emptyPlan();
  state.upgradeOptions[0] = Object.assign(optionsOf("BACK", cloak, null), { best: buyCandidate(cloak, FOR_SALE) });
  addBestUpgrades();
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, toBuy: true }] });
  emptyPlan();
  undoEmptyPlan();
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, toBuy: true }] });
});

test("a pick from the list of all upgrades that gets its enchant in Buy and enchant is one to buy from then on, while it's for sale", function marksEnchantedPick() {
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK" });
  const { character } = resetPlanner([cloak]);
  useCloakEnchant();
  const enchant: EnchantChoice = { enchantId: CLOAK_ENCHANT, isKit: false, name: "Agility +7", maker: { kind: "self" }, cost: 1000, materials: [] };
  const enchanted = withEnchant(cloak, CLOAK_ENCHANT);
  togglePick("BACK", cloak);
  toggleBuy("BACK", buyCandidate(enchanted, { itemCost: 4500, enchant: enchant }));
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, enchantId: CLOAK_ENCHANT, toBuy: true }] });
  removePick("BACK", cloak);
  togglePick("BACK", cloak);
  toggleBuy("BACK", buyCandidate(enchanted, Object.assign({ enchant: enchant }, YOURS)));
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 3, enchantId: CLOAK_ENCHANT }] });
});

interface PlacedPick {
  title: string;
  kind: string;
  price: number | null;
}

type Preparation = (state: PlannerState, character: Character) => void;

const VENDOR_CLOAK: Partial<Item> = { sources: [{ type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", price: 5000 }] };
const CRAFTED_CLOAK: Partial<Item> = { sources: [{ type: "craft", profession: "Tailoring", recipeId: 34, reagents: [{ id: 91, quantity: 1 }] }] };
const REWARD_OR_VENDOR: Partial<Item> = { sources: [{ type: "quest", questId: 40, quest: "Cloak Quest", zone: "Tanaris", level: 40 }, { type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", price: 5000 }] };
const DUNGEON_CLOAK: Partial<Item> = { sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] };

function placedPick(fields: Partial<Item>, pick: Omit<PlanPick, "itemId">, prepare: Preparation): PlacedPick {
  const cloak = sampleItem(Object.assign({ id: 3, name: "Wild Cloak", slot: "CLOAK", itemSubclass: "Cloth" }, fields));
  if (pick.suffixName) {
    cloak.randomSuffixes = [MONKEY, TIGER];
  }
  const { character, snapshot, state } = resetPlanner([cloak]);
  window.FOREVER_CRAFTING_ITEMS = {};
  useRecipes([trainerRecipe(34, "Tailoring")]);
  snapshot.faction = "Horde";
  prepare(state, character);
  character.plans = { [CAT]: { BACK: [Object.assign({ itemId: 3 }, pick)] } };
  const [group] = planGroups(character, snapshot);
  return { title: group.title, kind: group.entries[0].kind, price: group.entries[0].price };
}

function forSale(state: PlannerState): void {
  listAt(state, 4500);
}

function forSaleOnPath(state: PlannerState, character: Character): void {
  listAt(state, 4500);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] };
}

function forSaleInDungeons(state: PlannerState, character: Character): void {
  listAt(state, 4500);
  character.playstyle = "dungeons";
}

test("a pick to buy stands under the auction house with its price while it's for sale, wherever else it comes from", function filesPicksToBuy() {
  const elsewhere: [Partial<Item>, Preparation, string][] = [
    [REWARD, forSale, "Tanaris"],
    [REWARD, forSaleOnPath, "Tanaris (43–48)"],
    [DUNGEON_CLOAK, forSale, "Zul'Farrak (dungeon in Tanaris)"],
    [DUNGEON_CLOAK, forSaleOnPath, "Zul'Farrak (dungeon in Tanaris)"],
    [DUNGEON_CLOAK, forSaleInDungeons, "Zul'Farrak (dungeon in Tanaris)"]
  ];
  const bought: PlacedPick = { title: "Buy on the auction house", kind: "auction", price: 4500 };
  for (const [fields, prepare, title] of elsewhere) {
    assert.deepEqual(placedPick(fields, { toBuy: true }, prepare), bought, prepare.name + ", " + title);
    assert.deepEqual(placedPick(fields, { toBuy: true, suffixName: TIGER.name }, prepare), bought, prepare.name + " with a suffix, " + title);
    assert.equal(placedPick(fields, {}, prepare).title, title, "a pick from the other list, or saved before there were two");
  }
});

function overTheLimit(state: PlannerState, character: Character): void {
  listAt(state, 45000);
  character.maxGoldPerUpgrade = 1;
}

test("a pick to buy that's sold out, over your gold limit or without prices is filed like any other pick", function filesUnbuyablePicks() {
  const states: Preparation[] = [
    function soldOut(state) { state.tsm = tsmPrices({}); },
    function withoutPrices(state) { state.tsm = null; },
    function soldOutOnPath(state, character) { state.tsm = null; character.route = { startLevel: 40, legs: [{ zone: "Feralas", toLevel: 50 }] }; }
  ];
  for (const prepare of states) {
    for (const fields of [{}, REWARD, DUNGEON_CLOAK, CRAFTED_CLOAK, REWARD_OR_VENDOR]) {
      assert.deepEqual(placedPick(fields, { toBuy: true }, prepare), placedPick(fields, {}, prepare), prepare.name);
      assert.notEqual(placedPick(fields, { toBuy: true }, prepare).kind, "auction", prepare.name);
    }
  }
  for (const fields of [{}, REWARD, DUNGEON_CLOAK, CRAFTED_CLOAK]) {
    assert.deepEqual(placedPick(fields, { toBuy: true }, overTheLimit), placedPick(fields, {}, overTheLimit));
  }
  assert.deepEqual(placedPick(REWARD_OR_VENDOR, { toBuy: true }, overTheLimit), { title: "Orgrimmar", kind: "vendor", price: 5000 }, "the vendor is within the limit");
});

function pricedAt(cloak: number): Preparation {
  return function hasPrices(state, character) {
    state.tsm = tsmPrices({ prices: { 3: listed(cloak), 91: listed(5000) } });
    state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 200, recipeIds: [34] }];
  };
}

test("a pick to buy goes to the cheapest of the auction house, a vendor and your own craft, however little it saves, and moves when that changes", function filesCheapestBuy() {
  const onAuction: PlacedPick = { title: "Buy on the auction house", kind: "auction", price: 4900 };
  const atVendor: PlacedPick = { title: "Orgrimmar", kind: "vendor", price: 5000 };
  const crafted: PlacedPick = { title: "Craft", kind: "craft", price: 5000 };
  assert.deepEqual(placedPick(VENDOR_CLOAK, { toBuy: true }, pricedAt(5100)), atVendor);
  assert.deepEqual(placedPick(VENDOR_CLOAK, { toBuy: true }, pricedAt(4900)), onAuction);
  assert.deepEqual(placedPick(CRAFTED_CLOAK, { toBuy: true }, pricedAt(5100)), crafted);
  assert.deepEqual(placedPick(CRAFTED_CLOAK, { toBuy: true }, pricedAt(4900)), onAuction);
  assert.deepEqual(placedPick(REWARD_OR_VENDOR, { toBuy: true }, pricedAt(5100)), atVendor, "you buy it, so not under its quest");
  assert.deepEqual(placedPick(VENDOR_CLOAK, {}, pricedAt(4900)), atVendor, "a pick from the other list, or saved before there were two, keeps the 15% rule");
  assert.deepEqual(placedPick(CRAFTED_CLOAK, {}, pricedAt(4900)), crafted);
});

test("crafting can't choose a random suffix, so a pick to buy with one is bought, and so is one whose craft has no price or which you can't make", function buysWhatCraftingCant() {
  const bought: PlacedPick = { title: "Buy on the auction house", kind: "auction", price: 9000 };
  function unpricedMaterials(state: PlannerState, character: Character): void {
    pricedAt(9000)(state, character);
    listAt(state, 9000);
  }
  function unknownRecipe(state: PlannerState, character: Character): void {
    pricedAt(9000)(state, character);
    state.snapshots[character.slug].professions = [];
  }
  assert.deepEqual(placedPick(CRAFTED_CLOAK, { toBuy: true, suffixName: TIGER.name }, pricedAt(9000)), bought);
  assert.equal(placedPick(CRAFTED_CLOAK, { suffixName: TIGER.name }, pricedAt(9000)).title, "Craft", "only a pick to buy");
  assert.deepEqual(placedPick(CRAFTED_CLOAK, { toBuy: true }, unpricedMaterials), bought);
  assert.deepEqual(placedPick(CRAFTED_CLOAK, {}, unpricedMaterials), { title: "Craft", kind: "craft", price: null });
  assert.deepEqual(placedPick(CRAFTED_CLOAK, { toBuy: true }, unknownRecipe), bought);
  assert.equal(placedPick(CRAFTED_CLOAK, {}, unknownRecipe).title, "Craft", "a trainer teaches it");
});

function copyOf(suffixes: RandomSuffix[], enchantId?: number): GearCopy {
  return { bonusIds: suffixes.map(function bonusOf(suffix) { return suffix.bonusId; }), enchantId: enchantId || 0 };
}

function heldIn(place: "bags" | "bank" | "mail", copies: GearCopy[]): Partial<InventoryCharacter> {
  return { [place]: { 3: copies.length }, gearCopies: { [place]: { 3: copies } } };
}

function ownedPlace(pick: Omit<PlanPick, "itemId">, holders: InventoryCharacter[]): string {
  const cloak = sampleItem({ id: 3, name: "Wild Cloak", slot: "CLOAK", itemSubclass: "Cloth", randomSuffixes: [MONKEY, TIGER], sources: REWARD.sources });
  const { character, snapshot, state } = resetPlanner([cloak]);
  useStatEnchants();
  snapshot.faction = "Horde";
  listAt(state, 4500);
  state.inventory = inventoryOf(holders);
  character.plans = { [CAT]: { BACK: [Object.assign({ itemId: 3 }, pick)] } };
  const [group] = planGroups(character, snapshot);
  const source = group.entries[0].source;
  if (group.title !== "You have it" || source === null) {
    return group.title;
  }
  return describeSource(source);
}

test("a pick you bought is one you have, in your mailbox, your bags or with another character of yours", function hasBoughtPick() {
  const pick = { toBuy: true as const, suffixName: TIGER.name };
  assert.equal(ownedPlace(pick, [inventoryCharacter("Test Hero", heldIn("mail", [copyOf([TIGER])]))]), "You have it, in your mailbox");
  assert.equal(ownedPlace(pick, [inventoryCharacter("Test Hero", heldIn("bags", [copyOf([TIGER])]))]), "You have it, in your bags");
  assert.equal(ownedPlace(pick, [inventoryCharacter("Mira", { bags: { 3: 1 }, unboundGear: { bags: { 3: [copyOf([TIGER])] } } })]), "On Mira, in the bags: mail it");
});

test("a random-suffix pick is one you have only once a copy has its suffix, or when nothing says which suffix your copy has", function hasOnlyOwnSuffix() {
  const monkeyInBags = heldIn("bags", [copyOf([MONKEY])]);
  function heldBy(fields: Partial<InventoryCharacter>): InventoryCharacter[] {
    return [inventoryCharacter("Test Hero", fields)];
  }
  assert.equal(ownedPlace({ toBuy: true, suffixName: TIGER.name }, heldBy(monkeyInBags)), "Buy on the auction house");
  assert.equal(ownedPlace({ toBuy: true, suffixName: TIGER.name, enchantId: 5 }, heldBy(monkeyInBags)), "Buy on the auction house", "its enchant makes no difference");
  assert.equal(ownedPlace({ suffixName: TIGER.name }, heldBy(monkeyInBags)), "Tanaris");
  assert.equal(ownedPlace({ suffixName: MONKEY.name }, heldBy(monkeyInBags)), "You have it, in your bags");
  assert.equal(ownedPlace({ suffixName: MONKEY.name, enchantId: 5 }, heldBy(monkeyInBags)), "You have it, in your bags");
  assert.equal(ownedPlace({}, heldBy(monkeyInBags)), "You have it, in your bags", "picked without a suffix, any will do");
  const both: Partial<InventoryCharacter> = { bags: { 3: 1 }, bank: { 3: 1 }, gearCopies: { bags: { 3: [copyOf([MONKEY])] }, bank: { 3: [copyOf([TIGER])] } } };
  assert.equal(ownedPlace({ suffixName: TIGER.name }, heldBy(both)), "You have it, in your bank", "where that copy is");
  assert.equal(ownedPlace({ enchantId: 5 }, heldBy({ bags: { 3: 1 }, bank: { 3: 1 }, gearCopies: { bags: { 3: [copyOf([TIGER])] }, bank: { 3: [{ bonusIds: [TIGER.bonusId], enchantId: 5 }] } } })), "You have it, in your bank", "the copy with its enchant");
  assert.equal(ownedPlace({ toBuy: true, suffixName: TIGER.name }, heldBy({ bags: { 3: 1 } })), "You have it, in your bags", "no link is saved");
});

test("a ring picked for one finger is picked when a list shows it for the other one, and a second click takes it out", function followsRingToOtherFinger() {
  const ring = sampleItem({ id: 71, name: "Plain Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, state } = resetPlanner([ring]);
  const candidate = buyCandidate(ring, FOR_SALE);
  toggleBuy("FINGER_1", candidate);
  assert.equal(isPicked(character, "FINGER_2", ring), true);
  state.upgradeOptions = [Object.assign(optionsOf("FINGER_2", ring, null), { best: candidate })];
  addBestUpgrades();
  assert.deepEqual(characterPlan(character), { FINGER_1: [{ itemId: 71, toBuy: true }] });
  toggleBuy("FINGER_2", candidate);
  assert.deepEqual(characterPlan(character), {});
  togglePick("FINGER_2", ring);
  togglePick("FINGER_1", ring);
  assert.deepEqual(characterPlan(character), {});
});

test("of the same ring planned twice, each entry names a copy of its own", function namesBothRings() {
  const ring = sampleItem({ id: 71, name: "Plain Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot, state } = resetPlanner([ring]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 71: 1 }, bank: { 71: 1 }, gearCopies: { bags: { 71: [{ bonusIds: [], enchantId: 0 }] }, bank: { 71: [{ bonusIds: [], enchantId: 0 }] } } })]);
  character.plans = { [CAT]: { FINGER_1: [{ itemId: 71 }], FINGER_2: [{ itemId: 71 }] } };
  assert.deepEqual(placesInPlan(character, snapshot), ["You have it, in your bags", "You have it, in your bank"]);
});

function planDaggers(bagEnchantId: number, bankEnchantId: number, mainHand: PlanPick, offHand: PlanPick): ReturnType<typeof resetPlanner> {
  const dagger = sampleItem({ id: 71, name: "Plain Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", binding: "ON_EQUIP", weapon: { damagePerSecond: 40 } });
  const page = resetPlanner([dagger]);
  useStatEnchants();
  Object.assign(page.snapshot, { faction: "Horde", className: "Rogue", talentSpecs: ["rogue-combat"] });
  const bagCopy = copyOf([], bagEnchantId);
  const bankCopy = copyOf([], bankEnchantId);
  const held: Partial<InventoryCharacter> = { bags: { 71: 1 }, bank: { 71: 1 }, gearCopies: { bags: { 71: [bagCopy] }, bank: { 71: [bankCopy] } }, unboundGear: { bags: {}, bank: { 71: [bankCopy] } } };
  page.state.inventory = inventoryOf([inventoryCharacter("Test Hero", held), inventoryCharacter("Mira", { professions: [{ name: "Enchanting", recipeIds: [101] }] })]);
  page.character.plans = { "rogue-combat": { MAIN_HAND: [mainHand], OFF_HAND: [offHand] } };
  return page;
}

function placesInPlan(character: Character, snapshot: Snapshot): string[] {
  return planGroups(character, snapshot).flatMap(entriesOf).map(function placeOf(entry) { return describeSource(entry.source as ItemSource); });
}

test("without other players' enchanters, two hands that need another enchant still each get their own copy", function sharesCopiesWithoutOthers() {
  const page = planDaggers(0, 0, { itemId: 71, enchantId: 5 }, { itemId: 71, enchantId: 6 });
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: { 101: [5, 0], 102: [5, 0], 103: [6, 0] }, fits: [[{ slots: ["WEAPON"] }]] });
  useRecipes([[101, 10], [102, 1], [103, 1]].map(function recipeOf([id, dust]) {
    return { id: id, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, dust]] };
  }));
  page.state.tsm = tsmPrices({ prices: { [DUST]: listed(500) } });
  page.state.settings.usesOtherEnchanters = false;
  assert.deepEqual(placesInPlan(page.character, page.snapshot), ["You have it, in your bank", "You have it, in your bags"]);
});

test("the character view and Refresh count your one enchanted copy for one hand, as the plan does", function countsEnchantedCopyOnce() {
  const { character, snapshot } = planDaggers(5, 0, { itemId: 71 }, { itemId: 71 });
  assert.deepEqual(planGroups(character, snapshot).flatMap(entriesOf).map(function enchantOf(entry) { return entry.item.enchantId; }), [5, undefined]);
  function shownEnchant(slotKey: string): number | undefined {
    return paperDollSlotView(slotOf(slotKey), snapshot, character, null).ghost?.enchantId;
  }
  assert.deepEqual([shownEnchant("MAIN_HAND"), shownEnchant("OFF_HAND")], [5, undefined]);
  const worn = sampleItem({ id: 72, name: "Old Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40 }, stats: { AGILITY: 1 } });
  snapshot.equipment = { MAIN_HAND: worn, OFF_HAND: worn };
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Plain Dagger"]);
  assert.deepEqual(Object.keys(characterPlan(character)), ["MAIN_HAND"]);
});

test("Refresh drops a pick to buy once you wear it, and keeps it to buy when it moves to the ring it beats", function prunesPicksToBuy() {
  const ring = sampleItem({ id: 71, name: "Middling Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 8 } });
  const { character, snapshot } = resetPlanner([ring]);
  toggleBuy("FINGER_1", buyCandidate(ring, FOR_SALE));
  snapshot.equipment.FINGER_1 = sampleItem({ id: 72, name: "Strong Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 20 } });
  assert.deepEqual(pruneGearPlan(character, snapshot), []);
  assert.deepEqual(characterPlan(character), { FINGER_2: [{ itemId: 71, toBuy: true }] });
  snapshot.equipment.FINGER_2 = ring;
  assert.deepEqual(pruneGearPlan(character, snapshot), ["Middling Ring"]);
});

const CLOAK_STAMINA = 6;

interface BuyPage {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

function openBuyList(cloak: Item, inventory: InventoryCharacter[]): BuyPage {
  const page = resetPlanner([cloak]);
  useCloakEnchant();
  (window.FOREVER_ENCHANTS as EnchantData).effects[CLOAK_STAMINA] = { text: "Stamina +3", stats: { STAMINA: 3 } };
  page.snapshot.faction = "Horde";
  page.snapshot.money = 100000;
  page.state.tsm = tsmPrices({ prices: { 70: listed(4500), [DUST]: listed(500) } });
  page.state.inventory = inventoryOf([inventoryCharacter("Mira", { money: 100000, professions: [{ name: "Enchanting", recipeIds: [CLOAK_RECIPE] }] })].concat(inventory));
  usePageRedraw(render);
  chooseGearList("buys");
  return page;
}

function buyRow(): BuyCandidate {
  return (buyListView()?.levels || [])[0].entries[0].candidate;
}

function shownEntry(page: BuyPage): [string, number | null, [string, number | null] | null] {
  const [group] = planGroups(page.character, page.snapshot);
  return [group.title, group.entries[0].price, enchantBrief(group.entries[0])];
}

function totalOf(page: BuyPage): number | undefined {
  return planCost(planGroups(page.character, page.snapshot), page.snapshot)?.total;
}

test("what you pick in Buy and enchant costs in the plan what its row says, with a quest that gives it too", function plansWhatTheRowCosts() {
  const cloak = sampleItem(Object.assign({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 20 } }, REWARD));
  const page = openBuyList(cloak, []);
  const row = buyRow();
  assert.deepEqual([row.buy.itemCost, row.buy.enchant?.cost], [4500, 1000]);
  toggleBuy("BACK", row);
  assert.deepEqual(shownEntry(page), ["Buy on the auction house", 4500, ["+ Agility +7, by Mira: ", 1000]]);
  assert.equal(totalOf(page), 5500);
  chooseGearList("upgrades");
  assert.deepEqual(shownEntry(page), ["Buy on the auction house", 4500, ["+ Agility +7, by Mira: ", 1000]], "whichever list shows");
  togglePick("BACK", cloak);
  togglePick("BACK", cloak);
  assert.deepEqual(shownEntry(page), ["Tanaris", null, null]);
});

test("a row and its plan entry always show the same place and price, also once another way gets cheaper", function agreesWithItsRow() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 20 }, sources: (VENDOR_CLOAK.sources || []).concat(CRAFTED_CLOAK.sources || []) });
  const page = openBuyList(cloak, []);
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.concat(trainerRecipe(34, "Tailoring"));
  page.snapshot.professions = [{ name: "Tailoring", skillPoints: 200, recipeIds: [34] }];
  function pricesAt(auction: number, cloth: number): [string, number | null, number | undefined][] {
    page.state.tsm = tsmPrices({ prices: { 70: listed(auction), 91: listed(cloth), [DUST]: listed(500) } });
    forgetAllEntries();
    render();
    const row = buyRow();
    const [place, price] = shownEntry(page);
    return [[row.buy.source?.type || "auction", row.buy.itemCost, row.buy.enchant?.cost], [place, price, totalOf(page)]];
  }
  addBestUpgrades();
  assert.deepEqual(pricesAt(5100, 6000), [["vendor", 5000, 1000], ["Orgrimmar", 5000, 6000]]);
  assert.deepEqual(pricesAt(4900, 6000), [["auction", 4900, 1000], ["Buy on the auction house", 4900, 5900]]);
  assert.deepEqual(pricesAt(4900, 4800), [["craft", 4800, 1000], ["Craft", 4800, 5800]]);
  chooseGearList("upgrades");
});

test("of two recipes for one enchant, the plan names the maker and the price its row names", function agreesOnEnchantMaker() {
  const cheapRecipe = 102;
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 20 } });
  const page = openBuyList(cloak, []);
  addBestUpgrades();
  function waysWith(dearDust: number): (EnchantChoice | null | undefined)[] {
    window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: { [CLOAK_RECIPE]: [CLOAK_ENCHANT, 0], [cheapRecipe]: [CLOAK_ENCHANT, 0] } });
    useRecipes([Object.assign(trainerRecipe(CLOAK_RECIPE, "Enchanting"), { reagents: [[DUST, dearDust]] }), Object.assign(trainerRecipe(cheapRecipe, "Enchanting"), { reagents: [[DUST, 6]] })]);
    forgetAllEntries();
    render();
    return [buyRow().buy.enchant, planGroups(page.character, page.snapshot)[0].entries[0].enchant?.choice];
  }
  const dear: EnchantChoice = { enchantId: CLOAK_ENCHANT, isKit: false, name: "Agility +7", maker: { kind: "alt", name: "Mira" }, cost: 4000, materials: [{ id: DUST, quantity: 8 }] };
  assert.deepEqual(waysWith(8), [dear, dear]);
  const cheap: EnchantChoice = { enchantId: CLOAK_ENCHANT, isKit: false, name: "Agility +7", maker: { kind: "other" }, cost: 3000, materials: [{ id: DUST, quantity: 6 }] };
  assert.deepEqual(waysWith(10), [cheap, cheap], "more than half as much again");
  chooseGearList("upgrades");
});

test("one kit you have goes on one item of the plan; the next is bought", function sharesKitsInPlan() {
  const kit = 20;
  const kitEnchant = 8;
  const boots = sampleItem({ id: 71, name: "Trail Boots", slot: "FEET" });
  const pants = sampleItem({ id: 72, name: "Trail Pants", slot: "LEGS" });
  const dagger = sampleItem({ id: 73, name: "Trail Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger" });
  const page = resetPlanner([boots, pants, dagger]);
  page.snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = { [kit]: { name: "Sturdy Kit", quality: "COMMON", icon: null } };
  window.FOREVER_ENCHANTS = { effects: { [kitEnchant]: { text: "Agility +4", stats: { AGILITY: 4 } } }, recipes: {}, items: { [kit]: { enchant: kitEnchant, fits: 0, requiredLevel: 0 } }, fits: [[{ slots: ["FEET", "LEGS", "WEAPON"] }]] };
  page.state.tsm = tsmPrices({ prices: { 71: listed(1000), 72: listed(1000), 73: listed(1000), [kit]: listed(300) } });
  page.character.plans = { [CAT]: { FEET: [{ itemId: 71, enchantId: kitEnchant }], LEGS: [{ itemId: 72, enchantId: kitEnchant }] } };
  function kitLines(count: number): (string | null)[] {
    page.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [kit]: count } })]);
    const entries = planGroups(page.character, page.snapshot).flatMap(function entriesOf(group) { return group.entries; });
    return entries.map(function kitLine(entry) { return JSON.stringify(enchantBrief(entry)); }).sort();
  }
  const own = JSON.stringify(["+ Sturdy Kit, in your bags", null]);
  const bought = JSON.stringify(["+ Sturdy Kit: ", 300]);
  assert.deepEqual(kitLines(2), [own, own]);
  assert.deepEqual(kitLines(1), [own, bought].sort());
  assert.equal(planCost(planGroups(page.character, page.snapshot), page.snapshot)?.total, 2300);
  assert.deepEqual(kitLines(0), [bought, bought]);
  page.character.plans = { [CAT]: { MAIN_HAND: [{ itemId: 73, enchantId: kitEnchant }], OFF_HAND: [{ itemId: 73, enchantId: kitEnchant }] } };
  assert.deepEqual(kitLines(1), [own, bought].sort(), "the same weapon in both hands");
});

test("your own copy picked in the list of all upgrades gets the enchant Buy and enchant suggests, down to the plan's total", function givesOwnedCopyItsEnchant() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", binding: "ON_EQUIP", stats: { AGILITY: 20 } });
  const copy: GearCopy = { bonusIds: [], enchantId: CLOAK_STAMINA };
  const page = openBuyList(cloak, [inventoryCharacter("Test Hero", { bank: { 70: 1 }, gearCopies: { bank: { 70: [copy] } }, unboundGear: { bank: { 70: [copy] } } })]);
  chooseGearList("upgrades");
  const usual = page.state.upgradesBySlot.BACK.best;
  assert.equal(usual.item.enchantId, CLOAK_STAMINA);
  togglePick("BACK", usual.item);
  assert.deepEqual(shownEntry(page), ["You have it", null, null], "nothing left to do for the enchant it has");
  assert.equal(totalOf(page), undefined);
  chooseGearList("buys");
  assert.equal(buyRow().buy.enchant?.enchantId, CLOAK_ENCHANT);
  assert.equal(buyRowPickView(buyRow(), page.character, "BACK").picked, false);
  toggleBuy("BACK", buyRow());
  assert.deepEqual(characterPlan(page.character), { BACK: [{ itemId: 70, enchantId: CLOAK_ENCHANT }] });
  assert.equal(buyRowPickView(buyRow(), page.character, "BACK").picked, true);
  assert.deepEqual(shownEntry(page), ["You have it", null, ["+ Agility +7, by Mira: ", 1000]]);
  assert.equal(totalOf(page), 1000);
  toggleBuy("BACK", buyRow());
  assert.deepEqual(characterPlan(page.character), {}, "with the enchant planned, a click takes it out");
  chooseGearList("upgrades");
});

test("without other players' enchanters the plan names your own enchanter, also when a cheaper recipe of someone else gives the same", function namesOwnEnchanterFirst() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", binding: "ON_EQUIP", stats: { AGILITY: 20 } });
  const page = openBuyList(cloak, []);
  const cheapRecipe = 102;
  useRecipes([{ id: CLOAK_RECIPE, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 2]] }, { id: cheapRecipe, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 1]] }]);
  (window.FOREVER_ENCHANTS as EnchantData).recipes[cheapRecipe] = [CLOAK_ENCHANT, 0];
  pickToEnchant("BACK", cloak, CLOAK_ENCHANT);
  function enchantLine(): [string, number | null] | null {
    forgetAllEntries();
    return enchantBrief(planGroups(page.character, page.snapshot)[0].entries[0]);
  }
  assert.deepEqual(enchantLine(), ["+ Agility +7, by another enchanter: ", 500]);
  page.state.settings.usesOtherEnchanters = false;
  assert.deepEqual(enchantLine(), ["+ Agility +7, by Mira: ", 1000]);
  page.state.inventory = inventoryOf([inventoryCharacter("Mira", { money: 100000 })]);
  assert.deepEqual(enchantLine(), ["+ Agility +7, by another enchanter: ", 500], "an enchant only others make keeps its price");
  page.state.settings.usesOtherEnchanters = true;
  chooseGearList("upgrades");
});

test("giving a planned item its enchant ranks the buy list again", function rerankOnEnchant() {
  const cloak = sampleItem({ id: 70, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 20 } });
  openBuyList(cloak, []);
  const row = buyRow();
  let redraws = 0;
  usePageRedraw(function countRedraw() { redraws += 1; });
  togglePick("BACK", cloak);
  assert.equal(redraws, 1);
  toggleBuy("BACK", row);
  assert.equal(redraws, 2);
  chooseGearList("upgrades");
});

test("after a respec, the old spec's plan keeps the picks its talents made better", function keepsPicksOfOldSpec() {
  const wornBoots = sampleItem({ id: 961, slot: "FEET", stats: { STRENGTH: 6 } });
  const cleverBoots = sampleItem({ id: 962, slot: "FEET", stats: { INTELLECT: 12 } });
  const { character, snapshot, state } = resetPlanner([wornBoots, cleverBoots]);
  Object.assign(snapshot, { className: "Shaman", level: 50, equipment: { FEET: wornBoots }, talentSpecs: ["shaman-elemental"], talentPoints: [{ Elemental: 41 }] });
  character.plans = { "shaman-enhancement": { FEET: [{ itemId: 962 }] } };
  assert.deepEqual(prunePlans(character, snapshot, state, 3, true), []);
  assert.deepEqual(character.plans["shaman-enhancement"], { FEET: [{ itemId: 962 }] });
  Object.assign(snapshot, { talentSpecs: ["shaman-enhancement"], talentPoints: [{ Enhancement: 5 }] });
  assert.deepEqual(prunePlans(character, snapshot, state, 3, true), [cleverBoots.name]);
});
