import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { GearCopy, InventoryCharacter, Recipe } from "../web/src/crafting-plan.ts";
import { plannedBuys } from "../web/src/buy-and-enchant.ts";
import { buysForAnySpec } from "../web/src/buy-hidden.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { upgradesForAnySpec } from "../web/src/upgrades.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { AuctionPrices, ItemPrice } from "../web/src/price-source.ts";
import type { BuyDetails, Candidate, Character, EnchantEffect, Item, PlanPick, QuestieItemDetail, RandomSuffix, Snapshot, UpgradeOptions } from "../web/src/types.ts";

const SILVER = 100;
const GOLD = 10000;
const CAT = "druid-feral-cat";
const DUST = 900;
const SMALL_ENCHANT = 1;
const BIG_ENCHANT = 2;
const SMALL_RECIPE = 101;
const BIG_RECIPE = 102;
const KIT = 901;
const RING: Partial<Item> = { slot: "FINGER", itemSubclass: "Miscellaneous" };
const ONE_HANDER: Partial<Item> = { slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Mace" };
const TWO_HANDER: Partial<Item> = { slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff" };
const OFF_HAND_ITEM: Partial<Item> = { slot: "HOLDABLE", itemSubclass: "Miscellaneous" };
const HAND_SLOTS = ["MAIN_HAND", "OFF_HAND"];
const FINGER_SLOTS = ["FINGER_1", "FINGER_2"];

window.GAME_RULES = Object.assign({}, window.GAME_RULES, {
  specPresets: Object.assign({}, window.GAME_RULES.specPresets, { "feral-cat": { unit: "attack power", speed: "melee", weights: { ATTACK_POWER: 1, MAIN_HAND_DPS: 8.86 } } })
});

interface Player {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

interface Good {
  item: Item;
  price: number | null;
}

function gear(id: number, level: number, attackPower: number, fields?: Partial<Item>): Item {
  return sampleItem(Object.assign({ id: id, name: "Item " + id, slot: "FEET", requiredLevel: level, usableLevel: level, stats: { ATTACK_POWER: attackPower } }, fields));
}

function forSale(id: number, level: number, attackPower: number, price: number, fields?: Partial<Item>): Good {
  return { item: gear(id, level, attackPower, fields), price: price };
}

function notForSale(id: number, level: number, attackPower: number, fields?: Partial<Item>): Good {
  return { item: gear(id, level, attackPower, fields), price: null };
}

function playerAt(level: number, goods: Good[]): Player {
  const items = goods.map(function itemOf(good) {
    return good.item;
  });
  const player = resetPlanner(items, { maxGoldPerUpgrade: null });
  const prices: Record<string, ItemPrice> = {};
  for (const good of goods) {
    if (good.price !== null) {
      prices[good.item.id] = listed(good.price);
    }
  }
  player.state.tsm = tsmPrices({ prices: prices });
  player.snapshot.level = level;
  player.snapshot.faction = "Horde";
  return player;
}

function attackPower(amount: number): EnchantEffect {
  return { text: "Attack Power +" + amount, stats: { ATTACK_POWER: amount } };
}

function enchantRecipe(recipeId: number, dustCount: number): Recipe {
  return { id: recipeId, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, dustCount]] };
}

function offerEnchants(player: Player, amounts: { small: number; big: number }, silverCosts: { small: number; big: number }): void {
  window.FOREVER_CRAFTING_ITEMS = { [DUST]: { name: "Strange Dust", quality: "COMMON", icon: null } };
  window.FOREVER_ENCHANTS = {
    effects: { [SMALL_ENCHANT]: attackPower(amounts.small), [BIG_ENCHANT]: attackPower(amounts.big) },
    recipes: { [SMALL_RECIPE]: [SMALL_ENCHANT, 0], [BIG_RECIPE]: [BIG_ENCHANT, 0] },
    items: {},
    fits: [[{ slots: ["FEET"] }]]
  };
  useRecipes([enchantRecipe(SMALL_RECIPE, silverCosts.small), enchantRecipe(BIG_RECIPE, silverCosts.big)]);
  if (player.state.tsm !== null) {
    player.state.tsm.prices[DUST] = listed(SILVER);
  }
}

function offerOneEnchant(player: Player, amount: number, silverCost: number, slot: string = "FEET"): void {
  offerEnchants(player, { small: 0, big: amount }, { small: 1, big: silverCost });
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: [slot] }]] });
}

function planPicks(player: Player, slotKey: string, picks: PlanPick[], specKey: string = CAT): void {
  player.character.plans = { [specKey]: { [slotKey]: picks } };
}

function holdInBags(player: Player, itemIds: number[], fields?: Partial<InventoryCharacter>): void {
  const bags: Record<string, number> = {};
  for (const itemId of itemIds) {
    bags[itemId] = 1;
  }
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", Object.assign({ bags: bags }, fields))]);
}

function sellAtVendor(player: Player, itemIds: number[]): void {
  const items: Record<string, QuestieItemDetail> = {};
  for (const itemId of itemIds) {
    items[itemId] = questieItem([{ type: "vendor", npcId: 5, npc: "Trader", zone: "Orgrimmar", friendlyTo: "AH" }]);
  }
  player.state.questie = questieDetails({ items: items });
}

function weaponOf(damagePerSecond: number): Item["weapon"] {
  return { minimumDamage: damagePerSecond * 2, maximumDamage: damagePerSecond * 2, speed: 2, damagePerSecond: damagePerSecond };
}

function staff(id: number, level: number, damagePerSecond: number): Partial<Item> & { id: number; usableLevel: number } {
  return { id: id, usableLevel: level, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", weapon: weaponOf(damagePerSecond) };
}

function mace(id: number, level: number, damagePerSecond: number): Partial<Item> & { id: number; usableLevel: number } {
  return { id: id, usableLevel: level, slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Mace", weapon: weaponOf(damagePerSecond) };
}

function weaponForSale(fields: Partial<Item> & { id: number; usableLevel: number }): Good {
  return forSale(fields.id, fields.usableLevel, 0, SILVER, fields);
}

function plannedRows(player: Player, usesOtherEnchanters: boolean = true): UpgradeOptions[] {
  return plannedBuys(player.snapshot, player.character, player.state, usesOtherEnchanters).allOptions.map(function singleRow(options) {
    if ("parts" in options) {
      throw new Error("this list has no grouped rows");
    }
    return options;
  });
}

function buysFor(player: Player, slotKey: string = "FEET"): Candidate[] {
  return plannedRows(player).filter(function isInSlot(options) {
    return options.slotDefinition.key === slotKey;
  }).map(function candidateOf(options) {
    return options.best;
  });
}

function detailsOf(candidate: Candidate): BuyDetails {
  if (candidate.buy === undefined) {
    throw new Error(candidate.item.name + " has no buy details");
  }
  return candidate.buy;
}

function rowText(candidate: Candidate): string {
  const buy = detailsOf(candidate);
  const words = [candidate.availableLevel + " to " + buy.wornUntil + ": " + candidate.item.name];
  if (buy.enchant !== null) {
    words.push(buy.enchant.name);
  }
  return words.join(" + ");
}

function rowsFor(player: Player, slotKey: string = "FEET"): string[] {
  return buysFor(player, slotKey).map(rowText);
}

function rowsIn(player: Player, slotKeys: string[]): string[] {
  return plannedRows(player).filter(function isInSlots(options) {
    return slotKeys.includes(options.slotDefinition.key);
  }).map(function textOf(options) {
    return options.slotDefinition.key + " " + rowText(options.best) + ", +" + options.best.gain;
  });
}

function withLimits(limits: Window["FOREVER_ITEM_LIMITS"], check: () => void): void {
  const saved = window.FOREVER_ITEM_LIMITS;
  try {
    window.FOREVER_ITEM_LIMITS = limits;
    check();
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
}

function addEnchanterAlt(player: Player, fields?: Partial<InventoryCharacter>): void {
  const alt = inventoryCharacter("Rune Alt", { professions: [{ name: "Enchanting", recipeIds: [BIG_RECIPE] }] });
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", fields), alt]);
}

function learnEnchant(player: Player): void {
  player.snapshot.professions = [{ name: "Enchanting", skillPoints: 300, maxSkillPoints: 300, recipeIds: [BIG_RECIPE] }];
}

test("without other enchanters only what your own characters make counts, and the list is planned again with that", function leavesOutOthers() {
  const player = playerAt(20, [forSale(1, 20, 60, SILVER)]);
  offerEnchants(player, { small: 30, big: 20 }, { small: 1, big: 1 });
  function rowsWith(usesOtherEnchanters: boolean): string[] {
    return plannedRows(player, usesOtherEnchanters).map(function textOf(options) { return rowText(options.best); });
  }
  assert.deepEqual(rowsWith(true), ["20 to 60: Item 1 + Attack Power +30"]);
  assert.deepEqual(rowsWith(false), ["20 to 60: Item 1"], "nobody of yours can make either");
  addEnchanterAlt(player);
  assert.deepEqual(rowsWith(true), ["20 to 60: Item 1 + Attack Power +30"]);
  assert.deepEqual(rowsWith(false), ["20 to 60: Item 1 + Attack Power +20"]);
});

test("without other enchanters gear you wear gets no enchant only an alt can make, but still a kit", function keepsKitsOnWornGear() {
  const player = playerAt(20, []);
  player.snapshot.equipment.FEET = gear(9, 10, 60);
  offerOneEnchant(player, 20, 1);
  addEnchanterAlt(player);
  assert.equal(plannedRows(player, true).length, 1);
  assert.deepEqual(plannedRows(player, false), [], "what you wear can't be mailed to your alt");
  offerKit(player, 20, 1);
  assert.equal(plannedRows(player, false).length, 1);
});

test("a good item close by is worth waiting for, and something is bought for now only when it pays for the levels until then", function waitsForGoodItem() {
  function rowsAt(price: number): string[] {
    return rowsFor(playerAt(20, [forSale(1, 20, 30, price), forSale(2, 25, 60, SILVER)]));
  }
  assert.deepEqual(rowsAt(8 * GOLD), ["20 to 25: Item 1", "25 to 60: Item 2"], "30 for 5 levels against 13.5 for 10");
  assert.deepEqual(rowsAt(10 * GOLD), ["25 to 60: Item 2"]);
});

test("gear to buy must last at least 3 levels, gear you have needn't", function needsThreeLevels() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 200, SILVER)]);
  assert.deepEqual(rowsFor(player), ["22 to 60: Item 2"], "worn from its own level, not later");
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player), ["20 to 22: Item 1", "22 to 60: Item 2"]);
  assert.deepEqual(buysFor(player).map(function costOf(candidate) { return detailsOf(candidate).itemCost; }), [null, SILVER]);
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 200, SILVER)])), ["20 to 23: Item 1", "23 to 60: Item 2"]);
});

