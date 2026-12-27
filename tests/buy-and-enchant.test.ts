import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, slotOf, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { InventoryCharacter, Recipe } from "../web/src/crafting-plan.ts";
import { buysForAnySpec, rankedBuys } from "../web/src/buy-and-enchant.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { rankedCandidatesForSlot, rankEverySlot } from "../web/src/upgrades.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { BuyDetails, Candidate, Character, EnchantEffect, Item, PlanPick, QuestieItemDetail, RandomSuffix, Snapshot } from "../web/src/types.ts";

const SILVER = 100;
const GOLD = 10000;
const CAT = "druid-feral-cat";
const DUST = 900;
const SMALL_ENCHANT = 1;
const BIG_ENCHANT = 2;
const SMALL_RECIPE = 101;
const BIG_RECIPE = 102;
const LOOKAHEAD = 3;
const VENDOR_RING: Partial<Item> = { slot: "FINGER", itemSubclass: "Miscellaneous", binding: "ON_ACQUIRE", vendorPrice: SILVER };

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
  const prices: Record<string, Record<string, number>> = {};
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

function offerOneEnchant(player: Player, amount: number, silverCost: number): void {
  offerEnchants(player, { small: 0, big: amount }, { small: 1, big: silverCost });
}

function buysFor(player: Player, slotKey: string, lookaheadLevels: number = LOOKAHEAD): Candidate[] {
  return rankedCandidatesForSlot(slotOf(slotKey), player.snapshot, player.character, lookaheadLevels, player.state, rankedBuys(player.snapshot, player.character, player.state));
}

function detailsOf(candidate: Candidate): BuyDetails {
  if (candidate.buy === undefined) {
    throw new Error(candidate.item.name + " has no buy details");
  }
  return candidate.buy;
}

function rowText(candidate: Candidate): string {
  const buy = detailsOf(candidate);
  const words = [candidate.item.name, String(candidate.availableLevel), "to", String(buy.replacedAt || 60)];
  if (buy.enchant !== null) {
    words.push("+", buy.enchant.name);
  }
  return words.join(" ");
}

function rowsFor(player: Player, slotKey: string = "FEET", lookaheadLevels: number = LOOKAHEAD): string[] {
  return buysFor(player, slotKey, lookaheadLevels).map(rowText);
}

function rowOf(player: Player, itemId: number, slotKey: string = "FEET"): string | null {
  const candidate = buysFor(player, slotKey).find(function isItem(option) {
    return option.item.id === itemId;
  });
  if (candidate === undefined) {
    return null;
  }
  return rowText(candidate);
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

test("an item lasts until something at least 10% better can be worn", function lastsUntilTenPercentBetter() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 109, SILVER), forSale(3, 24, 110, SILVER)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 24");
  assert.equal(rowOf(player, 2), "Item 2 22 to 60", "nothing is 10% better than it");
});

test("exactly 10% better replaces an item, and exactly 5% better than the worn one is listed, also with decimals", function countsExactShares() {
  const replaced = playerAt(20, [forSale(1, 20, 12, SILVER), forSale(2, 24, 13.2, SILVER)]);
  assert.ok(1.2 / 12 < 0.1);
  assert.equal(rowOf(replaced, 1), "Item 1 20 to 24");
  const listedOne = playerAt(20, [forSale(1, 20, 12.6, SILVER)]);
  listedOne.snapshot.equipment.FEET = gear(9, 10, 12);
  assert.ok(0.6 / 12 < 0.05);
  assert.deepEqual(rowsFor(listedOne), ["Item 1 20 to 60"]);
});

test("an item with nothing better up to 60 lasts for good", function lastsForGood() {
  const player = playerAt(20, [forSale(1, 20, 100, 20 * GOLD), forSale(2, 60, 109, SILVER)]);
  const [best] = buysFor(player, "FEET");
  assert.equal(best.item.id, 1);
  assert.equal(detailsOf(best).replacedAt, null);
});

