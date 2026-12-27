import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, slotOf, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { GearCopy, InventoryCharacter, Recipe } from "../web/src/crafting-plan.ts";
import { rankedBuys } from "../web/src/buy-and-enchant.ts";
import { buysForAnySpec } from "../web/src/buy-hidden.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { rankedCandidatesForSlot, rankEverySlot, upgradesForAnySpec } from "../web/src/upgrades.ts";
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
const KIT = 901;
const LOOKAHEAD = 3;
const RING: Partial<Item> = { slot: "FINGER", itemSubclass: "Miscellaneous" };
const ONE_HANDER: Partial<Item> = { slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Mace" };
const TWO_HANDER: Partial<Item> = { slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff" };
const OFF_HAND_ITEM: Partial<Item> = { slot: "HOLDABLE", itemSubclass: "Miscellaneous" };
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

function offerOneEnchant(player: Player, amount: number, silverCost: number, slot: string = "FEET"): void {
  offerEnchants(player, { small: 0, big: amount }, { small: 1, big: silverCost });
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: [slot] }]] });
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
  const listedOne = playerAt(20, [forSale(1, 20, 25.2, SILVER), forSale(2, 20, 25.1, SILVER)]);
  listedOne.snapshot.equipment.FEET = gear(9, 10, 24);
  assert.ok((25.2 - 24) / 24 < 0.05);
  assert.deepEqual(rowsFor(listedOne), ["Item 1 20 to 60"]);
});

test("a row's gain is shown to one decimal", function roundsGain() {
  const player = playerAt(20, [forSale(1, 20, 25.2, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 24);
  assert.notEqual(25.2 - 24, 1.2);
  assert.equal(buysFor(player, "FEET")[0].gain, 1.2);
});

test("an item to buy must add what is paid for it: 1 point, and 1 for every gold; one you have needn't", function needsItsPrice() {
  const player = playerAt(20, [forSale(1, 20, 4.4, 150 * SILVER), forSale(2, 20, 4.5, 150 * SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 2);
  assert.deepEqual(rowsFor(player), ["Item 2 20 to 60"], "2.5 more for 1g 50s");
  assert.equal(detailsOf(buysFor(player, "FEET")[0]).worth, 0);
  holdInBags(player, [1]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60", "Item 2 20 to 60"]);
  assert.equal(detailsOf(buysFor(player, "FEET")[0]).worth, 2.4);
});

test("paid at exactly the gain counts, also with decimals, and a copper more doesn't", function countsExactPrice() {
  function isListedAt(price: number): boolean {
    const player = playerAt(20, [forSale(1, 20, 25.2, price)]);
    player.snapshot.equipment.FEET = gear(9, 10, 24);
    return rowOf(player, 1) !== null;
  }
  assert.ok(25.2 - 24 < 1.2);
  assert.equal(isListedAt(20 * SILVER), true);
  assert.equal(isListedAt(20 * SILVER + 1), false);
});

test("an item with nothing better up to 60 lasts for good", function lastsForGood() {
  const player = playerAt(20, [forSale(1, 20, 100, 20 * GOLD), forSale(2, 60, 109, SILVER)]);
  const [best] = buysFor(player, "FEET");
  assert.equal(best.item.id, 1);
  assert.equal(detailsOf(best).replacedAt, null);
});

test("at level 60 an item lasts for good and the best one leads", function ranksAtSixty() {
  const player = playerAt(60, [forSale(1, 50, 100, SILVER), forSale(2, 60, 130, SILVER), forSale(3, 58, 128, SILVER)]);
  assert.deepEqual(rowsFor(player), ["Item 2 60 to 60", "Item 3 60 to 60"]);
  assert.equal(detailsOf(buysFor(player, "FEET")[0]).replacedAt, null);
});

function isListedFor(price: number, levels: number): boolean {
  const player = playerAt(20, [forSale(1, 20, 1000, price), forSale(2, 20 + levels, 2000, SILVER)]);
  return rowOf(player, 1) !== null;
}

test("the more an item costs, the more levels it must last: any below 1g, then 3 for every started 10g", function weighsPriceAgainstLevels() {
  assert.equal(isListedFor(GOLD - 1, 0), false, "beaten from the start");
  assert.equal(isListedFor(GOLD - 1, 1), true);
  assert.equal(isListedFor(GOLD, 2), false);
  assert.equal(isListedFor(GOLD, 3), true);
  assert.equal(isListedFor(10 * GOLD, 2), false);
  assert.equal(isListedFor(10 * GOLD, 3), true);
  assert.equal(isListedFor(10 * GOLD + 1, 5), false);
  assert.equal(isListedFor(10 * GOLD + 1, 6), true);
  assert.equal(isListedFor(20 * GOLD, 6), true);
  assert.equal(isListedFor(20 * GOLD + 1, 8), false);
  assert.equal(isListedFor(20 * GOLD + 1, 9), true);
  assert.equal(isListedFor(100 * GOLD, 29), false);
  assert.equal(isListedFor(100 * GOLD, 30), true);
});

test("something nothing replaces up to 60 is listed at any price it is worth", function listsLastingAtAnyPrice() {
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 20, 901, 900 * GOLD)])), ["Item 1 20 to 60"]);
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 20, 900.9, 900 * GOLD)])), []);
});

test("an item isn't listed when something better was there before it", function leavesOutLateItem() {
  assert.deepEqual(rowsFor(playerAt(20, [forSale(1, 23, 100, SILVER), forSale(2, 20, 110, SILVER)])), ["Item 2 20 to 60"]);
});

function bestFeetOf(goods: Good[]): number | undefined {
  return bestItemIn(playerAt(20, goods), "FEET");
}