test("the list goes up to 5 levels ahead; what comes later still ends the levels of an item", function looksFiveLevelsAhead() {
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 25, 200, SILVER)])), ["20 to 25: Item 1", "25 to 60: Item 2"]);
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 26, 200, SILVER)])), ["20 to 26: Item 1"]);
});

test("the rows go by level, then by gain, and a slot's first row is the one the character pane shows", function ordersRows() {
  const player = playerAt(20, [forSale(1, 20, 20, SILVER), forSale(2, 23, 90, SILVER), forSale(3, 20, 50, SILVER, RING)]);
  const ranking = plannedBuys(player.snapshot, player.character, player.state, true);
  assert.deepEqual(rowsIn(player, ["FEET", "FINGER_1", "FINGER_2"]), ["FINGER_1 20 to 60: Item 3, +50", "FEET 20 to 23: Item 1, +20", "FEET 23 to 60: Item 2, +90"]);
  assert.equal(ranking.optionsBySlot.FEET?.best.item.id, 1);
  assert.deepEqual([ranking.optionsBySlot.FEET?.quicker, ranking.optionsBySlot.FEET?.onTheWay], [null, null]);
});

test("an item must be 5% better than the one you wear, also with decimals", function needsFivePercent() {
  const player = playerAt(20, [forSale(1, 20, 37.7, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 36);
  assert.deepEqual(rowsFor(player), []);
  window.FOREVER_ITEMS = [gear(1, 20, 37.8)];
  assert.ok((37.8 - 36) / 36 < 0.05);
  const [row] = buysFor(player);
  assert.equal(rowText(row), "20 to 60: Item 1");
  assert.notEqual(37.8 - 36, 1.8);
  assert.equal(row.gain, 1.8, "shown to one decimal");
});

test("an item to buy must add 1.5 of the main stat, and 1.5 for every gold; one you have needn't", function needsItsPrice() {
  const player = playerAt(20, [forSale(1, 20, 4.4, 150 * SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 2);
  assert.deepEqual(rowsFor(player), [], "2.4 more for 1g 50s");
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  function isListedAt(price: number): boolean {
    const buyer = playerAt(20, [forSale(1, 20, 37.8, price)]);
    buyer.snapshot.equipment.FEET = gear(9, 10, 36);
    return rowsFor(buyer).length > 0;
  }
  assert.ok(37.8 - 36 < 1.8);
  assert.deepEqual([isListedAt(20 * SILVER), isListedAt(20 * SILVER + 1)], [true, false], "exactly 1.8 counts");
});

test("below level 20 an item to buy needs to add less, by the level you can wear it from", function asksLessAtLowLevels() {
  function isListedAt(level: number, added: number): boolean {
    const player = playerAt(5, [forSale(1, level, 2 + added, 1)]);
    player.snapshot.equipment.FEET = gear(9, 1, 2);
    return rowsFor(player).length > 0;
  }
  assert.deepEqual([isListedAt(5, 0.3), isListedAt(5, 0.4)], [false, true]);
  assert.deepEqual([isListedAt(10, 0.7), isListedAt(10, 0.8)], [false, true]);
});

test("a more expensive item is taken when what it adds over its levels pays for the difference", function weighsPrices() {
  function bestAt(price: number): string[] {
    return rowsFor(playerAt(20, [forSale(1, 20, 120, price), forSale(2, 20, 100, SILVER)]));
  }
  assert.deepEqual(bestAt(66 * GOLD), ["20 to 60: Item 1"], "20 more for the 40 levels to 60 and the 10 that 60 counts as");
  assert.deepEqual(bestAt(67 * GOLD), ["20 to 60: Item 2"]);
});

test("hardly better gear isn't bought when gear you have is about as good", function keepsOwnGear() {
  const player = playerAt(20, [forSale(1, 20, 101, 2 * GOLD), notForSale(2, 20, 100)]);
  holdInBags(player, [2]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"], "1 for 50 levels against 4.5 for 10");
  window.FOREVER_ITEMS = [gear(1, 20, 100.5), gear(2, 20, 100)];
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 2"], "0.5 for 50 levels");
});

test("at level 60 the best buy for its price shows, and lasts for good", function buysAtSixty() {
  const player = playerAt(60, [forSale(1, 50, 100, SILVER), forSale(2, 60, 130, SILVER), forSale(3, 58, 131, 5 * GOLD)]);
  assert.deepEqual(rowsFor(player), ["60 to 60: Item 2"]);
  assert.equal(detailsOf(buysFor(player)[0]).wornUntil, 60);
});

test("an enchant must last at least 5 levels, on gear to buy and on gear you wear", function needsFiveLevelsForEnchant() {
  function rowsWith(level: number, worn: Item | null): string[] {
    const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, level, 200, SILVER)]);
    offerOneEnchant(player, 20, 1);
    if (worn !== null) {
      player.snapshot.equipment.FEET = worn;
    }
    return rowsFor(player);
  }
  assert.deepEqual(rowsWith(24, null), ["20 to 24: Item 1", "24 to 60: Item 2 + Attack Power +20"]);
  assert.deepEqual(rowsWith(25, null), ["20 to 25: Item 1 + Attack Power +20", "25 to 60: Item 2 + Attack Power +20"]);
  assert.deepEqual(rowsWith(24, gear(9, 10, 100)), ["24 to 60: Item 2 + Attack Power +20"]);
  assert.deepEqual(rowsWith(25, gear(9, 10, 100)), ["20 to 25: Item 9 + Attack Power +20", "25 to 60: Item 2 + Attack Power +20"]);
});

test("an enchant must pay for the levels it lasts, and another player's counts half as much again", function weighsEnchantPrice() {
  function enchantAt(silver: number, prepare?: (player: Player) => void): string {
    const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 25, 200, SILVER)]);
    offerOneEnchant(player, 10, silver);
    prepare?.(player);
    return rowsFor(player)[0];
  }
  assert.equal(enchantAt(150), "20 to 25: Item 1 + Attack Power +10", "10 for 5 levels against 4.88 for 10");
  assert.equal(enchantAt(160), "20 to 25: Item 1");
  assert.equal(enchantAt(160, addEnchanterAlt), "20 to 25: Item 1 + Attack Power +10", "3.9 for 10 levels, made by your alt");
});

