import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, sampleItem, slotOf } from "./helpers/fixtures.ts";
import type { InventoryCharacter } from "../web/src/crafting-plan.ts";
import { canBeEnchanted, enchantIsCounted, enchantText, fitsEnchant, itemOfCopy, ownedItems, ownedVariants, withEnchant, withoutEnchant } from "../web/src/enchants.ts";
import { characterWeights, exactSlotGain, itemScore } from "../web/src/scoring.ts";
import { emptyBlockList, upgradeOptions } from "../web/src/upgrades.ts";
import type { Character, EnchantData, EnchantFit, Item, RandomSuffix, Snapshot } from "../web/src/types.ts";

const AGILITY_ENCHANT = 1;
const ARMOR_KIT = 2;
const SCOPE = 3;
const FIERY = 4;
const MIGHTY = 5;
const HIT_ENCHANT = 6;
const FISHING = 7;
const UNKNOWN = 999;
const LOOKAHEAD_LEVELS = 3;
const ONE_HANDERS: EnchantFit = { slots: ["WEAPON", "WEAPONMAINHAND", "WEAPONOFFHAND"], subclasses: ["Sword"] };
const STAVES: EnchantFit = { slots: ["TWOHWEAPON"], subclasses: ["Staff"] };
const CHESTS: EnchantFit = { slots: ["CHEST", "ROBE"] };

function useEnchants(): void {
  const data: EnchantData = {
    effects: {
      [AGILITY_ENCHANT]: { text: "Agility +7", stats: { AGILITY: 7 } },
      [ARMOR_KIT]: { text: "Armor +24, Stamina +3", stats: { STAMINA: 3 }, armor: 24 },
      [SCOPE]: { text: "Scope (+5 Damage)", weaponDamage: 5 },
      [FIERY]: { text: "Fiery Weapon", proc: { ppm: 6, damage: 40 } },
      [MIGHTY]: { text: "Crusader", proc: { ppm: 1, buffs: [{ stat: "STRENGTH", amount: 100, seconds: 15 }] } },
      [HIT_ENCHANT]: { text: "Hit +2%", stats: { HIT_RATING: 20 } },
      [FISHING]: { text: "Fishing +5" }
    },
    recipes: {},
    items: {},
    fits: [[ONE_HANDERS, STAVES], [CHESTS]]
  };
  window.FOREVER_ENCHANTS = data;
}