test("at level 60 an item lasts for good and the best one leads", function ranksAtSixty() {
  const player = playerAt(60, [forSale(1, 50, 100, SILVER), forSale(2, 60, 130, 20 * GOLD), forSale(3, 58, 128, SILVER)]);
  assert.deepEqual(rowsFor(player), ["Item 2 60 to 60", "Item 3 60 to 60"]);
  assert.equal(detailsOf(buysFor(player, "FEET")[0]).replacedAt, null);
});

function isListedFor(price: number, levels: number): boolean {
  const player = playerAt(20, [forSale(1, 20, 100, price), forSale(2, 20 + levels, 200, SILVER)]);
  return rowOf(player, 1) !== null;
}

test("the more an item costs, the more levels it must last: any below 1g, 3 up to 10g, 6 above", function weighsPriceAgainstLevels() {
  assert.equal(isListedFor(GOLD - 1, 0), false, "beaten from the start");
  assert.equal(isListedFor(GOLD - 1, 1), true);
  assert.equal(isListedFor(GOLD, 2), false);
  assert.equal(isListedFor(GOLD, 3), true);
  assert.equal(isListedFor(10 * GOLD, 2), false);
  assert.equal(isListedFor(10 * GOLD, 3), true);
  assert.equal(isListedFor(10 * GOLD + 1, 5), false);
  assert.equal(isListedFor(10 * GOLD + 1, 6), true);
});

function shortLivedBetween(price: number): Player {
  return playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 22, 120, price), forSale(3, 26, 150, SILVER)]);
}

test("an item too expensive for the levels it lasts is neither listed nor counted as better than another", function ignoresPoorBuys() {
  assert.deepEqual(rowsFor(shortLivedBetween(10 * GOLD)), ["Item 2 22 to 26", "Item 1 20 to 22"]);
  assert.deepEqual(rowsFor(shortLivedBetween(10 * GOLD + 1)), ["Item 1 20 to 26"]);
});

test("an item is worth buying when a poor buy is all that would replace it", function looksThroughPoorBuys() {
  const player = playerAt(20, [forSale(1, 20, 100, 5 * GOLD), forSale(2, 21, 120, 5 * GOLD), forSale(3, 23, 150, SILVER)]);
  assert.deepEqual(rowsFor(player), ["Item 3 23 to 60", "Item 1 20 to 23"]);
});

test("the 10% is counted with the enchant on both items", function enchantsBoth() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 24, 111, SILVER), forSale(3, 27, 112, SILVER)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 24");
  offerOneEnchant(player, 20, 1);
  assert.equal(rowOf(player, 1), "Item 1 20 to 27 + Attack Power +20", "against 120, 131 isn't 10% more and 132 is");
});

test("an item that only lasts long enough with its enchant still replaces another", function countsEnchantedRival() {
  const player = playerAt(20, [forSale(1, 20, 80, SILVER), forSale(2, 21, 100, 5 * GOLD), forSale(3, 22, 111, SILVER), forSale(4, 24, 150, SILVER)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
  offerOneEnchant(player, 20, 1);
  assert.equal(rowOf(player, 2), "Item 2 21 to 24 + Attack Power +20");
  assert.equal(rowOf(player, 1), "Item 1 20 to 21 + Attack Power +20");
});

test("an item you own with a better enchant counts as it is", function countsBetterEnchantAsIs() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), notForSale(2, 24, 111)]);
  offerEnchants(player, { small: 20, big: 40 }, { small: 1, big: 1 });
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: { [SMALL_RECIPE]: [SMALL_ENCHANT, 0] } });
  holdInBags(player, [2]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60 + Attack Power +20");
  holdInBags(player, [2], { gearCopies: { bags: { 2: [{ bonusIds: [], enchantId: BIG_ENCHANT }] } } });
  assert.equal(rowOf(player, 1), "Item 1 20 to 24 + Attack Power +20", "151 against 120");
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 24, 85)];
  assert.equal(rowOf(player, 1), "Item 1 20 to 60 + Attack Power +20", "125 against 120");
});