test("of two enchants the one worth most over its levels is taken", function choosesEnchantByLevels() {
  function enchantFor(level: number): string {
    const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, level, 200, SILVER)]);
    offerEnchants(player, { small: 10, big: 15 }, { small: 10, big: 200 });
    return rowsFor(player)[0];
  }
  assert.equal(enchantFor(25), "20 to 25: Item 1 + Attack Power +10");
  assert.equal(enchantFor(30), "20 to 30: Item 1 + Attack Power +15");
});

test("an item and its enchant together stay within what all your characters have and your gold limit", function limitsGold() {
  const player = playerAt(20, [forSale(1, 20, 100, 6 * GOLD)]);
  offerOneEnchant(player, 20, 200);
  function holdGold(ownMoney: number, altMoney: number): void {
    player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: ownMoney }), inventoryCharacter("Rune Alt", { money: altMoney })]);
  }
  holdGold(5 * GOLD, 3 * GOLD);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1 + Attack Power +20"]);
  holdGold(5 * GOLD, 3 * GOLD - 1);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  holdGold(5 * GOLD, 0);
  assert.deepEqual(rowsFor(player), []);
  holdGold(0, 0);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1 + Attack Power +20"], "no gold read at all");
  player.character.maxGoldPerUpgrade = 8;
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1 + Attack Power +20"]);
  player.character.maxGoldPerUpgrade = 7;
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  player.character.maxGoldPerUpgrade = 5;
  assert.deepEqual(rowsFor(player), []);
});

test("an item above the gold limit ends the levels of another only when it's more than 5 levels away", function looksPastTheLimit() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 26, 200, 11 * GOLD)]);
  player.character.maxGoldPerUpgrade = 10;
  assert.deepEqual(rowsFor(player), ["20 to 26: Item 1"]);
  player.snapshot.level = 21;
  assert.deepEqual(rowsFor(player), ["21 to 60: Item 1"], "you won't buy it");
});

test("the gain is what the item adds with its enchant over what you wear with yours", function gainsWithEnchant() {
  const player = playerAt(20, [forSale(1, 20, 116, SILVER)]);
  offerOneEnchant(player, 10, 10);
  player.snapshot.equipment.FEET = withEnchant(gear(9, 10, 100), BIG_ENCHANT);
  const [row] = buysFor(player);
  assert.deepEqual([rowText(row), row.gain], ["20 to 60: Item 1 + Attack Power +10", 16]);
});

test("the item you wear is listed only for a new enchant, by someone who can reach it", function enchantsWornGear() {
  const player = playerAt(20, []);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  assert.deepEqual(rowsFor(player), []);
  offerOneEnchant(player, 10, 90);
  const [worn] = buysFor(player);
  assert.equal(rowText(worn), "20 to 60: Item 9 + Attack Power +10");
  assert.deepEqual([worn.gain, detailsOf(worn).worn, detailsOf(worn).itemCost, detailsOf(worn).enchant?.maker.kind], [10, true, null, "other"]);
  player.snapshot.equipment.FEET = withEnchant(gear(9, 10, 100), BIG_ENCHANT);
  assert.deepEqual(rowsFor(player), [], "it has that enchant");
});

test("grey gear you wear gets no enchant and no kit", function leavesGreyGearPlain() {
  const player = playerAt(20, []);
  offerKit(player, 20, 1);
  holdKits(player, 1);
  player.snapshot.equipment.FEET = gear(9, 10, 100, { quality: "COMMON" });
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 9 + Sturdy Kit"]);
  player.snapshot.equipment.FEET = gear(9, 10, 100, { quality: "POOR" });
  assert.deepEqual(rowsFor(player), []);
});

function ring(attackPowerAmount: number, id: number, level: number, fields?: Partial<Item>): Good {
  return forSale(id, level, attackPowerAmount, SILVER, Object.assign({}, RING, fields));
}

function wornRing(id: number, attackPowerAmount: number): Item {
  return gear(id, 10, attackPowerAmount, RING);
}

test("two rings are worn at a time, and a new one replaces the weaker", function wearsTwoRings() {
  const player = playerAt(20, [ring(100, 1, 20), ring(120, 2, 21), ring(130, 4, 25)]);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 25: Item 1, +100", "FINGER_2 21 to 60: Item 2, +120", "FINGER_1 25 to 60: Item 4, +130"]);
});

test("a ring to buy goes in the finger with the weaker ring, and must beat that one", function replacesWeakerRing() {
  const player = playerAt(20, [ring(80, 1, 20)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 100);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 50);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 60: Item 1, +30"]);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 77);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), []);
});

test("a second new ring must beat the stronger ring you wear, once the first one took the weaker one's finger", function measuresAgainstStrongerRing() {
  const player = playerAt(20, [ring(120, 1, 20), ring(104, 2, 20)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 100);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 50);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 60: Item 1, +70"]);
  window.FOREVER_ITEMS = [gear(1, 20, 120, RING), gear(2, 20, 110, RING)];
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 60: Item 1, +70", "FINGER_1 20 to 60: Item 2, +10"]);
});

test("a ring that doesn't beat the stronger one makes room for a better one that does", function plansAgainWithoutWeakRing() {
  const player = playerAt(52, [ring(120, 1, 20), ring(104, 2, 20), forSale(3, 20, 106, 3 * GOLD, RING)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 100);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 50);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 52 to 60: Item 1, +70", "FINGER_1 52 to 60: Item 3, +6"]);
});

test("a new enchant on a ring you wear stays on its own finger", function enchantsBothRings() {
  const player = playerAt(20, []);
  offerOneEnchant(player, 20, 1, "FINGER");
  player.snapshot.equipment.FINGER_1 = wornRing(8, 50);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 100);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS).sort(), ["FINGER_1 20 to 60: Item 8 + Attack Power +20, +20", "FINGER_2 20 to 60: Item 9 + Attack Power +20, +20"]);
});

test("a ring you put on for a short while ends when a stronger one moves to its finger", function endsWeakerRing() {
  const player = playerAt(20, [ring(60, 1, 23), ring(200, 2, 25)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 100);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 25 to 60: Item 2, +200"], "2 levels are too few");
  window.FOREVER_ITEMS = [gear(1, 22, 60, RING), gear(2, 25, 200, RING)];
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 22 to 25: Item 1, +60", "FINGER_2 25 to 60: Item 2, +200"]);
});

test("rings you can wear only one of never fill both fingers, and take the finger of the one they exclude", function limitsRings() {
  const player = playerAt(20, [ring(100, 1, 20), ring(120, 2, 20)]);
  assert.equal(rowsIn(player, FINGER_SLOTS).length, 2);
  withLimits({ categories: { 1: 7, 2: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 60: Item 2, +120"]);
    window.FOREVER_ITEMS = [gear(2, 20, 120, RING)];
    player.snapshot.equipment.FINGER_1 = wornRing(8, 50);
    player.snapshot.equipment.FINGER_2 = wornRing(1, 100);
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 60: Item 2, +20"]);
  });
});

test("a ring that takes the finger of the one it excludes must be 5% better than that one", function measuresAgainstExcluded() {
  const player = playerAt(20, [ring(104, 1, 20)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 50);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 100);
  withLimits({ categories: { 1: 7, 9: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), []);
    window.FOREVER_ITEMS = [gear(1, 20, 105, RING)];
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 60: Item 1, +5"]);
  });
});

test("a planned ring that can only replace the stronger one ends the levels of a ring there", function countsPlannedExcluder() {
  const player = playerAt(20, [ring(150, 1, 20), notForSale(2, 26, 300, Object.assign({ binding: "ON_ACQUIRE", vendorPrice: SILVER }, RING))]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 50);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 100);
  sellAtVendor(player, [2]);
  planPicks(player, "FINGER_1", [{ itemId: 2 }]);
  withLimits({ categories: { 1: 7, 2: 7, 9: 7 }, unique: [] }, function oneOfThree() {
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 20 to 26: Item 1, +50"]);
  });
});