function sword(): Item {
  return sampleItem({ id: 50, name: "Training Sword", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", weapon: { minimumDamage: 10, maximumDamage: 20, speed: 2, damagePerSecond: 7.5 } });
}

function isClose(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) < 0.11;
}

function holdInBags(snapshot: Snapshot, fields: Partial<InventoryCharacter>): InventoryCharacter {
  snapshot.faction = "Horde";
  return inventoryCharacter("Test Hero", fields);
}

test("an enchant's stats and armor are merged into the item, which keeps its own numbers untouched", function mergesStats() {
  resetPlanner();
  useEnchants();
  const boots = sampleItem({ slot: "FEET", armor: 50, stats: { STAMINA: 4 } });
  const enchanted = withEnchant(boots, ARMOR_KIT);
  assert.deepEqual(enchanted.stats, { STAMINA: 7 });
  assert.equal(enchanted.armor, 74);
  assert.equal(enchanted.enchantId, ARMOR_KIT);
  assert.deepEqual(boots.stats, { STAMINA: 4 });
  assert.equal(boots.armor, 50);
  assert.equal(boots.enchantId, undefined);
});

test("an item is enchanted once: another enchant replaces the first, and none gives the bare item back", function replacesEnchant() {
  resetPlanner();
  useEnchants();
  const boots = sampleItem({ slot: "FEET", armor: 50, stats: { STAMINA: 4 } });
  const enchanted = withEnchant(withEnchant(boots, ARMOR_KIT), AGILITY_ENCHANT);
  assert.deepEqual(enchanted.stats, { STAMINA: 4, AGILITY: 7 });
  assert.equal(enchanted.armor, 50);
  assert.equal(enchanted.enchantId, AGILITY_ENCHANT);
  assert.equal(withoutEnchant(enchanted), boots);
  assert.equal(withEnchant(enchanted, 0), boots);
  assert.equal(withoutEnchant(boots), boots);
});

test("an enchant the data doesn't know only names itself on the item, also with no enchant data at all", function keepsUnknownEnchant() {
  resetPlanner();
  const boots = sampleItem({ slot: "FEET", armor: 50, stats: { STAMINA: 4 } });
  assert.equal(withEnchant(boots, AGILITY_ENCHANT).enchantId, AGILITY_ENCHANT);
  useEnchants();
  const enchanted = withEnchant(boots, UNKNOWN);
  assert.equal(enchanted.enchantId, UNKNOWN);
  assert.deepEqual(enchanted.stats, { STAMINA: 4 });
  assert.equal(enchanted.armor, 50);
});

test("a weapon damage enchant adds to every hit, so its damage per second grows by the amount over the speed", function addsWeaponDamage() {
  resetPlanner();
  useEnchants();
  const enchanted = withEnchant(sword(), SCOPE);
  assert.deepEqual(enchanted.weapon, { minimumDamage: 15, maximumDamage: 25, speed: 2, damagePerSecond: 10 });
  assert.equal(itemScore(enchanted, { MAIN_HAND_DPS: 2 }, "MAIN_HAND") - itemScore(sword(), { MAIN_HAND_DPS: 2 }, "MAIN_HAND"), 5);
  const speedless = Object.assign(sword(), { weapon: { damagePerSecond: 7.5 } });
  assert.deepEqual(withEnchant(speedless, SCOPE).weapon, { damagePerSecond: 7.5 });
  assert.equal(withEnchant(sampleItem({}), SCOPE).weapon, undefined);
});

test("a proc enchant counts as its average: damage per second on the weapon, a buff as its stat", function countsProcs() {
  resetPlanner();
  useEnchants();
  assert.deepEqual(withEnchant(sword(), FIERY).weapon, { minimumDamage: 10, maximumDamage: 20, speed: 2, damagePerSecond: 11.5 });
  assert.deepEqual(withEnchant(sword(), MIGHTY).stats, { STRENGTH: 22.1 });
});

test("an enchant has its text, and counts only when something in it has a value", function describesEnchants() {
  resetPlanner();
  useEnchants();
  assert.equal(enchantText(AGILITY_ENCHANT), "Agility +7");
  assert.equal(enchantText(UNKNOWN), "an unknown enchant");
  assert.deepEqual([AGILITY_ENCHANT, ARMOR_KIT, SCOPE, FIERY, FISHING, UNKNOWN].map(enchantIsCounted), [true, true, true, true, false, false]);
});

test("an item fits an enchant when it matches any of the alternatives, slot and type both", function fitsAlternatives() {
  resetPlanner();
  const weapons = [ONE_HANDERS, STAVES];
  assert.equal(fitsEnchant(weapons, sword()), true);
  assert.equal(fitsEnchant(weapons, sampleItem({ slot: "TWOHWEAPON", itemSubclass: "Staff" })), true);
  assert.equal(fitsEnchant(weapons, sampleItem({ slot: "TWOHWEAPON", itemSubclass: "Sword" })), false);
  assert.equal(fitsEnchant([CHESTS], sampleItem({ slot: "ROBE", itemSubclass: "Cloth" })), true);
  assert.equal(fitsEnchant([CHESTS], sampleItem({ slot: "WAIST", itemSubclass: "Cloth" })), false);
  assert.equal(canBeEnchanted(sword()), false, "no enchant data");
  useEnchants();
  assert.equal(canBeEnchanted(sword()), true);
  assert.equal(canBeEnchanted(sampleItem({ slot: "WAIST" })), false);
});

test("an enchant on the worn item lowers what a new item gains", function wornEnchantLowersGain() {
  const { character, snapshot } = resetPlanner();
  useEnchants();
  const weights = characterWeights(character, snapshot);
  const wornGloves = sampleItem({ id: 60, slot: "HAND", stats: { AGILITY: 10 } });
  const newGloves = sampleItem({ id: 61, slot: "HAND", stats: { AGILITY: 20 } });
  snapshot.equipment.HANDS = wornGloves;
  assert.ok(isClose(exactSlotGain(slotOf("HANDS"), snapshot, newGloves, weights), 10 * weights.AGILITY));
  snapshot.equipment.HANDS = withEnchant(wornGloves, AGILITY_ENCHANT);
  assert.ok(isClose(exactSlotGain(slotOf("HANDS"), snapshot, newGloves, weights), 3 * weights.AGILITY));
});

test("hit from an enchant fills the hit cap", function enchantHitFillsCap() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  useEnchants();
  snapshot.equipment.HEAD = sampleItem({ id: 62, slot: "HEAD", stats: { HIT_RATING: 20 } });
  const weights = characterWeights(character, snapshot);
  const hitGloves = sampleItem({ id: 63, slot: "HAND", stats: { HIT_RATING: 30 } });
  assert.equal(weights.HIT_ROOM_RATING, 50);
  assert.ok(isClose(exactSlotGain(slotOf("HANDS"), snapshot, hitGloves, weights), 30 * weights.HIT_RATING));
  snapshot.equipment.HEAD = withEnchant(snapshot.equipment.HEAD, HIT_ENCHANT);
  assert.ok(isClose(exactSlotGain(slotOf("HANDS"), snapshot, hitGloves, weights), 10 * weights.HIT_RATING));
});

const SUFFIXES: RandomSuffix[] = [
  { bonusId: 71, name: "of the Owl", stats: { INTELLECT: 3 } },
  { bonusId: 72, name: "of the Tiger", stats: { AGILITY: 8, STRENGTH: 8 } }
];

function suffixPants(): Item {
  return sampleItem({ id: 70, name: "Woven Pants", slot: "LEGS", binding: "ON_EQUIP", stats: {}, randomSuffixes: SUFFIXES, sources: [] });
}

