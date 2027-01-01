import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, trainerRecipe, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { cheapestBuy, sourceCost } from "../web/src/source-costs.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { Character, Item, ItemSource, Snapshot } from "../web/src/types.ts";
import type { ItemPrice } from "../web/src/price-source.ts";

const CLOAK = 70;
const CLOTH = 91;
const THREAD = 92;
const RECIPE = 34;
const TRADERS = 77;
const HORDE_TRADER = 1514;
const TAILOR: ItemSource = { type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", friendlyTo: "H", factionTemplate: HORDE_TRADER };

type Preparation = (state: PlannerState, snapshot: Snapshot, character: Character) => void;

function bought(fields: Partial<Item>, prepare: Preparation): [string, number] | null {
  const cloak = sampleItem(Object.assign({ id: CLOAK, name: "Sentry Cloak", slot: "CLOAK" }, fields));
  const { character, snapshot, state } = resetPlanner([cloak]);
  window.FOREVER_CRAFTING_ITEMS = {};
  window.FOREVER_VENDOR_REPUTATIONS = undefined;
  useRecipes([trainerRecipe(RECIPE, "Tailoring")]);
  snapshot.faction = "Horde";
  state.tsm = tsmPrices({ prices: { [CLOAK]: listed(4500) } });
  prepare(state, snapshot, character);
  forgetAllEntries();
  const buy = cheapestBuy(cloak, snapshot, character, state);
  window.FOREVER_VENDOR_REPUTATIONS = undefined;
  if (buy === null) {
    return null;
  }
  if (buy.source === null) {
    return ["auction", buy.cost];
  }
  assert.equal(sourceCost(buy.source, snapshot, state), buy.cost, "the plan prices the same source");
  return [buy.source.type, buy.cost];
}

function vendorAt(vendors: ItemSource[]): Preparation {
  return function sellsAt(state) {
    state.questie = questieDetails({ items: { [CLOAK]: questieItem(vendors) } });
  };
}

function nothingElse(): void {
}

test("an item to buy costs what the auction house asks, or a vendor when that is cheaper, however little", function takesCheapest() {
  assert.deepEqual(bought({}, nothingElse), ["auction", 4500]);
  assert.deepEqual(bought({ vendorPrice: 4499 }, vendorAt([TAILOR])), ["vendor", 4499]);
  assert.deepEqual(bought({ vendorPrice: 4500 }, vendorAt([TAILOR])), ["auction", 4500]);
  assert.deepEqual(bought({ vendorPrice: 4600 }, vendorAt([TAILOR])), ["auction", 4500]);
});

test("a vendor's price takes the character's Bartering discount off", function countsBartering() {
  function withBartering(state: PlannerState, snapshot: Snapshot, character: Character): void {
    vendorAt([TAILOR])(state, snapshot, character);
    snapshot.perks = { Bartering: 2 };
  }
  assert.deepEqual(bought({ vendorPrice: 4600 }, withBartering), ["vendor", 4140]);
});

test("a vendor that won't sell it to you now is no way to buy it: another side's, one with a standing you miss, a PvP rank or no known place", function skipsClosedVendors() {
  function withStanding(tier: number): Preparation {
    return function hasStanding(state, snapshot, character) {
      vendorAt([TAILOR])(state, snapshot, character);
      window.FOREVER_VENDOR_REPUTATIONS = { items: { [CLOAK]: 4 }, templates: { [HORDE_TRADER]: [TRADERS, "Sea Traders"] } };
      snapshot.reputations = { [TRADERS]: tier };
    };
  }
  function withRank(state: PlannerState, snapshot: Snapshot, character: Character): void {
    vendorAt([TAILOR])(state, snapshot, character);
    window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: {}, pvpRanked: [CLOAK] };
  }
  const sold = { vendorPrice: 1000 };
  assert.deepEqual(bought(sold, withStanding(4)), ["vendor", 1000]);
  assert.deepEqual(bought(sold, withStanding(3)), ["auction", 4500], "within reach, so listed, but not sold to you yet");
  assert.deepEqual(bought(sold, withRank), ["auction", 4500]);
  assert.deepEqual(bought(sold, vendorAt([Object.assign({}, TAILOR, { friendlyTo: "A" })])), ["auction", 4500]);
  assert.deepEqual(bought(sold, vendorAt([Object.assign({}, TAILOR, { zone: "" })])), ["auction", 4500]);
  assert.deepEqual(bought({}, vendorAt([TAILOR])), ["auction", 4500], "no known price");
});

const CRAFTED: Partial<Item> = { sources: [{ type: "craft", profession: "Tailoring", recipeId: RECIPE, reagents: [{ id: CLOTH, quantity: 2 }, { id: THREAD, quantity: 1 }] }] };