test("a limited ring can take over from the one it excludes after that one moved to the second finger", function replacesHandedOverRing() {
  const player = playerAt(20, [ring(100, 1, 22), ring(80, 2, 23)]);
  player.snapshot.equipment.FINGER_1 = wornRing(8, 50);
  player.snapshot.equipment.FINGER_2 = wornRing(9, 10);
  withLimits({ categories: { 2: 7, 8: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_2 22 to 60: Item 1, +90", "FINGER_1 23 to 60: Item 2, +30"]);
  });
});

test("a limited ring that is replaced by its rival leaves the second finger to weaker rings", function freesSecondFinger() {
  const player = playerAt(20, [ring(80, 1, 20), ring(200, 2, 23), ring(60, 4, 21), ring(70, 5, 25)]);
  withLimits({ categories: { 1: 7, 2: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 23: Item 1, +80", "FINGER_2 21 to 25: Item 4, +60", "FINGER_1 23 to 60: Item 2, +200", "FINGER_2 25 to 60: Item 5, +70"]);
  });
});

test("a pick for either ring slot counts for both", function countsPicksOfBothSlots() {
  const vendorRing = Object.assign({ binding: "ON_ACQUIRE", vendorPrice: SILVER }, RING);
  const player = playerAt(20, [ring(100, 1, 20), notForSale(2, 22, 120, vendorRing), notForSale(4, 26, 130, vendorRing)]);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 60: Item 1, +100"]);
  sellAtVendor(player, [2, 4]);
  planPicks(player, "FINGER_2", [{ itemId: 2 }, { itemId: 4 }]);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 26: Item 1, +100"]);
});

test("of items you can wear only one of in different slots, the one that adds most stays", function limitsAcrossSlots() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER), forSale(2, 20, 80, SILVER, { slot: "LEGS" }), forSale(3, 20, 40, SILVER)]);
  assert.deepEqual(rowsIn(player, ["FEET", "LEGS"]), ["LEGS 20 to 60: Item 2, +80", "FEET 20 to 60: Item 1, +50"]);
  withLimits({ categories: { 1: 7, 2: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(rowsIn(player, ["FEET", "LEGS"]), ["LEGS 20 to 60: Item 2, +80", "FEET 20 to 60: Item 3, +40"]);
  });
});

function wearStaff(player: Player, attackPowerAmount: number): Player {
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, attackPowerAmount, TWO_HANDER);
  return player;
}

test("main hand and off hand each follow their own levels", function plansHandsApart() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER, ONE_HANDER), forSale(2, 24, 130, SILVER, ONE_HANDER), forSale(3, 23, 50, SILVER, OFF_HAND_ITEM), forSale(4, 20, 30, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 20 to 24: Item 1, +100", "OFF_HAND 20 to 23: Item 4, +30", "OFF_HAND 23 to 60: Item 3, +50", "MAIN_HAND 24 to 60: Item 2, +130"]);
});

test("a pair you buy together must pay for itself and be 5% better than the two-hander you wear", function weighsPair() {
  function rowsOfPair(mainHandPrice: number, offHandAttackPower: number): string[] {
    return rowsIn(wearStaff(playerAt(20, [forSale(1, 20, 60, mainHandPrice, ONE_HANDER), forSale(2, 20, offHandAttackPower, SILVER, OFF_HAND_ITEM)]), 80), HAND_SLOTS);
  }
  assert.deepEqual(rowsOfPair(SILVER, 24), ["MAIN_HAND 20 to 60: Item 1, +4", "OFF_HAND 20 to 60: Item 2, +4"], "both rows show what the pair adds");
  assert.deepEqual(rowsOfPair(SILVER, 23.9), []);
  assert.deepEqual(rowsOfPair(11 * GOLD, 40), ["MAIN_HAND 20 to 60: Item 1, +20", "OFF_HAND 20 to 60: Item 2, +20"]);
  assert.deepEqual(rowsOfPair(12 * GOLD, 40), [], "20 more for 21.02");
});

test("a pair is weighed against the two-hander you wear with its new enchant", function comparesEnchantedStaff() {
  const player = wearStaff(playerAt(20, [notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 37.9, SILVER, OFF_HAND_ITEM)]), 80);
  offerOneEnchant(player, 18, 1, "TWOHWEAPON");
  holdInBags(player, [1]);
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 20 to 60: Item 9 + Attack Power +18, +18"], "97.9 against 98");
  window.FOREVER_ITEMS = [gear(1, 20, 60, ONE_HANDER), gear(2, 20, 38.1, OFF_HAND_ITEM)];
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 20 to 60: Item 1, +18.1", "OFF_HAND 20 to 60: Item 2, +18.1"]);
});

test("behind a two-hander an off hand is never bought without a one-hander", function needsMainHandForPair() {
  const orb = forSale(2, 20, 200, SILVER, OFF_HAND_ITEM);
  const player = playerAt(20, [orb]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 50, TWO_HANDER);
  assert.deepEqual(rowsIn(player, HAND_SLOTS), []);
  window.FOREVER_ITEMS = [orb.item, gear(1, 20, 5, ONE_HANDER)];
  if (player.state.tsm !== null) {
    player.state.tsm.prices[1] = listed(SILVER);
  }
  assert.equal(rowsIn(player, HAND_SLOTS).length, 2);
  player.snapshot.equipment = {};
  window.FOREVER_ITEMS = [orb.item];
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["OFF_HAND 20 to 60: Item 2, +200"], "with empty hands it's fine by itself");
});

test("a two-hander to buy is weighed against both hands together", function weighsTwoHanderAgainstPair() {
  function rowsAt(price: number): string[] {
    return rowsIn(wearStaff(playerAt(20, [forSale(1, 20, 60, SILVER, ONE_HANDER), forSale(2, 20, 60, SILVER, OFF_HAND_ITEM), forSale(3, 20, 130, price, TWO_HANDER)]), 60), HAND_SLOTS);
  }
  assert.deepEqual(rowsAt(34 * GOLD), ["MAIN_HAND 20 to 60: Item 3, +70"], "10 more over 50 levels against 52.5 over 10");
  assert.deepEqual(rowsAt(35 * GOLD), ["MAIN_HAND 20 to 60: Item 1, +60", "OFF_HAND 20 to 60: Item 2, +60"]);
  const worn = playerAt(20, [forSale(1, 20, 104, SILVER, TWO_HANDER)]);
  worn.snapshot.equipment.MAIN_HAND = gear(8, 10, 50, ONE_HANDER);
  worn.snapshot.equipment.OFF_HAND = gear(9, 10, 50, OFF_HAND_ITEM);
  assert.deepEqual(rowsIn(worn, HAND_SLOTS), []);
  window.FOREVER_ITEMS = [gear(1, 20, 105, TWO_HANDER)];
  assert.deepEqual(rowsIn(worn, HAND_SLOTS), ["MAIN_HAND 20 to 60: Item 1, +5"]);
});