test("the item that leaves most of its gain after its price takes the row", function weighsItemPrices() {
  assert.equal(bestFeetOf([forSale(1, 23, 150, 10 * GOLD), forSale(2, 20, 140, SILVER)]), 1, "139 against 138.99");
  assert.equal(bestFeetOf([forSale(1, 23, 149.9, 10 * GOLD), forSale(2, 20, 140, SILVER)]), 2);
  assert.equal(bestFeetOf([forSale(1, 20, 120, 100 * GOLD), forSale(2, 20, 21, SILVER)]), 2, "19 against 19.99");
});

test("a dear rival neither takes the row of a cheap item nor replaces it", function looksThroughDearRival() {
  const player = playerAt(20, [forSale(1, 20, 116, 212 * GOLD), forSale(2, 20, 52, 3 * GOLD)]);
  assert.deepEqual(rowsFor(player), ["Item 2 20 to 60"]);
});

function replacedBy(attackPowerAmount: number, price: number): boolean {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 30, attackPowerAmount, price)]);
  return rowOf(player, 1) === "Item 1 20 to 30";
}

test("an item to buy only replaces another when what it adds pays for it", function weighsRivalPrice() {
  assert.equal(replacedBy(120, 19 * GOLD), true, "20 more for 20");
  assert.equal(replacedBy(120, 19 * GOLD + 1), false);
  assert.equal(replacedBy(119.9, 19 * GOLD), false);
});

test("a purchase that adds hardly more than gear you have doesn't take its row", function weighsOwnGear() {
  const player = playerAt(20, [forSale(1, 20, 104, 5 * GOLD), notForSale(2, 20, 100)]);
  assert.equal(bestItemIn(player, "FEET"), 1);
  holdInBags(player, [2]);
  assert.equal(bestItemIn(player, "FEET"), 2, "98 against 100");
  window.FOREVER_ITEMS = [gear(1, 20, 106.1), gear(2, 20, 100)];
  assert.equal(bestItemIn(player, "FEET"), 1);
});

test("a cheap item takes the row from a dear enchant on the one you wear", function prefersCheapItem() {
  const player = playerAt(20, [forSale(1, 20, 108, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 800);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: 8 * GOLD })]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60", "Item 9 20 to 60 + Attack Power +10"], "6.99 for a silver against 1 for 8g");
  window.FOREVER_ITEMS = [gear(1, 20, 107.5)];
  assert.deepEqual(rowsFor(player), ["Item 9 20 to 60 + Attack Power +10"], "6.49 isn't 5.5 more, 5% of the 110 it has with the enchant");
});

test("a two-hander is never left out for a cheap one-hander", function weighsHandsApart() {
  const player = playerAt(20, [forSale(1, 20, 100, GOLD, TWO_HANDER), forSale(2, 20, 90, SILVER, ONE_HANDER)]);
  assert.equal(bestItemIn(player, "MAIN_HAND"), 1);
});

test("each ring slot takes the best value of the rings the other one leaves", function weighsRingsPerRow() {
  const dear = forSale(1, 20, 50, 5 * GOLD, RING);
  const pair = playerAt(20, [dear, forSale(2, 20, 43, SILVER, RING)]);
  assert.deepEqual([bestItemIn(pair, "FINGER_1"), bestItemIn(pair, "FINGER_2")], [1, 2]);
  const three = playerAt(20, [dear, forSale(2, 20, 46, SILVER, RING), forSale(3, 20, 45.1, SILVER, RING)]);
  assert.deepEqual([bestItemIn(three, "FINGER_1"), bestItemIn(three, "FINGER_2")], [2, 3], "44.99 and 44.09 against 44");
});

test("of equal worth the one you can wear first leads, then the cheaper one, then the usual order", function ordersEqualWorth() {
  const player = playerAt(20, [forSale(1, 21, 102, 2 * GOLD), forSale(2, 20, 109, 9 * GOLD), forSale(3, 20, 105, 5 * GOLD), forSale(4, 20, 105, 5 * GOLD)]);
  assert.deepEqual(rowsFor(player), ["Item 3 20 to 60", "Item 4 20 to 60", "Item 2 20 to 60", "Item 1 21 to 60"]);
  const owned = playerAt(20, [notForSale(1, 20, 100), notForSale(2, 20, 90)]);
  offerOneEnchant(owned, 20, 900);
  holdInBags(owned, [1, 2], { gearCopies: { bags: { 1: [{ bonusIds: [], enchantId: 0 }], 2: [{ bonusIds: [], enchantId: BIG_ENCHANT }] } } });
  assert.deepEqual(rowsFor(owned), ["Item 2 20 to 60", "Item 1 20 to 60 + Attack Power +20"], "the enchant's price counts too");
});

test("the list of all slots goes by gain, whatever the prices", function ordersListByGain() {
  const player = playerAt(20, [forSale(1, 20, 50, 30 * GOLD), forSale(2, 20, 30, SILVER, RING)]);
  const options = rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys).allOptions;
  assert.deepEqual(options.map(function gainOf(option) { return option.priority; }), [50, 30]);
});

function shortLivedBetween(price: number): Player {
  return playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 22, 120, price), forSale(3, 26, 150, SILVER)]);
}