test("a copy you have is scored with its suffix and its enchant, and the best copy counts", function scoresBestCopy() {
  const pants = suffixPants();
  const { character, snapshot, state } = resetPlanner([pants]);
  useEnchants();
  const copies = [{ bonusIds: [72], enchantId: 0 }, { bonusIds: [72], enchantId: AGILITY_ENCHANT }, { bonusIds: [71], enchantId: ARMOR_KIT }];
  state.inventory = inventoryOf([holdInBags(snapshot, { bags: { 70: 3 }, gearCopies: { bags: { 70: copies } } })]);
  const legs = upgradeOptions(slotOf("LEGS"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(legs);
  assert.equal(legs.best.item.name, "Woven Pants of the Tiger");
  assert.equal(legs.best.item.enchantId, AGILITY_ENCHANT);
  assert.deepEqual(legs.best.item.stats, { AGILITY: 15, STRENGTH: 8 });
});

test("an item without random suffixes is scored with the enchant your copy has", function scoresPlainCopy() {
  const belt = sampleItem({ id: 73, name: "Plain Belt", slot: "WAIST", stats: { AGILITY: 5 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([belt]);
  useEnchants();
  state.inventory = inventoryOf([holdInBags(snapshot, { bank: { 73: 1 }, gearCopies: { bank: { 73: [{ bonusIds: [], enchantId: AGILITY_ENCHANT }] } } })]);
  const waist = upgradeOptions(slotOf("WAIST"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(waist);
  assert.deepEqual(waist.best.item.stats, { AGILITY: 12 });
});

test("a copy whose suffix the item data lacks isn't used, so a random-suffix item falls back to its best suffix", function skipsUnknownSuffix() {
  const pants = suffixPants();
  const { character, snapshot, state } = resetPlanner([pants]);
  state.inventory = inventoryOf([holdInBags(snapshot, { bags: { 70: 1 }, gearCopies: { bags: { 70: [{ bonusIds: [99], enchantId: 0 }] } } })]);
  assert.deepEqual(ownedItems(pants, snapshot, character, state), []);
  assert.equal(itemOfCopy(pants, { bonusIds: [99], enchantId: 0 }), pants);
  const legs = upgradeOptions(slotOf("LEGS"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(legs);
  assert.equal(legs.best.item.name, "Woven Pants of the Tiger");
});

function boundFlags(item: Item, snapshot: Snapshot, character: Character, inventory: InventoryCharacter[]): boolean[] {
  return ownedVariants(item, snapshot, character, { tsm: null, questie: null, inventory: inventoryOf(inventory) }).map(function flagOf(variant) {
    return variant.isBound;
  });
}

test("a copy in your bags or bank is bound when the save lists the unbound ones and it isn't among them; mail and alts' copies never are", function knowsBoundCopies() {
  const { character, snapshot } = resetPlanner();
  const belt = sampleItem({ id: 73, slot: "WAIST", binding: "ON_EQUIP" });
  const plain = { bonusIds: [], enchantId: 0 };
  const enchanted = { bonusIds: [], enchantId: AGILITY_ENCHANT };
  const inBags = { bags: { 73: [plain, enchanted, plain] } };
  assert.deepEqual(boundFlags(belt, snapshot, character, [holdInBags(snapshot, { gearCopies: inBags, unboundGear: { bags: { 73: [plain] } } })]), [false, true, true]);
  assert.deepEqual(boundFlags(belt, snapshot, character, [holdInBags(snapshot, { gearCopies: inBags, unboundGear: { bags: {} } })]), [true, true, true]);
  assert.deepEqual(boundFlags(belt, snapshot, character, [holdInBags(snapshot, { gearCopies: { mail: { 73: [plain] } }, unboundGear: { bags: {}, bank: {} } })]), [false]);
  assert.deepEqual(boundFlags(belt, snapshot, character, [inventoryCharacter("Bank Alt", { gearCopies: inBags, unboundGear: { bags: { 73: [enchanted] } } })]), [false]);
});

test("a save from before the unbound lists can't say what is bound, so only an item that binds when picked up is", function readsOldSaves() {
  const { character, snapshot } = resetPlanner();
  const copies = { bags: { 73: [{ bonusIds: [], enchantId: 0 }] } };
  const old = [holdInBags(snapshot, { gearCopies: copies })];
  assert.deepEqual(boundFlags(sampleItem({ id: 73, slot: "WAIST", binding: "ON_EQUIP" }), snapshot, character, old), [false]);
  assert.deepEqual(boundFlags(sampleItem({ id: 73, slot: "WAIST", binding: "ON_ACQUIRE" }), snapshot, character, old), [true]);
  assert.deepEqual(boundFlags(sampleItem({ id: 73, slot: "WAIST" }), snapshot, character, [holdInBags(snapshot, {})]), []);
});

test("a bank not listed yet says nothing about its copies while the bags' list counts", function readsListsPerPlace() {
  const { character, snapshot } = resetPlanner();
  const copies = { 73: [{ bonusIds: [], enchantId: 0 }] };
  const holder = holdInBags(snapshot, { gearCopies: { bags: copies, bank: copies }, unboundGear: { bags: {} } });
  assert.deepEqual(boundFlags(sampleItem({ id: 73, slot: "WAIST", binding: "ON_EQUIP" }), snapshot, character, [holder]), [true, false]);
});