test("a pair can give way to a two-hander at a later level, and the other way round", function changesWeaponStyle() {
  const later = playerAt(20, [forSale(1, 20, 60, SILVER, ONE_HANDER), forSale(2, 20, 40, SILVER, OFF_HAND_ITEM), forSale(3, 25, 200, SILVER, TWO_HANDER)]);
  assert.deepEqual(rowsIn(later, HAND_SLOTS), ["MAIN_HAND 20 to 25: Item 1, +60", "OFF_HAND 20 to 25: Item 2, +40", "MAIN_HAND 25 to 60: Item 3, +200"]);
  const sooner = playerAt(20, [forSale(1, 20, 100, SILVER, TWO_HANDER), forSale(2, 22, 80, SILVER, ONE_HANDER), forSale(3, 25, 60, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(rowsIn(sooner, HAND_SLOTS), ["MAIN_HAND 20 to 25: Item 1, +100", "MAIN_HAND 25 to 60: Item 2, +80", "OFF_HAND 25 to 60: Item 3, +60"], "the main hand waits for its off hand");
});

test("a weapon you keep shows once while the off hand changes", function keepsMainHand() {
  const player = playerAt(20, [notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 20, SILVER, OFF_HAND_ITEM), forSale(3, 21, 21.5, SILVER, OFF_HAND_ITEM), forSale(4, 23, 100, SILVER, ONE_HANDER)]);
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player, "MAIN_HAND"), ["20 to 23: Item 1", "23 to 60: Item 4"]);
  for (const row of buysFor(player, "OFF_HAND")) {
    assert.equal(row.availableLevel, row.item.requiredLevel, "nothing waits past the level it can be worn");
  }
});

test("a two-hander to buy lasts 3 levels before a pair takes over, or isn't bought", function needsThreeLevelsForStaff() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER, TWO_HANDER), forSale(2, 22, 180, SILVER, ONE_HANDER)]);
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 22 to 60: Item 2, +180"]);
});

function dualWielder(goods: Good[]): Player {
  const player = playerAt(20, goods);
  player.snapshot.className = "Rogue";
  player.snapshot.talentSpecs = ["rogue-combat"];
  player.snapshot.professions = [];
  return player;
}

function weaponsOf(player: Player): string[] {
  return HAND_SLOTS.flatMap(function rowsInHand(slotKey) {
    return rowsFor(player, slotKey);
  });
}

test("weapons for the off hand are planned from the level the class learns to dual-wield", function plansOffHandLater() {
  const player = dualWielder([weaponForSale(mace(1, 5, 20)), weaponForSale(mace(2, 5, 19))]);
  player.snapshot.level = 5;
  assert.deepEqual(weaponsOf(player), ["5 to 60: Item 1", "10 to 60: Item 1"]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 1: 2 } })]);
  assert.deepEqual(weaponsOf(player), ["5 to 60: Item 1", "10 to 60: Item 1"], "one you have waits too");
});

test("the one copy you have fits one hand, two copies fill both, and so do two of the same to buy", function countsCopies() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 20, 15))]);
  assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 1"]);
  holdInBags(player, [1]);
  assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 2"]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 1: 2 } })]);
  assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 1"]);
  player.snapshot.equipment.MAIN_HAND = sampleItem(staff(9, 10, 5));
  holdInBags(player, [1]);
  assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 2"], "behind a two-hander too");
});

test("a dual wielder with one copy of many weapons is planned at once", function plansManyCopies() {
  const ids = Array.from({ length: 16 }, function idAt(_unused, position) { return position + 1; });
  const player = dualWielder(ids.map(function weaponAt(id) { return weaponForSale(mace(id, 20 + id, 10 * id)); }));
  holdInBags(player, ids);
  const started = performance.now();
  const rows = plannedRows(player);
  assert.ok(performance.now() - started < 5000);
  const shown = rows.map(function idOf(options) { return options.best.item.id; });
  assert.equal(new Set(shown).size, shown.length, "one copy goes in one hand");
});

test("a weapon you can wear only one of goes in one hand", function wearsUniqueWeaponOnce() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 20, 19)), weaponForSale(mace(3, 20, 10))]);
  withLimits({ categories: {}, unique: [1] }, function uniqueBest() {
    assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 2"]);
  });
  withLimits({ categories: { 1: 7, 2: 7 }, unique: [] }, function oneOfBoth() {
    assert.deepEqual(weaponsOf(player), ["20 to 60: Item 1", "20 to 60: Item 3"]);
  });
});

const TIGER: RandomSuffix = { bonusId: 71, name: "of the Tiger", stats: { ATTACK_POWER: 20 } };
const BEAR: RandomSuffix = { bonusId: 72, name: "of the Bear", stats: { ATTACK_POWER: 5 } };

function holdTwoCopies(player: Player, copies: GearCopy[]): void {
  holdInBags(player, [], { bags: { 1: 2 }, gearCopies: { bags: { 1: copies } }, unboundGear: { bags: { 1: copies } } });
}

function makeUnmakable(): void {
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: {} });
}

test("of two copies that differ in enchant, the off hand gets the plain one with the enchant it still needs", function wearsBothCopies() {
  const player = dualWielder([notForSale(1, 20, 40, ONE_HANDER)]);
  offerOneEnchant(player, 15, 1, "WEAPON");
  holdTwoCopies(player, [{ bonusIds: [], enchantId: 0 }, { bonusIds: [], enchantId: BIG_ENCHANT }]);
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 20 to 60: Item 1, +55", "OFF_HAND 20 to 60: Item 1 + Attack Power +15, +55"]);
  makeUnmakable();
  assert.deepEqual(rowsIn(player, HAND_SLOTS), ["MAIN_HAND 20 to 60: Item 1, +55", "OFF_HAND 20 to 60: Item 1, +40"]);
});

test("two copies of a ring that differ in suffix fill both fingers", function wearsBothRings() {
  const player = playerAt(20, [notForSale(1, 20, 40, Object.assign({ randomSuffixes: [TIGER, BEAR] }, RING))]);
  holdTwoCopies(player, [{ bonusIds: [BEAR.bonusId], enchantId: 0 }, { bonusIds: [TIGER.bonusId], enchantId: 0 }]);
  assert.deepEqual(rowsIn(player, FINGER_SLOTS), ["FINGER_1 20 to 60: Item 1 of the Tiger, +60", "FINGER_2 20 to 60: Item 1 of the Bear, +45"]);
});

function setUpVendorPick(): Player {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), notForSale(2, 23, 130, { binding: "ON_ACQUIRE", vendorPrice: SILVER })]);
  sellAtVendor(player, [2]);
  return player;
}

test("a wand bought for its damage lasts to level 21 when questing, as casters stop using it then", function endsWandDamage() {
  const wand: Partial<Item> = { slot: "RANGEDRIGHT", itemClass: "Weapon", itemSubclass: "Wand", weapon: weaponOf(20) };
  const player = playerAt(14, [forSale(1, 14, 0, SILVER, wand)]);
  Object.assign(player.snapshot, { className: "Mage", talentSpecs: ["mage-frost"] });
  assert.deepEqual(rowsFor(player, "RANGED"), ["14 to 21: Item 1"]);
  player.snapshot.level = 19;
  assert.deepEqual(rowsFor(player, "RANGED"), [], "2 levels are too few");
  Object.assign(player.snapshot, { className: "Hunter", talentSpecs: ["hunter-marksmanship"], level: 14 });
  window.FOREVER_ITEMS = [gear(1, 14, 0, Object.assign({}, wand, { itemSubclass: "Bow" }))];
  assert.deepEqual(rowsFor(player, "RANGED"), ["14 to 60: Item 1"], "a hunter's bow counts at every level");
});

test("a class that gets mail or plate at 40 is planned leather or mail to 40 only, unless it already wears it", function endsLighterArmor() {
  function playerOf(className: string, specKey: string, lighter: string, heavier: string): Player {
    const player = playerAt(36, [forSale(1, 36, 90, SILVER, { itemSubclass: lighter }), forSale(2, 40, 80, SILVER, { itemSubclass: heavier })]);
    Object.assign(player.snapshot, { className: className, talentSpecs: [specKey] });
    return player;
  }
  const hunter = playerOf("Hunter", "hunter-beast-mastery", "Leather", "Mail");
  assert.deepEqual(rowsFor(hunter), ["36 to 40: Item 1", "40 to 60: Item 2"]);
  hunter.snapshot.equipment = { FEET: gear(1, 36, 90, { itemSubclass: "Leather" }) };
  assert.deepEqual(rowsFor(hunter), []);
  assert.deepEqual(rowsFor(playerOf("Warrior", "warrior-arms", "Mail", "Plate")), ["36 to 40: Item 1", "40 to 60: Item 2"]);
  assert.deepEqual(rowsFor(playerOf("Druid", CAT, "Leather", "Mail")), ["36 to 60: Item 1"], "leather is a druid's best at every level");
});