test("an item too expensive for the levels it lasts is neither listed nor counted as better than another", function ignoresPoorBuys() {
  assert.deepEqual(rowsFor(shortLivedBetween(10 * GOLD)), ["Item 2 22 to 26", "Item 1 20 to 22"], "109 against 98.5");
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
  assert.equal(rowOf(player, 2), null);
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

test("the first enchant, by what it adds after its price, that lasts for item and enchant together is chosen, else the plain item", function choosesEnchantByLevels() {
  const lasting = playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 23, 200, SILVER)]);
  offerEnchants(lasting, { small: 10, big: 20 }, { small: 10, big: 60 });
  assert.equal(rowOf(lasting, 1), "Item 1 20 to 23 + Attack Power +20");
  const shorter = playerAt(20, [forSale(1, 20, 100, 50 * SILVER), forSale(2, 22, 200, SILVER)]);
  offerEnchants(shorter, { small: 10, big: 20 }, { small: 10, big: 60 });
  assert.equal(rowOf(shorter, 1), "Item 1 20 to 22 + Attack Power +10");
  offerEnchants(shorter, { small: 10, big: 20 }, { small: 50, big: 60 });
  assert.equal(rowOf(shorter, 1), "Item 1 20 to 22");
});

test("an enchant that adds less than it costs leaves the plain item", function leavesPoorEnchant() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER)]);
  offerOneEnchant(player, 10, 900);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60 + Attack Power +10", "10 more for 10");
  assert.equal(detailsOf(buysFor(player, "FEET")[0]).worth.toFixed(2), "98.99");
  offerOneEnchant(player, 10, 901);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
});

test("a dear enchant never buys an item its levels", function countsLevelsWithFirstEnchant() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 111, SILVER)]);
  offerEnchants(player, { small: 10, big: 30 }, { small: 1, big: 2500 });
  assert.equal(rowOf(player, 1), "Item 1 20 to 22 + Attack Power +10", "against 130, 141 isn't 10% more");
  offerEnchants(player, { small: 10, big: 30 }, { small: 120, big: 2500 });
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
});

test("an item gets no enchant when both together cost more than all your characters' gold, but stays listed", function limitsToAllGold() {
  const player = playerAt(20, [forSale(1, 20, 100, 6 * GOLD)]);
  offerOneEnchant(player, 20, 200);
  function holdGold(ownMoney: number, altMoney: number): void {
    player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: ownMoney }), inventoryCharacter("Rune Alt", { money: altMoney })]);
  }
  holdGold(5 * GOLD, 3 * GOLD);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60 + Attack Power +20"]);
  holdGold(5 * GOLD, 3 * GOLD - 1);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  offerOneEnchant(player, 20, 1);
  holdGold(5 * GOLD, 0);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"], "too expensive without an enchant already");
  holdGold(0, 0);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60 + Attack Power +20"], "no gold read at all");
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

test("an item above the gold limit isn't listed, but still ends the levels of another", function looksPastTheLimit() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 30, 200, 11 * GOLD)]);
  player.character.maxGoldPerUpgrade = 10;
  assert.deepEqual(rowsFor(player, "FEET", 10), ["Item 1 20 to 30"]);
});

test("an item above the gold limit takes no row from one within it, however soon it can be worn", function keepsRowsWithinTheLimit() {
  const player = playerAt(20, [forSale(1, 20, 100, 4 * GOLD), forSale(2, 22, 200, 8 * GOLD)]);
  assert.deepEqual(rowsFor(player), ["Item 2 22 to 60"], "2 levels are too few for 4g");
  player.character.maxGoldPerUpgrade = 5;
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 22"]);
  const better = playerAt(20, [forSale(1, 20, 100, 4 * GOLD), forSale(2, 20, 200, 8 * GOLD), forSale(3, 40, 300, 30 * GOLD)]);
  better.character.maxGoldPerUpgrade = 5;
  assert.deepEqual(rowsFor(better), ["Item 1 20 to 40"], "worn from the same level, it doesn't count");
});

test("an item within the gold limit ends the levels of another, also when one above the limit soon replaces it", function endsAtTheFirstRival() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 30, 200, 4 * GOLD), forSale(3, 32, 400, 8 * GOLD)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 32", "2 levels are too few for 4g");
  player.character.maxGoldPerUpgrade = 5;
  assert.equal(rowOf(player, 1), "Item 1 20 to 30");
});

test("a pair stays a pair when only an off hand above the gold limit would replace yours", function pairsWithinTheLimit() {
  const player = playerAt(20, [forSale(1, 22, 40, SILVER, ONE_HANDER), forSale(2, 20, 20, SILVER, OFF_HAND_ITEM), forSale(3, 22, 80, 8 * GOLD, OFF_HAND_ITEM)]);
  player.character.maxGoldPerUpgrade = 1;
  assert.deepEqual(weaponRows(player), ["Item 1 22 to 60, +40", "Item 2 20 to 22, +20"]);
});

test("a planned item above the gold limit still replaces another within it", function countsPlannedPastTheLimit() {
  const player = playerAt(20, [forSale(1, 20, 100, 4 * GOLD), forSale(2, 22, 200, 8 * GOLD)]);
  player.character.maxGoldPerUpgrade = 5;
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.deepEqual(rowsFor(player), []);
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
  return forSale(id, level, attackPowerAmount, SILVER, Object.assign({}, RING, fields));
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
    window.FOREVER_ITEM_LIMITS = { categories: { 2: 7, 3: 7 }, unique: [] };
    assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 60", "one of the two");
    player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 2: 1, 3: 1 } })]);
    assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 60");
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
});

function bestItemIn(player: Player, slotKey: string): number | undefined {
  return rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys).optionsBySlot[slotKey]?.best.item.id;
}

test("an off-hand item you have replaces one to buy by itself, unlike one weapon", function replacesOffHandItem() {
  const player = playerAt(20, [forSale(1, 20, 50, SILVER, OFF_HAND_ITEM), notForSale(2, 24, 80, OFF_HAND_ITEM)]);
  assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 60");
  holdInBags(player, [2]);
  assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 24");
});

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