test("a cheaper enchant is chosen when the best one makes the item too expensive for its levels, and none when none fits", function choosesEnchantByPriceRule() {
  const lasting = playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 23, 200, SILVER)]);
  offerEnchants(lasting, { small: 10, big: 20 }, { small: 10, big: 60 });
  assert.equal(rowOf(lasting, 1), "Item 1 20 to 23 + Attack Power +20");
  const shorter = playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 22, 200, SILVER)]);
  offerEnchants(shorter, { small: 10, big: 20 }, { small: 10, big: 60 });
  assert.equal(rowOf(shorter, 1), "Item 1 20 to 22 + Attack Power +10");
  offerEnchants(shorter, { small: 10, big: 20 }, { small: 50, big: 60 });
  assert.equal(rowOf(shorter, 1), "Item 1 20 to 22");
});

test("the gold limit holds for the item and its enchant together", function limitsGold() {
  const player = playerAt(20, [forSale(1, 20, 100, 8 * GOLD)]);
  offerEnchants(player, { small: 10, big: 20 }, { small: 200, big: 201 });
  assert.equal(rowOf(player, 1), "Item 1 20 to 60 + Attack Power +20");
  player.character.maxGoldPerUpgrade = 10;
  assert.equal(rowOf(player, 1), "Item 1 20 to 60 + Attack Power +10");
  offerEnchants(player, { small: 10, big: 20 }, { small: 201, big: 201 });
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
  player.character.maxGoldPerUpgrade = 7;
  assert.deepEqual(rowsFor(player), []);
});

test("an item above the gold limit doesn't replace another", function limitsRivals() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 30, 200, 11 * GOLD)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 30");
  player.character.maxGoldPerUpgrade = 10;
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
});

test("the gain is what the item adds with its enchant over what you wear with yours, and must pass the 5% bar", function gainsWithEnchant() {
  const player = playerAt(20, [forSale(1, 20, 105, SILVER), forSale(2, 20, 106, SILVER)]);
  offerOneEnchant(player, 10, 10);
  player.snapshot.equipment.FEET = withEnchant(gear(9, 10, 100), BIG_ENCHANT);
  const buys = buysFor(player, "FEET");
  assert.deepEqual(buys.map(rowText), ["Item 2 20 to 60 + Attack Power +10"], "115 against 110 isn't 5% more, 116 is");
  assert.equal(buys[0].gain, 6);
});

function ring(attackPowerAmount: number, id: number, level: number, fields?: Partial<Item>): Good {
  return forSale(id, level, attackPowerAmount, SILVER, Object.assign({ slot: "FINGER", itemSubclass: "Miscellaneous" }, fields));
}

test("a ring lasts until two different rings are at least 10% better", function needsTwoRings() {
  const player = playerAt(20, [ring(100, 1, 20), ring(120, 2, 22), ring(105, 3, 23), ring(130, 4, 26)]);
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 26");
  assert.equal(rowOf(player, 1, "FINGER_2"), "Item 1 20 to 26");
  assert.equal(rowOf(player, 2, "FINGER_1"), "Item 2 22 to 60", "only one ring is better");
});