test("an assassination rogue wears other weapons to level 40, and daggers from then on", function endsOtherWeapons() {
  const player = playerAt(36, [weaponForSale(mace(1, 36, 60)), weaponForSale(Object.assign(mace(2, 36, 40), { itemSubclass: "Dagger" }))]);
  Object.assign(player.snapshot, { className: "Rogue", talentSpecs: ["rogue-assassination"] });
  assert.deepEqual(rowsFor(player, "MAIN_HAND"), ["36 to 40: Item 1", "40 to 60: Item 2"]);
  player.snapshot.level = 38;
  assert.deepEqual(rowsFor(player, "MAIN_HAND"), ["38 to 60: Item 2"], "2 levels are too few");
  player.snapshot.talentSpecs = ["rogue-combat"];
  assert.deepEqual(rowsFor(player, "MAIN_HAND"), ["38 to 60: Item 1"]);
});

test("a pick in the plan replaces an item from the level it can be had, without being listed when it isn't for sale", function countsPlannedPick() {
  const player = setUpVendorPick();
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.deepEqual(rowsFor(player), ["20 to 23: Item 1"]);
});

test("a pick of another spec, one you hid, or one nothing gives any more replaces nothing", function ignoresOtherPicks() {
  const player = setUpVendorPick();
  planPicks(player, "FEET", [{ itemId: 2 }]);
  player.character.hiddenItemIds = [2];
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  player.character.hiddenItemIds = [];
  planPicks(player, "FEET", [{ itemId: 2 }], "druid-balance");
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  player.state.questie = questieDetails({ items: { 2: questieItem([]) } });
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
});

test("the list stays the same once a row is in the plan with its enchant", function keepsPickedRow() {
  const player = playerAt(20, [forSale(1, 20, 100, 2 * GOLD), forSale(2, 25, 125, 3 * GOLD), forSale(3, 32, 160, SILVER)]);
  offerEnchants(player, { small: 10, big: 20 }, { small: 1, big: 40 });
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: 4 * GOLD })]);
  const before = rowsFor(player);
  assert.deepEqual(before, ["20 to 25: Item 1 + Attack Power +20", "25 to 32: Item 2 + Attack Power +20"]);
  for (const itemId of [1, 2]) {
    planPicks(player, "FEET", [{ itemId: itemId, enchantId: BIG_ENCHANT }]);
    assert.deepEqual(rowsFor(player), before);
  }
});

test("a planned item gets no other enchant than before: its own price still counts for the gold limit", function countsPriceOfPlannedItem() {
  const player = playerAt(20, [forSale(1, 20, 100, 8 * GOLD)]);
  player.character.maxGoldPerUpgrade = 10;
  offerOneEnchant(player, 20, 300);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"], "11g together");
  planPicks(player, "FEET", [{ itemId: 1 }]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
});

test("a planned item that binds when picked up gets no enchant only an alt can make", function keepsBoundPickFromAlt() {
  function rowsWith(binding: string): string[] {
    const player = playerAt(20, [notForSale(1, 20, 60, { binding: binding, vendorPrice: SILVER }), forSale(2, 20, 62, 8 * GOLD)]);
    sellAtVendor(player, [1]);
    offerOneEnchant(player, 20, 1);
    addEnchanterAlt(player);
    planPicks(player, "FEET", [{ itemId: 1 }]);
    return plannedRows(player, false).map(function textOf(options) { return rowText(options.best); });
  }
  assert.deepEqual(rowsWith("ON_EQUIP"), [], "80 against 82 isn't worth 8g");
  assert.deepEqual(rowsWith("ON_ACQUIRE"), ["20 to 60: Item 2 + Attack Power +20"], "60 against 82 is");
});

test("a planned enchant nobody can make now doesn't count for its item", function ignoresPlannedEnchant() {
  const player = setUpVendorPick();
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 23, 95, { vendorPrice: SILVER })];
  window.FOREVER_ENCHANTS = { effects: { [BIG_ENCHANT]: attackPower(20) }, recipes: {}, items: {}, fits: [] };
  planPicks(player, "FEET", [{ itemId: 2, enchantId: BIG_ENCHANT }]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
});

function holdEnchantedOwn(player: Player, plainIds: number[]): void {
  const bags: Record<string, GearCopy[]> = { 1: [{ bonusIds: [], enchantId: BIG_ENCHANT }] };
  for (const itemId of plainIds) {
    bags[itemId] = [{ bonusIds: [], enchantId: 0 }];
  }
  holdInBags(player, plainIds.concat([1]), { gearCopies: { bags: bags } });
}

test("gear you have counts with the enchant it carries, other gear only with one someone can make now", function countsOwnEnchant() {
  const player = playerAt(20, [notForSale(1, 20, 60), notForSale(2, 20, 75)]);
  player.snapshot.equipment.FEET = gear(9, 10, 50);
  offerOneEnchant(player, 40, 1);
  holdEnchantedOwn(player, [2]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 2 + Attack Power +40"], "115 against 100");
  makeUnmakable();
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"], "100 against 75");
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  assert.deepEqual(rowsFor(player), []);
});

const MIGHT: RandomSuffix = { bonusId: 11, name: "of Might", stats: { ATTACK_POWER: 60 } };
const SNAIL: RandomSuffix = { bonusId: 12, name: "of the Snail", stats: { ATTACK_POWER: 10 } };

function placesFor(player: Player): (string | null)[] {
  return buysFor(player).map(function placeOf(candidate) {
    const source = detailsOf(candidate).source;
    if (source === null) {
      return null;
    }
    return [source.type, source.holder, source.place].filter(Boolean).join(": ");
  });
}

test("gear you have names the place of the copy it's about, and gear to buy names none", function namesOwnCopy() {
  const player = playerAt(20, [forSale(2, 20, 108, SILVER)]);
  offerOneEnchant(player, 40, 10);
  const plain = { bonusIds: [], enchantId: 0 };
  const enchanted = { bonusIds: [], enchantId: BIG_ENCHANT };
  assert.deepEqual([rowsFor(player), placesFor(player)], [["20 to 60: Item 2 + Attack Power +40"], [null]]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 2: 1 }, bank: { 2: 1 }, gearCopies: { bags: { 2: [plain] }, bank: { 2: [enchanted] } } })]);
  const [best] = buysFor(player);
  assert.deepEqual([rowText(best), best.item.enchantId, detailsOf(best).source], ["20 to 60: Item 2", BIG_ENCHANT, { type: "owned", place: "bank" }]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { 2: 1 } })]);
  assert.deepEqual(placesFor(player), ["owned: bank"], "without the copy's own data too");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Rune Alt", { bags: { 2: 1 }, unboundGear: { bags: { 2: [plain] } } })]);
  assert.deepEqual(placesFor(player), ["owned: Rune Alt: bags"]);
});

test("an item to buy costs what the cheapest place asks, and names it when that isn't the auction house", function buysWhereCheapest() {
  const player = playerAt(20, [forSale(1, 20, 100, 3 * GOLD, { vendorPrice: GOLD })]);
  assert.deepEqual(placesFor(player), [null]);
  sellAtVendor(player, [1]);
  assert.deepEqual(placesFor(player), ["vendor"]);
  assert.equal(detailsOf(buysFor(player)[0]).itemCost, GOLD);
  player.state.tsm = tsmPrices({ prices: {} });
  assert.deepEqual(rowsFor(player), [], "the auction house has none");
});

test("a random-suffix item for sale counts as its best suffix and says so", function buysAnySuffix() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER, { randomSuffixes: [SNAIL, MIGHT] }), forSale(2, 23, 115, SILVER)]);
  const [suffixed, plain] = buysFor(player);
  assert.deepEqual([rowText(suffixed), suffixed.gain, detailsOf(suffixed).anySuffix], ["20 to 23: Item 1 of Might", 110, true]);
  assert.deepEqual([rowText(plain), detailsOf(plain).anySuffix], ["23 to 60: Item 2", false]);
});