test("at level 60 a one-hander and an off hand both show", function showsBothHandsAtSixty() {
  const player = playerAt(60, [forSale(1, 50, 40, SILVER, ONE_HANDER), forSale(2, 50, 30, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(player), ["Item 1 60 to 60, +40", "Item 2 60 to 60, +30"]);
});

test("without a two-hander a one-hander takes the main hand only when it is 5% better than the worn one and worth its price, and the worn one only with a new enchant", function weighsMainHandAlone() {
  function rowsWith(attackPowerAmount: number, price: number): (string | null)[] {
    const player = playerAt(20, [forSale(1, 20, attackPowerAmount, price, ONE_HANDER)]);
    player.snapshot.equipment.MAIN_HAND = gear(9, 10, 100, ONE_HANDER);
    return weaponRows(player);
  }
  assert.deepEqual(rowsWith(104.9, SILVER), [null, null]);
  assert.deepEqual(rowsWith(105, SILVER), ["Item 1 20 to 60, +5", null]);
  assert.deepEqual(rowsWith(105, 5 * GOLD), [null, null], "5 more for 6");
});

function setUpStaffWearer(goods: Good[]): Player {
  const player = playerAt(20, goods);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  offerOneEnchant(player, 18, 1, "TWOHWEAPON");
  return player;
}

function weaponRows(player: Player): (string | null)[] {
  const options = rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys).optionsBySlot;
  return ["MAIN_HAND", "OFF_HAND"].map(function rowIn(slotKey) {
    const row = options[slotKey];
    if (row === undefined) {
      return null;
    }
    return rowText(row.best) + ", +" + row.best.gain;
  });
}

test("an off hand to buy beside a one-hander you have must beat the two-hander you wear with its new enchant by 5%", function comparesPairWithEnchantedStaff() {
  const player = setUpStaffWearer([notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 40, SILVER, OFF_HAND_ITEM)]);
  holdInBags(player, [1]);
  assert.deepEqual(weaponRows(player), ["Item 9 20 to 60 + Attack Power +18, +18", null], "100 against 98");
  window.FOREVER_ITEMS = [gear(1, 20, 60, ONE_HANDER), gear(2, 20, 42.9, OFF_HAND_ITEM)];
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +22.9", "Item 2 20 to 60, +22.9"], "102.9 is 5% more than 98");
  window.FOREVER_ITEMS = [gear(1, 20, 60, ONE_HANDER), gear(2, 20, 42.8, OFF_HAND_ITEM)];
  assert.deepEqual(weaponRows(player), ["Item 9 20 to 60 + Attack Power +18, +18", null]);
  window.FOREVER_ENCHANTS = undefined;
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +22.8", "Item 2 20 to 60, +22.8"], "no new enchant for the staff");
});