test("rings you can wear only one of count as one", function countsLimitedRingsOnce() {
  const saved = window.FOREVER_ITEM_LIMITS;
  const player = playerAt(20, [ring(100, 1, 20), ring(120, 2, 22), ring(130, 3, 24), ring(140, 4, 26)]);
  try {
    window.FOREVER_ITEM_LIMITS = { categories: { 2: 7, 3: 7 }, unique: [] };
    assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 26");
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 24");
});

test("the ring in the other slot counts as one of the two", function countsOtherRing() {
  const player = playerAt(20, [ring(100, 1, 20), ring(120, 2, 22), ring(130, 4, 26)]);
  player.snapshot.equipment.FINGER_2 = gear(9, 10, 115, { slot: "FINGER", itemSubclass: "Miscellaneous" });
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 22");
  assert.equal(rowOf(player, 9, "FINGER_1"), null, "you wear it already");
  player.snapshot.equipment.FINGER_2 = gear(9, 10, 105, { slot: "FINGER", itemSubclass: "Miscellaneous" });
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 26");
});

test("a pick for either ring slot counts for both", function countsPicksOfBothSlots() {
  const player = playerAt(20, [ring(100, 1, 20), notForSale(2, 22, 120, VENDOR_RING), notForSale(4, 26, 130, VENDOR_RING)]);
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 60");
  sellAtVendor(player, [2, 4]);
  planPicks(player, "FINGER_2", [{ itemId: 2 }, { itemId: 4 }]);
  assert.equal(rowOf(player, 1, "FINGER_1"), "Item 1 20 to 26");
});

test("a two-hander is only replaced by a two-hander, and a one-hander by a one-hander", function comparesHands() {
  const player = playerAt(20, [weaponForSale(staff(1, 20, 20)), weaponForSale(mace(2, 21, 40)), weaponForSale(staff(3, 26, 40)), weaponForSale(mace(4, 20, 12)), weaponForSale(staff(5, 22, 18))]);
  assert.equal(rowOf(player, 1, "MAIN_HAND"), "Item 1 20 to 26");
  assert.equal(rowOf(player, 4, "MAIN_HAND"), "Item 4 20 to 21");
});

function dualWielder(goods: Good[]): Player {
  const player = playerAt(20, goods);
  player.snapshot.className = "Rogue";
  player.snapshot.talentSpecs = ["rogue-combat"];
  player.snapshot.professions = [];
  return player;
}

test("a weapon you can have only one of fills one hand, so the off hand waits for the next", function countsSingleWeaponOnce() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 22, 40)), weaponForSale(mace(3, 26, 38))]);
  const saved = window.FOREVER_ITEM_LIMITS;
  assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 22", "two of the same can be bought");
  try {
    window.FOREVER_ITEM_LIMITS = { categories: {}, unique: [2] };
    assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 26");
    assert.equal(rowOf(player, 1, "MAIN_HAND"), "Item 1 20 to 22");
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
});

function bestItemIn(player: Player, slotKey: string): number | undefined {
  return rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys).optionsBySlot[slotKey]?.best.item.id;
}

test("the one copy you have fits one hand, also while the auction house sells another", function fillsOneHandWithOneCopy() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 20, 15))]);
  assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 1], "two of the same can be bought");
  holdInBags(player, [1]);
  assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 2]);
  assert.equal(rowOf(player, 2, "OFF_HAND"), "Item 2 20 to 60", "the better one is in the main hand");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 1: 2 } })]);
  assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 1]);
});

test("with a two-hander worn, the one copy you have counts for one hand of a pair", function pairsOneCopy() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 20, 15))]);
  player.snapshot.equipment.MAIN_HAND = sampleItem(staff(9, 10, 5));
  holdInBags(player, [1]);
  assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 2]);
});

function setUpVendorPick(): Player {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), notForSale(2, 23, 130, { binding: "ON_ACQUIRE", vendorPrice: SILVER })]);
  sellAtVendor(player, [2]);
  return player;
}

test("a pick in the plan replaces an item from the level it can be had, without being listed when it isn't for sale", function countsPlannedPick() {
  const player = setUpVendorPick();
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 23"]);
});

test("a pick of another spec, one you hid, or one nothing gives any more replaces nothing", function ignoresOtherPicks() {
  const player = setUpVendorPick();
  planPicks(player, "FEET", [{ itemId: 2 }]);
  player.character.hiddenItemIds = [2];
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  player.character.hiddenItemIds = [];
  planPicks(player, "FEET", [{ itemId: 2 }], "druid-balance");
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  player.state.questie = questieDetails({ items: { 2: questieItem([]) } });
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
});

test("a pick for sale stays in the list and counts as better, whatever its price", function keepsPlannedBuy() {
  const player = shortLivedBetween(10 * GOLD + 1);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.deepEqual(rowsFor(player), ["Item 2 22 to 26", "Item 1 20 to 22"]);
});