test("a random-suffix item you have counts as the suffix it has, or as its best one when that isn't saved", function listsOwnedSuffix() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER, { randomSuffixes: [SNAIL, MIGHT] })]);
  holdInBags(player, [1], { gearCopies: { bags: { 1: [{ bonusIds: [SNAIL.bonusId], enchantId: 0 }] } } });
  const [owned] = buysFor(player);
  assert.deepEqual([rowText(owned), owned.gain, detailsOf(owned).anySuffix, detailsOf(owned).itemCost], ["20 to 60: Item 1 of the Snail", 60, false, null]);
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1 of Might"]);
});

test("a pick counts with its own suffix, for sale or sold out, but not when nothing gives it", function countsSuffixPick() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 100, 200 * GOLD, { randomSuffixes: [SNAIL, MIGHT] })]);
  player.state.questie = questieDetails({});
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"], "too expensive");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: SNAIL.name }]);
  assert.deepEqual(rowsFor(player), ["20 to 23: Item 1"]);
  player.state.tsm = tsmPrices({ prices: { 1: listed(SILVER) } });
  assert.deepEqual(rowsFor(player), ["20 to 23: Item 1"]);
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 23, 100, { randomSuffixes: [SNAIL, MIGHT], binding: "ON_ACQUIRE" })];
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
});

test("hidden items, the item you wear and items of another class are left out and replace nothing", function leavesOutUnwearable() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 200, SILVER), forSale(3, 24, 300, SILVER, { itemSubclass: "Plate" })]);
  assert.deepEqual(rowsFor(player), ["20 to 23: Item 1", "23 to 60: Item 2"]);
  player.character.hiddenItemIds = [2];
  assert.deepEqual(rowsFor(player), ["20 to 60: Item 1"]);
  player.snapshot.equipment.FEET = gear(1, 20, 100);
  assert.deepEqual(rowsFor(player), []);
});

function makersFor(player: Player): (string | undefined)[] {
  return buysFor(player).map(function makerOf(candidate) {
    return detailsOf(candidate).enchant?.maker.kind;
  });
}

test("your enchanter alt makes the enchant for an item to buy; the one you wear needs a player next to you", function sendsOnlyUnboundGear() {
  const player = playerAt(20, [forSale(1, 20, 108, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 10);
  addEnchanterAlt(player);
  assert.deepEqual([rowsFor(player), makersFor(player)], [["20 to 60: Item 1 + Attack Power +10"], ["alt"]]);
  window.FOREVER_ITEMS = [];
  assert.deepEqual([rowsFor(player), makersFor(player)], [["20 to 60: Item 9 + Attack Power +10"], ["other"]]);
});

test("an item in your bags whose copies aren't saved is bound when it binds on pickup, so your alt can't enchant it", function knowsBoundWithoutCopies() {
  const player = playerAt(20, [notForSale(1, 20, 100, { binding: "ON_EQUIP" }), notForSale(2, 20, 100, { binding: "ON_ACQUIRE" })]);
  offerOneEnchant(player, 10, 10);
  addEnchanterAlt(player, { bags: { 1: 1 } });
  assert.deepEqual(makersFor(player), ["alt"]);
  addEnchanterAlt(player, { bags: { 2: 1 } });
  assert.deepEqual(makersFor(player), ["other"]);
});

test("of two equal copies you have, the one that isn't bound goes to your enchanter alt", function choosesUnboundCopy() {
  const player = playerAt(20, [notForSale(1, 20, 100)]);
  const copy = { bonusIds: [], enchantId: 0 };
  offerOneEnchant(player, 10, 10);
  addEnchanterAlt(player, { bags: { 1: 2 }, gearCopies: { bags: { 1: [copy, copy] } }, unboundGear: { bags: {} } });
  assert.deepEqual(makersFor(player), ["other"]);
  addEnchanterAlt(player, { bags: { 1: 1 }, bank: { 1: 1 }, gearCopies: { bags: { 1: [copy] }, bank: { 1: [copy] } }, unboundGear: { bags: {}, bank: { 1: [copy] } } });
  assert.deepEqual(makersFor(player), ["alt"]);
});

function buyIds(player: Player, itemIds: number[]): number[] {
  const items = window.FOREVER_ITEMS.filter(function isAsked(item) {
    return itemIds.indexOf(item.id) !== -1;
  });
  return Array.from(buysForAnySpec(items, player.character, player.snapshot, player.state));
}

test("an item is worth hiding while its best enchant takes it past the 5% bar, even with the gold for it spent", function countsEnchantForHidden() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 20, 92, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  assert.deepEqual(buyIds(player, [1, 2]), []);
  offerOneEnchant(player, 10, 90);
  assert.deepEqual(buyIds(player, [1, 2]), [1], "110 against 100, but only 102 for the other");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: SILVER })]);
  assert.deepEqual(rowsFor(player), []);
  assert.deepEqual(buyIds(player, [1, 2]), [1]);
});

test("a hidden one-hander counts beside a partner only this list has: an off hand that needs its enchant", function countsPartnersForHidden() {
  const player = playerAt(20, [notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 3, SILVER, OFF_HAND_ITEM)]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  player.character.hiddenItemIds = [1];
  assert.deepEqual(buyIds(player, [1]), [], "63 against 80");
  offerOneEnchant(player, 30, 1, "HOLDABLE");
  assert.deepEqual(buyIds(player, [1]), [1], "93 against 80");
  assert.deepEqual(Array.from(upgradesForAnySpec(window.FOREVER_ITEMS.slice(0, 1), player.character, player.snapshot, 3, player.state)), []);
});

test("a hidden off hand counts beside the best one-hander behind a two-hander", function countsMainHandForHidden() {
  const player = playerAt(20, [forSale(1, 20, 24, SILVER, OFF_HAND_ITEM), forSale(2, 20, 40, SILVER, ONE_HANDER), forSale(3, 20, 100, SILVER, TWO_HANDER)]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  player.character.hiddenItemIds = [1];
  assert.deepEqual(buyIds(player, [1]), [], "64 against 80");
  window.FOREVER_ITEMS = [window.FOREVER_ITEMS[0], gear(2, 20, 57, ONE_HANDER), gear(3, 20, 60, ONE_HANDER)];
  assert.deepEqual(buyIds(player, [1]), [1], "84 against 80");
});

test("a hidden item no spec of the character can use isn't worth hiding, and one that adds less than 1.5 of the main stat isn't either", function dropsUselessHidden() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 20, 100, SILVER, { itemSubclass: "Plate" }), forSale(3, 20, 0, SILVER, { stats: { DEFENSE_SKILL_RATING: 90 } })]);
  assert.deepEqual(buyIds(player, [1, 2, 3]), [1]);
  player.snapshot.equipment.FEET = gear(9, 10, 5);
  window.FOREVER_ITEMS = [gear(1, 20, 6.4)];
  assert.deepEqual(buyIds(player, [1]), []);
  window.FOREVER_ITEMS = [gear(1, 20, 6.5)];
  assert.deepEqual(buyIds(player, [1]), [1]);
});

test("a hidden item that any spec of the character wants is worth hiding, not only its first", function countsEverySpecForHidden() {
  const player = playerAt(20, [forSale(1, 20, 0, SILVER, { stats: { SPELL_POWER: 50 } })]);
  assert.deepEqual(buyIds(player, [1]), []);
  player.snapshot.talentSpecs = [CAT, "druid-balance"];
  assert.deepEqual(buyIds(player, [1]), [1]);
});