test("a one-hander and an off hand to buy must beat the enchanted two-hander together, and a pair you have needn't", function comparesBoughtPair() {
  const player = setUpStaffWearer([forSale(1, 20, 60, SILVER, ONE_HANDER), forSale(2, 20, 40, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(player), ["Item 9 20 to 60 + Attack Power +18, +18", null]);
  holdInBags(player, [2]);
  assert.deepEqual(weaponRows(player), ["Item 9 20 to 60 + Attack Power +18, +18", null], "one of them to buy");
  holdInBags(player, [1, 2]);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +20", "Item 2 20 to 60, +20"]);
});

test("an off hand that isn't worth buying leaves its row to the one you have", function fallsBackToOwnOffHand() {
  const player = setUpStaffWearer([notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 42, SILVER, OFF_HAND_ITEM), notForSale(3, 20, 39, OFF_HAND_ITEM)]);
  holdInBags(player, [1, 3]);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +19", "Item 3 20 to 60, +19"], "the pair counts with the off hand its row shows");
});

test("the pair behind a two-hander counts with the off hand that gives most for its price", function pairsWithBestValue() {
  const player = setUpStaffWearer([forSale(1, 20, 80, SILVER, ONE_HANDER), forSale(2, 23, 60, 20 * GOLD, OFF_HAND_ITEM), forSale(3, 20, 45, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +45", "Item 3 20 to 60, +45"], "39 against 43.99");
});

test("the pair behind a two-hander counts with the main hand its row shows", function pairsWithShownMainHand() {
  const player = setUpStaffWearer([forSale(1, 23, 100, 15 * GOLD, ONE_HANDER), forSale(3, 20, 90, SILVER, ONE_HANDER), forSale(2, 20, 40, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(player), ["Item 3 20 to 60, +50", "Item 2 20 to 60, +50"], "84 against 88.99");
});

test("the off hand beside a main hand is chosen by its own numbers, and left out when it isn't worth its price", function weighsOffHandAlone() {
  const player = setUpStaffWearer([forSale(1, 20, 110, SILVER, ONE_HANDER), forSale(2, 20, 5.9, 5 * GOLD, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +30", null]);
  window.FOREVER_ITEMS = [gear(1, 20, 110, ONE_HANDER), gear(2, 20, 6.1, OFF_HAND_ITEM)];
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +36.1", "Item 2 20 to 60, +36.1"]);
});

test("a dear pair doesn't take the rows from the two-hander you wear with a cheap enchant", function weighsDearPair() {
  const goods = [forSale(1, 20, 120, 60 * GOLD, ONE_HANDER), forSale(2, 20, 60, 30 * GOLD, OFF_HAND_ITEM)];
  assert.deepEqual(weaponRows(setUpStaffWearer(goods)), ["Item 9 20 to 60 + Attack Power +18, +18", null], "100 more for 92 against 18 for 1.01");
  const cheap = [forSale(1, 20, 120, 20 * GOLD, ONE_HANDER), forSale(2, 20, 60, 30 * GOLD, OFF_HAND_ITEM)];
  assert.deepEqual(weaponRows(setUpStaffWearer(cheap)), ["Item 1 20 to 60, +100", "Item 2 20 to 60, +100"]);
});

test("a pair must pay for itself and be 5% better than the two-hander you wear, also without a new enchant for it", function weighsPairAlone() {
  function rowsOfPair(mainHandPrice: number, offHandAttackPower: number): (string | null)[] {
    const player = playerAt(20, [forSale(1, 20, 60, mainHandPrice, ONE_HANDER), forSale(2, 20, offHandAttackPower, SILVER, OFF_HAND_ITEM)]);
    player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
    return weaponRows(player);
  }
  assert.deepEqual(rowsOfPair(17 * GOLD, 40), ["Item 1 20 to 60, +20", "Item 2 20 to 60, +20"]);
  assert.deepEqual(rowsOfPair(18 * GOLD, 40), [null, null], "20 more for 20.01");
  assert.deepEqual(rowsOfPair(SILVER, 24), ["Item 1 20 to 60, +4", "Item 2 20 to 60, +4"]);
  assert.deepEqual(rowsOfPair(SILVER, 23.9), [null, null]);
});

test("a two-hander and a pair compare what they leave after their prices, behind a two-hander and behind a pair", function weighsTwoHanderAgainstPair() {
  function pairAgainst(price: number): Good[] {
    return [forSale(1, 20, 60, SILVER, ONE_HANDER), forSale(2, 20, 60, SILVER, OFF_HAND_ITEM), forSale(3, 20, 200, price, TWO_HANDER)];
  }
  const pair = ["Item 1 20 to 60, +40", "Item 2 20 to 60, +40"];
  const behindStaff = playerAt(20, pairAgainst(81 * GOLD));
  behindStaff.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  assert.deepEqual(weaponRows(behindStaff), ["Item 3 20 to 60, +120", null], "38 against 37.98");
  behindStaff.state.tsm = playerAt(20, pairAgainst(82 * GOLD)).state.tsm;
  assert.deepEqual(weaponRows(behindStaff), pair, "37 against 37.98");
  function wearPair(player: Player): Player {
    player.snapshot.equipment.MAIN_HAND = gear(8, 10, 40, ONE_HANDER);
    player.snapshot.equipment.OFF_HAND = gear(9, 10, 40, OFF_HAND_ITEM);
    return player;
  }
  assert.deepEqual(weaponRows(wearPair(playerAt(20, pairAgainst(81 * GOLD)))), ["Item 3 20 to 60, +120", null]);
  assert.deepEqual(weaponRows(wearPair(playerAt(20, pairAgainst(82 * GOLD)))), ["Item 1 20 to 60, +20", "Item 2 20 to 60, +20"], "each hand with its own gain");
});

test("a two-hander to buy must be worth 5% more than both hands you wear with their new enchants", function comparesTwoHanderWithBothHands() {
  const player = playerAt(20, [forSale(1, 20, 109, SILVER, TWO_HANDER)]);
  player.snapshot.equipment.MAIN_HAND = gear(8, 10, 50, ONE_HANDER);
  player.snapshot.equipment.OFF_HAND = gear(9, 10, 50, OFF_HAND_ITEM);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +9", null]);
  offerOneEnchant(player, 4, 1, "WEAPON");
  assert.deepEqual(weaponRows(player), ["Item 8 20 to 60 + Attack Power +4, +4", null], "7.99 isn't 5.2 more than 2.99");
  window.FOREVER_ITEMS = [gear(1, 20, 109.3, TWO_HANDER)];
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +9.3", null]);
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: ["WEAPON"] }, { slots: ["HOLDABLE"] }]] });
  window.FOREVER_ITEMS = [gear(1, 20, 112.3, TWO_HANDER)];
  assert.deepEqual(weaponRows(player), ["Item 8 20 to 60 + Attack Power +4, +4", "Item 9 20 to 60 + Attack Power +4, +4"], "11.29 isn't 5.4 more than 5.98");
  window.FOREVER_ITEMS = [gear(1, 20, 112.4, TWO_HANDER)];
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +12.4", null]);
});

function weaponVendorPick(id: number, level: number, attackPowerAmount: number, fields: Partial<Item>): Good {
  return notForSale(id, level, attackPowerAmount, Object.assign({ binding: "ON_ACQUIRE", vendorPrice: SILVER }, fields));
}

test("a main hand and an off hand that are never worn at the same level aren't shown together", function needsSharedLevels() {
  const lateOffHand = playerAt(20, [forSale(1, 20, 100, SILVER, ONE_HANDER), weaponVendorPick(2, 23, 130, ONE_HANDER), forSale(3, 23, 50, SILVER, OFF_HAND_ITEM), forSale(4, 20, 30, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(lateOffHand), ["Item 1 20 to 60, +100", "Item 3 23 to 60, +50"]);
  sellAtVendor(lateOffHand, [2]);
  planPicks(lateOffHand, "MAIN_HAND", [{ itemId: 2 }]);
  assert.deepEqual(weaponRows(lateOffHand), ["Item 1 20 to 23, +100", "Item 4 20 to 23, +30"], "the planned one takes the main hand at 23");
  const lateMainHand = playerAt(20, [forSale(1, 23, 100, SILVER, ONE_HANDER), weaponVendorPick(2, 23, 60, OFF_HAND_ITEM), forSale(3, 20, 50, SILVER, OFF_HAND_ITEM)]);
  assert.deepEqual(weaponRows(lateMainHand), ["Item 1 23 to 60, +100", "Item 3 20 to 60, +50"]);
  sellAtVendor(lateMainHand, [2]);
  planPicks(lateMainHand, "OFF_HAND", [{ itemId: 2 }]);
  assert.deepEqual(weaponRows(lateMainHand), ["Item 1 23 to 60, +100", null]);
});

test("a weapon you can wear only one of goes in one hand, and one a vendor sells for less in both", function wearsUniqueWeaponOnce() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), weaponForSale(mace(2, 20, 19))]);
  window.FOREVER_ITEMS[0].vendorPrice = 50;
  sellAtVendor(player, [1]);
  assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 1]);
  const saved = window.FOREVER_ITEM_LIMITS;
  try {
    window.FOREVER_ITEM_LIMITS = { categories: {}, unique: [1] };
    assert.deepEqual([bestItemIn(player, "MAIN_HAND"), bestItemIn(player, "OFF_HAND")], [1, 2]);
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
});

test("two copies you have fill both hands, one fills one", function countsOwnCopiesApart() {
  const player = dualWielder([weaponForSale(mace(1, 20, 20)), Object.assign(weaponForSale(mace(2, 22, 40)), { price: null })]);
  holdInBags(player, [2]);
  assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 60");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 2: 2 } })]);
  assert.equal(rowOf(player, 1, "OFF_HAND"), "Item 1 20 to 22");
});

const TIGER: RandomSuffix = { bonusId: 71, name: "of the Tiger", stats: { ATTACK_POWER: 20 } };
const BEAR: RandomSuffix = { bonusId: 72, name: "of the Bear", stats: { ATTACK_POWER: 5 } };

function holdTwoCopies(player: Player, copies: GearCopy[], unbound?: GearCopy[]): void {
  holdInBags(player, [], { bags: { 1: 2 }, gearCopies: { bags: { 1: copies } }, unboundGear: { bags: { 1: unbound || copies } } });
}

test("of two copies that differ in enchant, the off hand shows the plain one with the enchant it still needs", function wearsBothCopies() {
  const player = dualWielder([notForSale(1, 20, 40, ONE_HANDER)]);
  offerOneEnchant(player, 15, 1, "WEAPON");
  holdTwoCopies(player, [{ bonusIds: [], enchantId: 0 }, { bonusIds: [], enchantId: BIG_ENCHANT }]);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +55", "Item 1 20 to 60 + Attack Power +15, +55"]);
  makeUnmakable();
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +55", "Item 1 20 to 60, +40"]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 50, TWO_HANDER);
  assert.deepEqual(weaponRows(player), ["Item 1 20 to 60, +45", "Item 1 20 to 60, +45"], "55 and 40 against 50");
});

test("two copies of a ring that differ in suffix fill both slots", function wearsBothRings() {
  const player = playerAt(20, [notForSale(1, 20, 40, Object.assign({ randomSuffixes: [TIGER, BEAR] }, RING))]);
  holdTwoCopies(player, [{ bonusIds: [BEAR.bonusId], enchantId: 0 }, { bonusIds: [TIGER.bonusId], enchantId: 0 }]);
  const options = rankEverySlot(player.snapshot, player.character, LOOKAHEAD, player.state, rankedBuys).optionsBySlot;
  assert.deepEqual([options.FINGER_1?.best.gain, options.FINGER_2?.best.gain], [60, 45]);
});

test("of two copies that differ in suffix, the off hand shows the other one, unless something better takes it", function wearsBothSuffixes() {
  const player = dualWielder([notForSale(1, 20, 40, Object.assign({ randomSuffixes: [TIGER, BEAR] }, ONE_HANDER)), forSale(2, 20, 48, SILVER, ONE_HANDER)]);
  holdTwoCopies(player, [{ bonusIds: [BEAR.bonusId], enchantId: 0 }, { bonusIds: [TIGER.bonusId], enchantId: 0 }]);
  assert.deepEqual(weaponRows(player), ["Item 1 of the Tiger 20 to 60, +60", "Item 2 20 to 60, +48"]);
  window.FOREVER_ITEMS = window.FOREVER_ITEMS.slice(0, 1);
  assert.deepEqual(weaponRows(player), ["Item 1 of the Tiger 20 to 60, +60", "Item 1 of the Bear 20 to 60, +45"]);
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
  const player = shortLivedBetween(30 * GOLD);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 26"]);
  planPicks(player, "FEET", [{ itemId: 2 }]);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 22", "Item 2 22 to 26"]);
});

test("a pick's planned enchant doesn't make it better than the same item unplanned, for sale or not", function ignoresPlannedEnchant() {
  const player = setUpVendorPick();
  window.FOREVER_ITEMS = [gear(1, 20, 100), gear(2, 23, 105, { vendorPrice: SILVER })];
  const unmakable = { effects: { [BIG_ENCHANT]: attackPower(20) }, recipes: {}, items: {}, fits: [] };
  window.FOREVER_ENCHANTS = unmakable;
  planPicks(player, "FEET", [{ itemId: 2, enchantId: BIG_ENCHANT }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
  const buyable = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 105, SILVER)]);
  window.FOREVER_ENCHANTS = unmakable;
  planPicks(buyable, "FEET", [{ itemId: 2, enchantId: BIG_ENCHANT }]);
  assert.deepEqual(rowsFor(buyable), ["Item 2 23 to 60", "Item 1 20 to 60"]);
});