test("a pick's planned enchant counts when it replaces another item", function countsPlannedEnchant() {
  const player = setUpVendorPick();
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 23, 105, { vendorPrice: SILVER })];
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
  window.FOREVER_ENCHANTS = { effects: { [BIG_ENCHANT]: attackPower(20) }, recipes: {}, items: {}, fits: [] };
  planPicks(player, "FEET", [{ itemId: 2, enchantId: BIG_ENCHANT }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 23");
});

test("a planned enchant nobody can make now still counts for a pick that's for sale, but not against the item itself", function countsEnchantOfPickForSale() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 105, SILVER)]);
  window.FOREVER_ENCHANTS = { effects: { [BIG_ENCHANT]: attackPower(20) }, recipes: {}, items: {}, fits: [] };
  planPicks(player, "FEET", [{ itemId: 2, enchantId: BIG_ENCHANT }]);
  assert.deepEqual(rowsFor(player), ["Item 2 23 to 60", "Item 1 20 to 23"]);
});

test("gear you have is listed without a price however short it lasts, and replaces other gear", function listsOwnedGear() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 120, 11 * GOLD), forSale(3, 23, 150, SILVER)]);
  assert.deepEqual(rowsFor(player), ["Item 3 23 to 60", "Item 1 20 to 23"]);
  holdInBags(player, [2]);
  const buys = buysFor(player, "FEET");
  assert.deepEqual(buys.map(rowText), ["Item 3 23 to 60", "Item 2 22 to 23", "Item 1 20 to 22"]);
  assert.deepEqual(buys.map(function costOf(candidate) { return detailsOf(candidate).itemCost; }), [SILVER, null, SILVER]);
});

test("gear you have that something beats from the start isn't listed", function leavesOutBeatenGear() {
  const player = playerAt(20, [forSale(1, 20, 200, SILVER), notForSale(2, 20, 100)]);
  holdInBags(player, [2]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
});

const MIGHT: RandomSuffix = { bonusId: 11, name: "of Might", stats: { ATTACK_POWER: 60 } };
const SNAIL: RandomSuffix = { bonusId: 12, name: "of the Snail", stats: { ATTACK_POWER: 10 } };

function placesFor(player: Player): (string | null)[] {
  return buysFor(player, "FEET").map(function placeOf(candidate) {
    const heldAt = detailsOf(candidate).heldAt;
    if (heldAt === null) {
      return null;
    }
    return [heldAt.holder, heldAt.place].filter(Boolean).join(": ");
  });
}

test("gear you have names the place of the copy it's about, and gear to buy or that you wear names none", function namesOwnCopy() {
  const player = playerAt(20, [forSale(2, 20, 108, SILVER)]);
  offerOneEnchant(player, 40, 10);
  player.snapshot.equipment.FEET = gear(9, 10, 95);
  const plain = { bonusIds: [], enchantId: 0 };
  const enchanted = { bonusIds: [], enchantId: BIG_ENCHANT };
  assert.deepEqual(rowsFor(player), ["Item 2 20 to 60 + Attack Power +40", "Item 9 20 to 60 + Attack Power +40"]);
  assert.deepEqual(placesFor(player), [null, null]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 2: 1 }, bank: { 2: 1 }, gearCopies: { bags: { 2: [plain] }, bank: { 2: [enchanted] } } })]);
  const [best] = buysFor(player, "FEET");
  assert.deepEqual([rowText(best), best.item.enchantId, detailsOf(best).heldAt], ["Item 2 20 to 60", BIG_ENCHANT, { type: "owned", place: "bank" }]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { 2: 1 } })]);
  assert.equal(placesFor(player)[0], "bank", "without the copy's own data too");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Rune Alt", { bags: { 2: 1 }, unboundGear: { bags: { 2: [plain] } } })]);
  assert.equal(placesFor(player)[0], "Rune Alt: bags");
});