test("a hidden item to buy isn't bound, so an enchant only your alt can make counts for it", function countsAltEnchantForHidden() {
  const player = playerAt(20, [forSale(1, 20, 104, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 10);
  window.FOREVER_RECIPE_LEVELS = { [BIG_RECIPE]: [50, 60, 70, 80] };
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, notFromTrainers: [BIG_RECIPE] };
  assert.deepEqual(buyIds(player, [1]), [], "nobody can make it");
  addEnchanterAlt(player);
  assert.deepEqual(buyIds(player, [1]), [1]);
});

function offerKit(player: Player, amount: number, requiredLevel: number): void {
  window.FOREVER_CRAFTING_ITEMS = { [KIT]: { name: "Sturdy Kit", quality: "COMMON", icon: null } };
  window.FOREVER_ENCHANTS = { effects: { [BIG_ENCHANT]: attackPower(amount) }, recipes: {}, items: { [KIT]: { enchant: BIG_ENCHANT, fits: 0, requiredLevel: requiredLevel } }, fits: [[{ slots: ["FEET"] }]] };
  if (player.state.tsm !== null) {
    player.state.tsm.prices[KIT] = listed(SILVER);
  }
}

function holdKits(player: Player, count: number): void {
  holdInBags(player, [], { bags: { [KIT]: count } });
}

function kitRows(player: Player): string[] {
  return plannedRows(player).map(function textOf(options) {
    const enchant = detailsOf(options.best).enchant;
    return options.slotDefinition.key + " " + rowText(options.best) + ", " + (enchant?.maker.kind || "no kit") + ", +" + options.best.gain;
  });
}

test("a kit goes on for a gain that wouldn't pay for an enchant of its price, bought or your own", function asksLessForKits() {
  function rowsWith(prepare: (player: Player) => void): string[] {
    const player = playerAt(20, [forSale(2, 25, 200, SILVER)]);
    player.snapshot.equipment.FEET = gear(9, 10, 20);
    prepare(player);
    return rowsFor(player).slice(0, -1);
  }
  assert.deepEqual(rowsWith(function enchant(player) { offerOneEnchant(player, 2.5, 1); addEnchanterAlt(player); }), [], "2.5 for 5 levels against 1.5 for 10");
  assert.deepEqual(rowsWith(function boughtKit(player) { offerKit(player, 2.5, 1); }), ["20 to 25: Item 9 + Sturdy Kit"], "against 0.75 for 10");
  assert.deepEqual(rowsWith(function ownKit(player) { offerKit(player, 2.5, 1); holdKits(player, 1); }), ["20 to 25: Item 9 + Sturdy Kit"]);
  assert.deepEqual(rowsWith(function weakKit(player) { offerKit(player, 1.4, 1); holdKits(player, 1); }), []);
});

test("an enchant you cast yourself on gear you wear asks for as much as a kit", function asksLessForOwnCast() {
  function rowsWith(amount: number, prepare: (player: Player) => void): string[] {
    const player = playerAt(20, [forSale(2, 25, 200, SILVER)]);
    player.snapshot.equipment.FEET = gear(9, 10, 20);
    offerOneEnchant(player, amount, 1);
    prepare(player);
    return rowsFor(player).slice(0, -1);
  }
  assert.deepEqual(rowsWith(2.5, learnEnchant), ["20 to 25: Item 9 + Attack Power +2.5"], "2.5 for 5 levels against 0.77 for 10");
  assert.deepEqual(rowsWith(1.4, learnEnchant), []);
  assert.deepEqual(rowsWith(2.5, addEnchanterAlt), []);
});

test("an item you buy and enchant yourself must add the trouble once, not for both, also once it's in the plan", function asksOnceForOwnCast() {
  function rowsWith(prepare: (player: Player) => void, picks: PlanPick[] = []): string[] {
    const player = playerAt(20, [forSale(1, 20, 1, SILVER)]);
    planPicks(player, "FEET", picks);
    offerOneEnchant(player, 2, 1);
    prepare(player);
    return rowsFor(player);
  }
  assert.deepEqual(rowsWith(learnEnchant), ["20 to 60: Item 1 + Attack Power +2"], "3 against 1.53");
  assert.deepEqual(rowsWith(learnEnchant, [{ itemId: 1, enchantId: BIG_ENCHANT }]), ["20 to 60: Item 1 + Attack Power +2"]);
  assert.deepEqual(rowsWith(addEnchanterAlt), [], "3 against 3.03");
});

test("on an item to buy a better kit you have still beats a weaker enchant you cast yourself", function keepsBetterKit() {
  const player = playerAt(20, [forSale(1, 20, 60, SILVER), forSale(2, 25, 200, SILVER)]);
  offerOneEnchant(player, 4, 1);
  learnEnchant(player);
  const enchants = window.FOREVER_ENCHANTS as NonNullable<Window["FOREVER_ENCHANTS"]>;
  enchants.effects[SMALL_ENCHANT] = attackPower(5);
  enchants.items = { [KIT]: { enchant: SMALL_ENCHANT, fits: 0, requiredLevel: 1 } };
  window.FOREVER_CRAFTING_ITEMS = Object.assign({}, window.FOREVER_CRAFTING_ITEMS, { [KIT]: { name: "Sturdy Kit", quality: "COMMON", icon: null } });
  holdKits(player, 1);
  assert.equal(rowsFor(player)[0], "20 to 25: Item 1 + Sturdy Kit");
});

test("a better kit to buy beats the one you have when it adds enough for its price", function sellsWeakerKit() {
  const fineKit = 902;
  function kitAt(silver: number): string[] {
    const player = playerAt(20, [forSale(2, 25, 200, SILVER)]);
    player.snapshot.equipment.FEET = gear(9, 10, 60);
    offerKit(player, 7, 1);
    window.FOREVER_CRAFTING_ITEMS[fineKit] = { name: "Fine Kit", quality: "COMMON", icon: null };
    window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, {
      effects: { [BIG_ENCHANT]: attackPower(7), [SMALL_ENCHANT]: attackPower(10) },
      items: { [KIT]: { enchant: BIG_ENCHANT, fits: 0, requiredLevel: 1 }, [fineKit]: { enchant: SMALL_ENCHANT, fits: 0, requiredLevel: 1 } }
    });
    (player.state.tsm as AuctionPrices).prices[fineKit] = listed(silver * SILVER);
    holdKits(player, 1);
    return kitRows(player).slice(0, 1);
  }
  assert.deepEqual(kitAt(100), ["FEET 20 to 25: Item 9 + Fine Kit, auction, +10"], "3 more for 5 levels against 1.49 for 10");
  assert.deepEqual(kitAt(102), ["FEET 20 to 25: Item 9 + Sturdy Kit, owned, +7"]);
});

test("one kit you have goes on one item: the next gets a bought one, or none when nobody sells it", function sharesOwnKits() {
  function rowsWithKits(count: number, isSold: boolean): string[] {
    const player = playerAt(20, []);
    player.snapshot.equipment.FEET = gear(9, 10, 60);
    player.snapshot.equipment.LEGS = gear(8, 10, 50, { slot: "LEGS" });
    offerKit(player, 20, 1);
    window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: ["FEET", "LEGS"] }]] });
    if (!isSold && player.state.tsm !== null) {
      player.state.tsm.prices = {};
    }
    holdKits(player, count);
    return kitRows(player);
  }
  const both = ["LEGS 20 to 60: Item 8 + Sturdy Kit, owned, +20", "FEET 20 to 60: Item 9 + Sturdy Kit, owned, +20"];
  assert.deepEqual(rowsWithKits(2, true).sort(), both.slice().sort());
  assert.deepEqual(rowsWithKits(1, true).map(function makerIn(row) { return row.split(", ")[1]; }), ["owned", "auction"]);
  assert.equal(rowsWithKits(1, false).length, 1, "gear you wear without an enchant to add is no row");
});

test("an item to buy keeps its row when the kit you have went on another, with the gain it has without", function dressesAgainWithoutKit() {
  const player = playerAt(20, [forSale(1, 20, 60, SILVER), forSale(2, 20, 80, SILVER, { slot: "LEGS" })]);
  offerKit(player, 20, 1);
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: ["FEET", "LEGS"] }]] });
  (player.state.tsm as AuctionPrices).prices[KIT] = auction(SILVER);
  holdKits(player, 1);
  assert.deepEqual(kitRows(player), ["LEGS 20 to 60: Item 2 + Sturdy Kit, owned, +100", "FEET 20 to 60: Item 1, no kit, +60"]);
});

test("a kit counts for a hidden item from the higher of your level and the item's", function countsKitLevelForHidden() {
  function isWorthHiding(itemLevel: number, kitLevel: number): boolean {
    const player = playerAt(20, [forSale(1, itemLevel, 104, SILVER)]);
    player.snapshot.equipment.FEET = gear(9, 10, 100);
    offerKit(player, 10, kitLevel);
    return buyIds(player, [1]).length > 0;
  }
  assert.equal(isWorthHiding(23, 23), true);
  assert.equal(isWorthHiding(23, 24), false);
  assert.equal(isWorthHiding(10, 20), true);
  assert.equal(isWorthHiding(10, 21), false);
});