test("a row stays the same once it is in the plan with its enchant", function keepsPickedRow() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 125, 50 * SILVER), forSale(3, 26, 138, SILVER)]);
  offerEnchants(player, { small: 10, big: 20 }, { small: 1, big: 40 });
  const before = rowsFor(player);
  assert.deepEqual(before, ["Item 2 22 to 60 + Attack Power +20", "Item 1 20 to 22 + Attack Power +20"]);
  for (const itemId of [1, 2]) {
    planPicks(player, "FEET", [{ itemId: itemId, enchantId: BIG_ENCHANT }]);
    assert.deepEqual(rowsFor(player), before);
  }
});

test("a planned item gets no other enchant than before: its own price still counts for the gold limit and the levels", function countsPriceOfPlannedItem() {
  const limited = playerAt(20, [forSale(1, 20, 100, 8 * GOLD)]);
  limited.character.maxGoldPerUpgrade = 10;
  offerOneEnchant(limited, 20, 300);
  assert.deepEqual(rowsFor(limited), ["Item 1 20 to 60"], "11g together");
  planPicks(limited, "FEET", [{ itemId: 1 }]);
  assert.deepEqual(rowsFor(limited), ["Item 1 20 to 60"]);
  const replaced = playerAt(20, [forSale(1, 20, 100, 980 * SILVER), forSale(2, 23, 200, SILVER)]);
  offerOneEnchant(replaced, 20, 50);
  assert.equal(rowOf(replaced, 1), "Item 1 20 to 23", "3 levels are too few for 10g 30s");
  planPicks(replaced, "FEET", [{ itemId: 1 }]);
  assert.equal(rowOf(replaced, 1), "Item 1 20 to 23");
});