test("a random-suffix item for sale counts as its best suffix and says so", function buysAnySuffix() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER, { randomSuffixes: [SNAIL, MIGHT] }), forSale(2, 23, 115, SILVER)]);
  const [plain, suffixed] = buysFor(player, "FEET");
  assert.deepEqual([rowText(suffixed), suffixed.gain, detailsOf(suffixed).anySuffix], ["Item 1 of Might 20 to 60", 110, true], "115 isn't 10% more than 110");
  assert.deepEqual([rowText(plain), detailsOf(plain).anySuffix], ["Item 2 23 to 60", false]);
});

test("a random-suffix item you have counts as the suffix it has", function listsOwnedSuffix() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER, { randomSuffixes: [SNAIL, MIGHT] })]);
  holdInBags(player, [1], { gearCopies: { bags: { 1: [{ bonusIds: [SNAIL.bonusId], enchantId: 0 }] } } });
  const [owned] = buysFor(player, "FEET");
  assert.deepEqual([rowText(owned), owned.gain, detailsOf(owned).anySuffix, detailsOf(owned).itemCost], ["Item 1 of the Snail 20 to 60", 60, false, null]);
});

test("a pick with another suffix than the best counts while the item is for sale", function countsSuffixPick() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 100, 11 * GOLD, { randomSuffixes: [SNAIL, MIGHT] }), forSale(3, 26, 200, SILVER)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 26");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: SNAIL.name }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
});

test("a planned suffix that nobody sells replaces an item like any other auction house pick, but a bound one nothing gives doesn't", function countsSoldOutSuffixPick() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), notForSale(2, 22, 100, { randomSuffixes: [SNAIL, MIGHT] }), notForSale(3, 22, 110)]);
  planPicks(player, "FEET", [{ itemId: 3 }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: SNAIL.name }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 22, 100, { randomSuffixes: [SNAIL, MIGHT], binding: "ON_ACQUIRE" })];
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
});

function buyIds(player: Player, itemIds: number[]): number[] {
  const items = window.FOREVER_ITEMS.filter(function isAsked(item) {
    return itemIds.indexOf(item.id) !== -1;
  });
  return Array.from(buysForAnySpec(items, player.character, player.snapshot, LOOKAHEAD, player.state));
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

test("a hidden one-hander counts beside the best off hand this list has", function countsPartnersForHidden() {
  const player = dualWielder([weaponForSale(mace(1, 20, 10)), weaponForSale(mace(2, 20, 12))]);
  player.snapshot.equipment.MAIN_HAND = sampleItem(staff(9, 10, 12));
  assert.deepEqual(buyIds(player, [1]), [1]);
  window.FOREVER_ITEMS = window.FOREVER_ITEMS.slice(0, 1);
  player.state.tsm = tsmPrices({ prices: {} });
  assert.deepEqual(buyIds(player, [1]), []);
});

test("hidden items, items you wear and items of another class are left out and replace nothing", function leavesOutUnwearable() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 200, SILVER), forSale(3, 24, 300, SILVER, { itemSubclass: "Plate" })]);
  assert.deepEqual(rowsFor(player), ["Item 2 22 to 60", "Item 1 20 to 22"]);
  player.character.hiddenItemIds = [2];
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  player.snapshot.equipment.FEET = gear(1, 20, 100);
  assert.deepEqual(rowsFor(player), []);
});

test("only items you can wear within the look-ahead are listed, but later ones still replace them", function followsLookahead() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 120, SILVER), forSale(3, 24, 140, SILVER)]);
  assert.deepEqual(rowsFor(player, "FEET", 0), ["Item 1 20 to 23"]);
  assert.deepEqual(rowsFor(player, "FEET", 3), ["Item 2 23 to 24", "Item 1 20 to 23"]);
  assert.deepEqual(rowsFor(player, "FEET", 4), ["Item 3 24 to 60", "Item 2 23 to 24", "Item 1 20 to 23"]);
});