function pricesOf(cloth: number | null): Record<number, ItemPrice> {
  if (cloth === null) {
    return { [CLOAK]: listed(4500), [THREAD]: listed(100) };
  }
  return { [CLOAK]: listed(4500), [CLOTH]: listed(cloth), [THREAD]: listed(100) };
}

function knowing(cloth: number | null): Preparation {
  return function knowsIt(state, snapshot) {
    snapshot.professions = [{ name: "Tailoring", skillPoints: 200, recipeIds: [RECIPE] }];
    state.tsm = tsmPrices({ prices: pricesOf(cloth) });
  };
}

test("a craft counts only when you know the recipe yourself and all its materials have a price", function countsOwnCrafts() {
  function notLearned(state: PlannerState, snapshot: Snapshot, character: Character): void {
    knowing(1000)(state, snapshot, character);
    snapshot.professions = [{ name: "Tailoring", skillPoints: 200, recipeIds: [] }];
  }
  function altKnowsIt(state: PlannerState, snapshot: Snapshot, character: Character): void {
    knowing(1000)(state, snapshot, character);
    snapshot.professions = [];
    state.inventory = inventoryOf([inventoryCharacter("Mira", { professions: [{ name: "Tailoring", recipeIds: [RECIPE] }] })]);
  }
  assert.deepEqual(bought(CRAFTED, knowing(1000)), ["craft", 2100]);
  assert.deepEqual(bought(CRAFTED, knowing(2300)), ["auction", 4500]);
  assert.deepEqual(bought(CRAFTED, knowing(null)), ["auction", 4500], "the cloth has no price");
  assert.deepEqual(bought(CRAFTED, notLearned), ["auction", 4500]);
  assert.deepEqual(bought(CRAFTED, altKnowsIt), ["auction", 4500], "you'd have to mail it");
});

test("of a vendor and a craft the cheaper one wins", function comparesVendorAndCraft() {
  function both(state: PlannerState, snapshot: Snapshot, character: Character): void {
    knowing(1000)(state, snapshot, character);
    vendorAt([TAILOR])(state, snapshot, character);
  }
  assert.deepEqual(bought(Object.assign({ vendorPrice: 2000 }, CRAFTED), both), ["vendor", 2000]);
  assert.deepEqual(bought(Object.assign({ vendorPrice: 2200 }, CRAFTED), both), ["craft", 2100]);
});

test("an item with a random suffix is always bought on the auction house, where you see which one you get", function buysSuffixes() {
  const suffixes = { randomSuffixes: [{ name: "of the Tiger", bonusId: 1, stats: { AGILITY: 3 } }] };
  assert.deepEqual(bought(Object.assign({}, CRAFTED, suffixes), knowing(100)), ["auction", 4500]);
  assert.deepEqual(bought(Object.assign({ vendorPrice: 100 }, suffixes), vendorAt([TAILOR])), ["auction", 4500]);
});

test("nothing the auction house doesn't sell now is an item to buy, whoever else sells it", function needsListing() {
  function soldOut(state: PlannerState, snapshot: Snapshot, character: Character): void {
    vendorAt([TAILOR])(state, snapshot, character);
    state.tsm = tsmPrices({ prices: { [CLOAK]: { buyNow: 0, listed: 0, usual: 4500 } } });
  }
  function withoutPrices(state: PlannerState, snapshot: Snapshot, character: Character): void {
    vendorAt([TAILOR])(state, snapshot, character);
    state.tsm = null;
  }
  assert.equal(bought({ vendorPrice: 1000 }, soldOut), null);
  assert.equal(bought({ vendorPrice: 1000 }, withoutPrices), null);
  assert.equal(bought({ vendorPrice: 1000, binding: "ON_ACQUIRE" }, vendorAt([TAILOR])), null);
});

test("the gold limit goes by the price you'd pay, so a cheaper vendor can bring an item within it", function limitsCheapestPrice() {
  function limitedTo(gold: number): Preparation {
    return function hasLimit(state, snapshot, character) {
      vendorAt([TAILOR])(state, snapshot, character);
      state.tsm = tsmPrices({ prices: { [CLOAK]: listed(120000) } });
      character.maxGoldPerUpgrade = gold;
    };
  }
  assert.deepEqual(bought({ vendorPrice: 90000 }, limitedTo(10)), ["vendor", 90000]);
  assert.equal(bought({ vendorPrice: 90000 }, limitedTo(8)), null);
  assert.equal(bought({}, limitedTo(10)), null);
  assert.deepEqual(bought({}, limitedTo(12)), ["auction", 120000]);
});