function setUpEnchantedOwn(rivals: Good[], wornAttackPower: number): Player {
  const player = playerAt(20, rivals.concat([notForSale(1, 20, 60)]));
  player.snapshot.equipment.FEET = gear(9, 10, wornAttackPower);
  offerOneEnchant(player, 40, 1);
  holdEnchantedOwn(player, []);
  return player;
}

function holdEnchantedOwn(player: Player, plainIds: number[]): void {
  const bags: Record<string, GearCopy[]> = { 1: [{ bonusIds: [], enchantId: BIG_ENCHANT }] };
  for (const itemId of plainIds) {
    bags[itemId] = [{ bonusIds: [], enchantId: 0 }];
  }
  holdInBags(player, plainIds.concat([1]), { gearCopies: { bags: bags } });
}

function makeUnmakable(): void {
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: {} });
}

test("other gear counts without the enchant your own piece carries when nobody can make that enchant now", function keepsRareEnchant() {
  const inBags = setUpEnchantedOwn([notForSale(2, 20, 75)], 50);
  holdEnchantedOwn(inBags, [2]);
  assert.deepEqual(rowsFor(inBags), ["Item 2 20 to 60 + Attack Power +40"], "115 against 100");
  makeUnmakable();
  assert.deepEqual(rowsFor(inBags), ["Item 1 20 to 60"], "100 against 75");
  const auction = setUpEnchantedOwn([forSale(2, 20, 75, SILVER)], 50);
  makeUnmakable();
  assert.deepEqual(rowsFor(auction), ["Item 1 20 to 60"]);
});

test("an enchant that can be made for other gear isn't the one your own piece carries", function tellsEnchantsApart() {
  const player = setUpEnchantedOwn([notForSale(2, 20, 75)], 50);
  holdEnchantedOwn(player, [2]);
  offerEnchants(player, { small: 6, big: 40 }, { small: 1, big: 1 });
  assert.deepEqual(rowsFor(player), ["Item 2 20 to 60 + Attack Power +40"], "115 against 100");
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { recipes: { [SMALL_RECIPE]: [SMALL_ENCHANT, 0] } });
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"], "100 against 81");
});

test("other gear counts without the enchant your own piece carries when its price and the enchant's pass the gold limit", function keepsDearEnchant() {
  const player = setUpEnchantedOwn([forSale(2, 20, 95, 50 * SILVER)], 50);
  player.character.maxGoldPerUpgrade = 1;
  offerOneEnchant(player, 40, 50);
  assert.equal(rowOf(player, 1), null, "1g for both is within the limit");
  offerOneEnchant(player, 40, 51);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60");
});

test("the levels count on an enchant your characters can't pay for yet", function looksPastSavings() {
  const player = setUpEnchantedOwn([forSale(2, 30, 95, 50 * SILVER)], 50);
  function holdGold(money: number): void {
    const [own] = Object.values(player.state.inventory!.characters);
    player.state.inventory = inventoryOf([Object.assign({}, own, { money: money })]);
  }
  holdGold(20 * SILVER);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 30"]);
  holdGold(10 * GOLD);
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 30"]);
});

test("the item you wear counts without the enchant your own piece carries when it can't get it", function keepsEnchantAgainstWorn() {
  const player = setUpEnchantedOwn([], 75);
  assert.deepEqual(rowsFor(player), ["Item 9 20 to 60 + Attack Power +40"], "75 with the enchant beats 60 with it");
  makeUnmakable();
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"]);
  offerOneEnchant(player, 40, 1);
  window.FOREVER_ENCHANTS = Object.assign({}, window.FOREVER_ENCHANTS, { fits: [[{ slots: ["FEET"], subclasses: ["Mail"] }]] });
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60"], "it doesn't go on that kind of gear");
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
    const source = detailsOf(candidate).source;
    if (source === null) {
      return null;
    }
    return [source.type, source.holder, source.place].filter(Boolean).join(": ");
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
  assert.deepEqual([rowText(best), best.item.enchantId, detailsOf(best).source], ["Item 2 20 to 60", BIG_ENCHANT, { type: "owned", place: "bank" }]);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { 2: 1 } })]);
  assert.equal(placesFor(player)[0], "owned: bank", "without the copy's own data too");
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Rune Alt", { bags: { 2: 1 }, unboundGear: { bags: { 2: [plain] } } })]);
  assert.equal(placesFor(player)[0], "owned: Rune Alt: bags");
});