test("the item you wear is listed when a better enchant exists for it, by someone who can reach it", function enchantsWornGear() {
  const player = playerAt(20, []);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  assert.deepEqual(rowsFor(player), []);
  offerOneEnchant(player, 10, 90);
  const [worn] = buysFor(player, "FEET");
  assert.equal(rowText(worn), "Item 9 20 to 60 + Attack Power +10");
  assert.deepEqual([worn.gain, detailsOf(worn).worn, detailsOf(worn).itemCost, detailsOf(worn).enchant?.maker.kind], [10, true, null, "other"]);
  player.snapshot.equipment.FEET = withEnchant(gear(9, 10, 100), BIG_ENCHANT);
  assert.deepEqual(rowsFor(player), [], "it has that enchant");
});

function addEnchanterAlt(player: Player, fields?: Partial<InventoryCharacter>): void {
  const alt = inventoryCharacter("Rune Alt", { professions: [{ name: "Enchanting", recipeIds: [BIG_RECIPE] }] });
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", fields), alt]);
}

function makersFor(player: Player): (string | undefined)[] {
  return buysFor(player, "FEET").map(function makerOf(candidate) {
    return detailsOf(candidate).enchant?.maker.kind;
  });
}

test("your enchanter alt makes the enchant for an item to buy; the one you wear needs a player next to you", function sendsOnlyUnboundGear() {
  const player = playerAt(20, [forSale(1, 20, 108, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 10);
  addEnchanterAlt(player);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60 + Attack Power +10", "Item 9 20 to 60 + Attack Power +10"]);
  assert.deepEqual(makersFor(player), ["alt", "other"]);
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

test("an enchant for the item you wear must last long enough for its price", function weighsWornEnchant() {
  const player = playerAt(20, [forSale(1, 22, 200, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 90);
  assert.equal(rowOf(player, 9), "Item 9 20 to 22 + Attack Power +10");
  offerOneEnchant(player, 10, 100);
  assert.equal(rowOf(player, 9), null);
});

test("an item to buy must be 5% better than the worn one with its own new enchant; one you have needn't", function beatsEnchantedWorn() {
  const player = playerAt(20, [forSale(1, 20, 105, 5 * GOLD)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 10);
  assert.deepEqual(rowsFor(player), ["Item 9 20 to 60 + Attack Power +10"]);
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60 + Attack Power +10", "Item 9 20 to 60 + Attack Power +10"]);
  const better = playerAt(20, [forSale(1, 20, 106, 5 * GOLD)]);
  better.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(better, 10, 10);
  assert.deepEqual(rowsFor(better), ["Item 1 20 to 60 + Attack Power +10", "Item 9 20 to 60 + Attack Power +10"]);
});

function setUpWholeRanking(): Player {
  return playerAt(20, [forSale(1, 23, 100, SILVER), forSale(2, 20, 97, SILVER), ring(50, 3, 20), ring(40, 4, 20), weaponForSale(staff(5, 20, 20))]);
}

test("ranking every slot with this finder gives one row per slot, the two best rings, and no quicker option", function ranksEverySlot() {
  const player = setUpWholeRanking();
  const ranking = rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys);
  const picked = Object.fromEntries(Object.entries(ranking.optionsBySlot).map(function bestOf([slotKey, options]) {
    return [slotKey, options?.best.item.id];
  }));
  assert.deepEqual(picked, { FEET: 1, FINGER_1: 3, FINGER_2: 4, MAIN_HAND: 5 });
  assert.deepEqual([ranking.optionsBySlot.FEET?.quicker, ranking.optionsBySlot.FEET?.onTheWay], [null, null]);
});

test("without a finder the ranking of all upgrades is the usual one, without buy details", function keepsUsualRanking() {
  const player = setUpWholeRanking();
  const usual = rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state);
  assert.deepEqual([usual.optionsBySlot.FEET?.best.item.id, usual.optionsBySlot.FEET?.best.buy], [1, undefined]);
  assert.deepEqual(rankedCandidatesForSlot(slotOf("FEET"), player.snapshot, player.character, LOOKAHEAD, player.state).map(function idOf(candidate) { return candidate.item.id; }), [1, 2]);
});