test("an item to buy costs what the cheapest place asks, and names it when that isn't the auction house", function buysWhereCheapest() {
  const player = playerAt(20, [forSale(1, 20, 100, 3 * GOLD, { vendorPrice: GOLD })]);
  assert.deepEqual(placesFor(player), [null]);
  sellAtVendor(player, [1]);
  assert.deepEqual(placesFor(player), ["vendor"]);
  const buy = detailsOf(buysFor(player, "FEET")[0]);
  assert.deepEqual([buy.itemCost, buy.worth], [GOLD, 98]);
  player.state.tsm = tsmPrices({ prices: {} });
  assert.deepEqual(rowsFor(player), [], "the auction house has none");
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

test("a random-suffix item in your bags whose suffix isn't saved counts as its best suffix", function guessesOwnedSuffix() {
  const player = playerAt(20, [notForSale(1, 20, 50, { randomSuffixes: [SNAIL, MIGHT] })]);
  holdInBags(player, [1]);
  const [owned] = buysFor(player, "FEET");
  assert.deepEqual([rowText(owned), owned.gain, detailsOf(owned).anySuffix, detailsOf(owned).itemCost], ["Item 1 of Might 20 to 60", 110, false, null]);
});

test("a pick with another suffix than the best counts while the item is for sale", function countsSuffixPick() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 22, 100, 11 * GOLD, { randomSuffixes: [SNAIL, MIGHT] }), forSale(3, 26, 200, SILVER)]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 26");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: SNAIL.name }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 22");
});

test("a pick with another suffix than the best doesn't plan the best one, whose price still counts", function plansOnlyPickedSuffix() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 23, 95, 60 * GOLD, { randomSuffixes: [SNAIL, MIGHT] })]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60", "55 more for 61");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: SNAIL.name }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 60", "105 isn't 10% more than 100");
  planPicks(player, "FEET", [{ itemId: 2, suffixName: MIGHT.name }]);
  assert.equal(rowOf(player, 1), "Item 1 20 to 23");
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

test("a hidden one-hander counts beside a partner only this list has: an off hand that needs its enchant", function countsPartnersForHidden() {
  const player = playerAt(20, [notForSale(1, 20, 60, ONE_HANDER), forSale(2, 20, 3, SILVER, OFF_HAND_ITEM)]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  player.character.hiddenItemIds = [1];
  assert.deepEqual(buyIds(player, [1]), [], "63 against 80");
  offerOneEnchant(player, 30, 1, "HOLDABLE");
  assert.deepEqual(buyIds(player, [1]), [1], "93 against 80");
  assert.deepEqual(Array.from(upgradesForAnySpec(window.FOREVER_ITEMS.slice(0, 1), player.character, player.snapshot, LOOKAHEAD, player.state)), []);
});

test("a hidden off hand counts beside the best one-hander behind a two-hander", function countsMainHandForHidden() {
  const player = playerAt(20, [forSale(1, 20, 24, SILVER, OFF_HAND_ITEM), forSale(2, 20, 40, SILVER, ONE_HANDER), forSale(3, 20, 100, SILVER, TWO_HANDER)]);
  player.snapshot.equipment.MAIN_HAND = gear(9, 10, 80, TWO_HANDER);
  player.character.hiddenItemIds = [1];
  assert.deepEqual(buyIds(player, [1]), [], "64 against 80");
  window.FOREVER_ITEMS = [window.FOREVER_ITEMS[0], gear(2, 20, 57, ONE_HANDER), gear(3, 20, 60, ONE_HANDER)];
  assert.deepEqual(buyIds(player, [1]), [1], "84 against 80");
});

test("a hidden item no spec of the character can use isn't worth hiding, and one that adds less than 1 point isn't either", function dropsUselessHidden() {
  const player = playerAt(20, [forSale(1, 20, 100, SILVER), forSale(2, 20, 100, SILVER, { itemSubclass: "Plate" }), forSale(3, 20, 0, SILVER, { stats: { DEFENSE_SKILL_RATING: 90 } })]);
  assert.deepEqual(buyIds(player, [1, 2, 3]), [1]);
  player.snapshot.equipment.FEET = gear(9, 10, 5);
  window.FOREVER_ITEMS = [gear(1, 20, 5.9)];
  assert.deepEqual(buyIds(player, [1]), []);
  window.FOREVER_ITEMS = [gear(1, 20, 6)];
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

test("an enchant for the item you wear must last long enough for its price", function weighsWornEnchant() {
  const player = playerAt(20, [forSale(1, 22, 200, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 90);
  assert.equal(rowOf(player, 9), "Item 9 20 to 22 + Attack Power +10");
  offerOneEnchant(player, 10, 100);
  assert.equal(rowOf(player, 9), null);
});

test("an item to buy must be worth 5% more than the worn one with its own new enchant; one you have just more", function beatsEnchantedWorn() {
  const player = playerAt(20, [forSale(1, 20, 106.5, SILVER)]);
  player.snapshot.equipment.FEET = gear(9, 10, 100);
  offerOneEnchant(player, 10, 10);
  assert.deepEqual(rowsFor(player), ["Item 9 20 to 60 + Attack Power +10"], "5.49 more, not 5.5");
  window.FOREVER_ITEMS = [gear(1, 20, 106.6)];
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60 + Attack Power +10", "Item 9 20 to 60 + Attack Power +10"]);
  window.FOREVER_ITEMS = [gear(1, 20, 98.9)];
  holdInBags(player, [1], { gearCopies: { bags: { 1: [{ bonusIds: [], enchantId: BIG_ENCHANT }] } } });
  assert.deepEqual(rowsFor(player), ["Item 9 20 to 60 + Attack Power +10"], "8.9 each");
  window.FOREVER_ITEMS = [gear(1, 20, 99)];
  assert.deepEqual(rowsFor(player), ["Item 1 20 to 60", "Item 9 20 to 60 + Attack Power +10"]);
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
