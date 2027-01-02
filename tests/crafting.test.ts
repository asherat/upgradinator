import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { aggregatePlans, cheapestRecipeFor, craftingAndPatternItemIds, createStockPool, defaultCraftingList, marketCost, planEntries, planList, planListForTotals, recipesByItem, restTotal } from "../web/src/crafting-plan.ts";
import type { CraftingEntry, Inventory, PlanMode, Recipe } from "../web/src/crafting-plan.ts";
import type { PlannerState } from "../web/src/state.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { currentSupply, planSupply } from "../web/src/ui/price-scope.ts";
import { addFromLocationHash, craftingGroups, inventoryHint, knownByText, loadedItemsText, planRequirements, plannedList, recipesToLearnCost, removeEntry, searchSuggestions, swapEntries } from "../web/src/ui/crafting-page.ts";
import { professionRecipes } from "../web/src/profession-recipes.ts";
import { characterPlan, togglePick } from "../web/src/ui/gear-plan.ts";
import { craftedItemTooltip } from "../web/src/ui/item-tooltip.ts";
import { itemData } from "../web/src/ui/item-data.ts";
import type { ItemPrice } from "../web/src/price-source.ts";

const LEATHER = 2318;
const THREAD = 2320;
const ARMOR = 5000;
const POTION = 6000;

interface SetUpOptions {
  entries: CraftingEntry[];
  bindOnPickup?: boolean;
  recipes?: Recipe[];
  prices?: Record<string, ItemPrice>;
  inventory?: Inventory | null;
  overrides?: Record<string, PlanMode>;
}

function setUp(options: SetUpOptions): PlannerState {
  const { snapshot, state } = resetPlanner();
  snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = {
    [LEATHER]: { name: "Light Leather", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [THREAD]: { name: "Coarse Thread", quality: "COMMON", icon: 2, vendorPrice: 10 },
    [ARMOR]: { name: "Leather Armor", quality: "UNCOMMON", icon: 3, vendorPrice: 0, bindOnPickup: options.bindOnPickup },
    [POTION]: { name: "Potion", quality: "COMMON", icon: 4, vendorPrice: 0 }
  };
  window.FOREVER_RECIPES = options.recipes || [
    { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2]] }
  ];
  state.questie = questieDetails({ items: { [THREAD]: questieItem([{ type: "vendor", npc: "Supplier" }]) } });
  state.tsm = tsmPrices({ prices: options.prices || {} });
  state.inventory = options.inventory || null;
  crafting.list = Object.assign(defaultCraftingList(), { entries: options.entries, overrides: options.overrides || {} });
  return state;
}

test("crafts when the materials cost less than the finished item", function craftsWhenCheaper() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: listed(1000) } });
  const plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.mode, "craft");
  assert.equal(plan.root.cost, 4 * 50 + 2 * 10);
  assert.equal(plan.readyMadeCost, 1000);
  assert.deepEqual(plan.root.children.map(function childMode(child) { return child.mode; }), ["buy", "buy"]);
  assert.equal(plan.root.children[1]?.buyOffer?.where, "vendor");
});

test("buys the finished item when that is cheaper than crafting it", function buysWhenCheaper() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(500), [ARMOR]: listed(1000) } });
  const plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.mode, "buy");
  assert.equal(plan.root.cost, 1000);
});

test("buying the finished item needs a listing at the last TSM sync, while its materials keep their usual price", function finishedItemNeedsListing() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(500), [ARMOR]: auction(1000) } });
  let plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.readyMadeCost, null);
  assert.equal(plan.root.auctionTotal, null);
  assert.equal(plan.root.mode, "craft");
  assert.equal(plan.root.cost, 4 * 500 + 2 * 10);
  crafting.list.overrides = { [ARMOR]: "ah" };
  plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.missingPrice, true);
});

test("the ready-made price covers only what your own stock doesn't, like the plan", function readyMadeForTheRest() {
  setUp({
    entries: [{ itemId: POTION, quantity: 20 }],
    recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]] }],
    prices: { [LEATHER]: auction(250), [POTION]: listed(400) },
    inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [POTION]: 10 } })])
  });
  const plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.ownUsed, 10);
  assert.equal(plan.root.cost, 10 * 250);
  assert.equal(plan.readyMadeCost, 10 * 400);
});

test("never buys a bind-on-pickup item from the auction house", function neverBuysBindOnPickup() {
  setUp({ bindOnPickup: true, entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(500), [ARMOR]: auction(1000) } });
  const plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.mode, "craft");
  assert.equal(plan.readyMadeCost, null);
});

test("uses materials you own first and buys only the rest", function usesOwnedFirst() {
  setUp({
    entries: [{ itemId: ARMOR, quantity: 1 }],
    prices: { [LEATHER]: auction(50) },
    inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3 } })])
  });
  const leather = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.equal(leather.mode, "own");
  assert.equal(leather.ownUsed, 3);
  assert.equal(leather.buyQuantity, 1);
  assert.equal(leather.cost, 50);
  assert.deepEqual(leather.taken, [{ character: "Alt", place: "bags", count: 3 }]);
});

test("buys a material a vendor sells without limit from the vendor, even when the auction house is cheaper", function vendorWithoutLimit() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(1000), [THREAD]: auction(1) } });
  const thread = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[1];
  assert.equal(thread.buyOffer?.where, "vendor");
  assert.equal(thread.cost, 2 * 10);
});

test("takes materials from the crafter's own bags before another character's", function crafterBagsFirst() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 10 } }), inventoryCharacter("Test Hero", { bags: { [LEATHER]: 3 } })]) });
  const leather = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.deepEqual(leather.taken.map(function taker(entry) { return [entry.character, entry.count]; }), [["Test Hero", 3], ["Alt", 1]]);
});

test("a bind-on-pickup material counts only in the crafter's own bags, since an alt can't mail it", function bindOnPickupStaysPut() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 10 } }), inventoryCharacter("Test Hero", { bags: { [LEATHER]: 1 } })]) });
  window.FOREVER_CRAFTING_ITEMS[LEATHER].bindOnPickup = true;
  const leather = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.deepEqual(leather.taken.map(function taker(entry) { return [entry.character, entry.count]; }), [["Test Hero", 1]]);
});

test("takes a material from the one character that has enough, so only one of them mails it", function oneCharacterMails() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3 } }), inventoryCharacter("Big", { bags: { [LEATHER]: 6 } })]) });
  const leather = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.deepEqual(leather.taken.map(function taker(entry) { return [entry.character, entry.count]; }), [["Big", 4]]);
});

test("ignores inventory from another ruleset or faction", function ignoresOtherSide() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { faction: "Alliance", bags: { [LEATHER]: 10 } })]) });
  crafting.list.scope = "Normal|Horde";
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0].ownUsed, 0);
});

test("a chosen mode wins, and craft falls back when there is no recipe", function chosenModeWins() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: listed(5000), [THREAD]: auction(5) }, overrides: { [ARMOR]: "ah", [THREAD]: "craft" } });
  let plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.mode, "ah");
  assert.equal(plan.root.cost, 5000);
  crafting.list.overrides = { [THREAD]: "craft" };
  plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.children[1].mode, "buy");
});

test("a recipe cycle doesn't loop forever", function recipeCycle() {
  setUp({
    entries: [{ itemId: POTION, quantity: 1 }],
    recipes: [
      { id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]] },
      { id: 3, profession: "Alchemy", itemId: LEATHER, quantity: 1, reagents: [[POTION, 1]] }
    ]
  });
  const plan = planList(crafting.list, "Test Hero", currentSupply())[0];
  assert.equal(plan.root.mode, "craft");
  assert.equal(plan.root.missingPrice, true);
});

test("a price worked out at the top of a recipe cycle doesn't make a deeper step craft what it can't", function cycleTopPrice() {
  setUp({
    entries: [{ itemId: LEATHER, quantity: 1 }],
    prices: { [LEATHER]: auction(1000), [POTION]: auction(100) },
    recipes: [
      { id: 2, profession: "Alchemy", itemId: POTION, quantity: 2, reagents: [[LEATHER, 1]] },
      { id: 3, profession: "Alchemy", itemId: LEATHER, quantity: 1, reagents: [[POTION, 1]] }
    ]
  });
  const leather = planList(crafting.list, "Test Hero", currentSupply())[0].root;
  assert.equal(leather.mode, "craft");
  assert.equal(leather.cost, 100);
  assert.equal(leather.children[0].buyQuantity, 1);
});

test("a craft whose part comes in batches is priced as the plan gets that part, so Craft isn't picked when buying costs less", function nestedBatchPrice() {
  const recipes: Recipe[] = [
    { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[POTION, 1]] },
    { id: 2, profession: "Leatherworking", itemId: POTION, quantity: 5, reagents: [[LEATHER, 1]] }
  ];
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [POTION]: auction(12), [ARMOR]: listed(11) }, recipes: recipes });
  const armor = planList(crafting.list, "Test Hero", currentSupply())[0].root;
  assert.equal(armor.craftTotal, 12, "one part is bought at 12, since a batch of five costs 50");
  assert.equal(armor.recommended, "buy");
  assert.equal(armor.cost, 11);
  setUp({ entries: [{ itemId: ARMOR, quantity: 5 }], prices: { [LEATHER]: auction(50), [POTION]: auction(12), [ARMOR]: listed(11) }, recipes: recipes });
  const five = planList(crafting.list, "Test Hero", currentSupply())[0].root;
  assert.equal(five.craftTotal, 50, "five parts are one batch");
  assert.equal(five.recommended, "craft");
  assert.equal(five.cost, 50);
});

test("totals add up shopping, what to take from alts and the professions", function totalsAddUp() {
  const state = setUp({
    entries: [{ itemId: ARMOR, quantity: 2 }],
    prices: { [LEATHER]: auction(50) },
    inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 5 } })])
  });
  const totals = aggregatePlans(planList(crafting.list, "Test Hero", currentSupply()));
  assert.deepEqual(totals.professions, ["Leatherworking"]);
  assert.deepEqual(totals.taking, [{ character: "Alt", itemId: LEATHER, places: { bags: 5 }, count: 5, recipient: "" }]);
  const shopping = totals.shopping.map(function lineOf(line) { return [line.itemId, line.quantity, line.cost]; });
  assert.deepEqual(shopping, [[LEATHER, 3, 150], [THREAD, 4, 40]]);
  assert.equal(totals.total, 190);
  assert.equal(totals.missing, false);
  assert.equal(state.inventory?.characters.Alt?.bags[LEATHER], 5);
});

test("changing the Bartering rank updates the plan without a manual redraw", async function barteringUpdatesPlan() {
  const { computed } = await import("vue");
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(5000) } });
  const total = computed(function planTotal() {
    return aggregatePlans(planList(crafting.list, "Test Hero", currentSupply())).total;
  });
  assert.equal(total.value, 4 * 50 + 2 * 10);
  state.snapshots["test-hero"] = Object.assign({}, state.snapshots["test-hero"], { perks: { Bartering: 2 } });
  assert.equal(total.value, 4 * 50 + 2 * 9);
});

test("the crafting list starts empty unless Craft all sends items, whatever the selected character has picked", function listStartsEmpty() {
  const state = setUp({ entries: [] });
  const character = state.settings.characters[0];
  assert.ok(character);
  togglePick("HEAD", { id: ARMOR, name: "Leather Armor", quality: "UNCOMMON", slot: "HEAD", itemSubclass: "Leather", stats: {}, effects: [] });
  assert.equal(Object.keys(characterPlan(character)).length, 1);
  Object.defineProperty(window, "location", { value: { hash: "", pathname: "/crafting.html" }, configurable: true });
  addFromLocationHash();
  assert.deepEqual(crafting.list.entries, []);
  Reflect.deleteProperty(window, "location");
});

test("Craft all says how many items it loaded, one item in the singular", function craftAllSingular() {
  assert.equal(loadedItemsText(1), "Loaded 1 item from your gear plan.");
  assert.equal(loadedItemsText(3), "Loaded 3 items from your gear plan.");
});

test("in list order the first craft takes your materials; switched off, each craft can use all of them", function listOrderShares() {
  const inventory = inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 4 } })]);
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(5000) }, inventory: inventory });
  crafting.list.entries = [{ itemId: ARMOR, quantity: 1 }, { itemId: 5001, quantity: 1 }];
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.concat([{ id: 9, profession: "Leatherworking", itemId: 5001, quantity: 1, reagents: [[LEATHER, 4]] }]);
  let plans = planList(crafting.list, "Test Hero", currentSupply());
  assert.equal(plans[0].root.children[0].ownUsed, 4);
  assert.equal(plans[1].root.children[0].ownUsed, 0);
  crafting.list.sharesMaterials = false;
  plans = planList(crafting.list, "Test Hero", currentSupply());
  assert.equal(plans[0].root.children[0].ownUsed, 4);
  assert.equal(plans[1].root.children[0].ownUsed, 4);
  const totals = aggregatePlans(planListForTotals(crafting.list, plans, "Test Hero", currentSupply()));
  assert.deepEqual(totals.taking.map(function takenOf(line) { return [line.character, line.itemId, line.count]; }), [["Alt", LEATHER, 4]], "the totals count your materials once");
  assert.deepEqual(totals.shopping.filter(function isLeather(line) { return line.itemId === LEATHER; }).map(function boughtOf(line) { return line.quantity; }), [4]);
});

function setUpTwoCraftsSharingLeather(): void {
  const inventory = inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 6 } })]);
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: 5001, quantity: 1 }, { itemId: LEATHER, quantity: 2 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(5000) }, inventory: inventory });
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.concat([{ id: 9, profession: "Leatherworking", itemId: 5001, quantity: 1, reagents: [[LEATHER, 4]] }]);
}

function plannedItemIds(): number[] {
  return plannedList().map(function itemIdOf(plan) {
    return plan.entry.itemId;
  });
}

test("moving a craft up the list swaps it with the one above, and it takes your materials first", function swapMovesCraft() {
  setUpTwoCraftsSharingLeather();
  assert.equal(plannedList()[0].root.children[0].ownUsed, 4);
  swapEntries(1, 0);
  assert.deepEqual(plannedItemIds(), [5001, ARMOR, LEATHER]);
  const plans = plannedList();
  assert.equal(plans[0].root.children[0].ownUsed, 4);
  assert.equal(plans[1].root.children[0].ownUsed, 0);
});

test("removing a craft drops it from the list, and the next craft gets the materials it had", function removeDropsCraft() {
  setUpTwoCraftsSharingLeather();
  removeEntry(0);
  assert.deepEqual(plannedItemIds(), [5001, LEATHER]);
  assert.equal(plannedList()[0].root.children[0].ownUsed, 4);
});

test("an item no recipe makes is planned without a recipe, apart from the crafts", function noRecipeNoCraft() {
  setUpTwoCraftsSharingLeather();
  const withRecipe = plannedList().map(function hasRecipe(plan) {
    return plan.root.recipe !== null;
  });
  assert.deepEqual(withRecipe, [true, true, false]);
});

test("buys a few of something whose recipe makes more than is needed, when the whole batch costs more", function buysAFew() {
  const options: Pick<SetUpOptions, "recipes" | "prices"> = { recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 5, reagents: [[LEATHER, 1]] }], prices: { [LEATHER]: auction(300), [POTION]: listed(100) } };
  setUp(Object.assign({ entries: [{ itemId: POTION, quantity: 1 }] }, options));
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.mode, "buy");
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.cost, 100);
  setUp(Object.assign({ entries: [{ itemId: POTION, quantity: 4 }] }, options));
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.mode, "craft");
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.cost, 300);
});

test("crafting something whose recipe makes more than is needed is priced as the whole batch, as pressing Craft costs", function craftPriceIsWholeBatch() {
  setUp({ entries: [{ itemId: POTION, quantity: 1 }], recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 5, reagents: [[LEATHER, 1]] }], prices: { [LEATHER]: auction(300), [POTION]: listed(100) } });
  const bought = planList(crafting.list, "Test Hero", currentSupply())[0].root;
  assert.deepEqual([bought.mode, bought.craftTotal], ["buy", 300]);
  crafting.list.overrides = { [POTION]: "craft" };
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.cost, 300);
});

function noOtherCrafter(): string | null {
  return null;
}

function heldLeatherValue(itemId: number): number {
  if (itemId === LEATHER) {
    return 280;
  }
  return 0;
}

test("a material you hold never makes a plan craft a whole batch to save buying a few", function heldMaterialKeepsWholeBatchRule() {
  setUp({ entries: [], recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 5, reagents: [[LEATHER, 1]] }], prices: { [LEATHER]: auction(300), [POTION]: auction(100) }, inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LEATHER]: 1 } })]) });
  const supply = currentSupply();
  const options = { crafterName: "Test Hero", crafters: noOtherCrafter, restChoices: {}, ignoredCharacters: [], stockValue: heldLeatherValue };
  const root = planEntries([{ itemId: POTION, quantity: 1 }], createStockPool("Test Hero", [], supply), {}, options, supply)[0].root;
  assert.deepEqual([root.craftCount, root.buyQuantity, root.cost, root.craftTotal], [0, 1, 100, 280]);
});

test("a material you hold never makes a plan craft a whole batch for the few your bags don't cover", function heldMaterialCountsOnlyTheRest() {
  setUp({ entries: [], recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 5, reagents: [[LEATHER, 1]] }], prices: { [LEATHER]: auction(300), [POTION]: auction(100) }, inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LEATHER]: 2, [POTION]: 5 } })]) });
  const supply = currentSupply();
  const options = { crafterName: "Test Hero", crafters: noOtherCrafter, restChoices: {}, ignoredCharacters: [], stockValue: heldLeatherValue };
  const root = planEntries([{ itemId: POTION, quantity: 6 }], createStockPool("Test Hero", [], supply), {}, options, supply)[0].root;
  assert.deepEqual([root.ownUsed, root.craftCount, root.buyQuantity, root.cost], [5, 0, 1, 100]);
});

function cheapHeldLeatherValue(itemId: number): number {
  if (itemId === LEATHER) {
    return 50;
  }
  return 0;
}

test("materials you hold are crafted into the few your bags don't cover when that beats buying those", function craftsTheRestFromHeldMaterials() {
  setUp({ entries: [], recipes: [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]] }], prices: { [LEATHER]: auction(300), [POTION]: auction(100) }, inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LEATHER]: 5, [POTION]: 15 } })]) });
  const supply = currentSupply();
  const options = { crafterName: "Test Hero", crafters: noOtherCrafter, restChoices: {}, ignoredCharacters: [], stockValue: cheapHeldLeatherValue };
  const root = planEntries([{ itemId: POTION, quantity: 20 }], createStockPool("Test Hero", [], supply), {}, options, supply)[0].root;
  assert.deepEqual([root.ownUsed, root.craftCount, root.buyQuantity, root.cost], [15, 5, 0, 0]);
  assert.equal(restTotal(root, "craft"), 250);
});

test("market costs follow new auction prices without clearing anything", function marketCostsFollow() {
  const state = setUp({ entries: [], prices: { [LEATHER]: auction(100) } });
  assert.equal(marketCost(LEATHER, currentSupply()), 100);
  state.tsm = tsmPrices({ prices: { [LEATHER]: auction(300) } });
  assert.equal(marketCost(LEATHER, currentSupply()), 300);
});

test("a craft is followed six recipes deep and no deeper", function stopsAtDepth() {
  function chainOf(length: number): Recipe[] {
    return Array.from(Array(length).keys()).map(function link(index): Recipe {
      return { id: index + 1, profession: "Tailoring", itemId: 7000 + index, quantity: 1, reagents: [[7001 + index, 1]] };
    });
  }
  setUp({ entries: [], recipes: chainOf(6), prices: { 7006: auction(10) } });
  assert.equal(cheapestRecipeFor(7000, currentSupply())?.id, 1);
  setUp({ entries: [], recipes: chainOf(7), prices: { 7007: auction(10) } });
  assert.equal(cheapestRecipeFor(7000, currentSupply()), null);
});

test("the cheapest recipe follows new auction prices", function cheapestRecipeFollows() {
  const recipes: Recipe[] = [
    { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4]] },
    { id: 2, profession: "Tailoring", itemId: ARMOR, quantity: 1, reagents: [[POTION, 1]] }
  ];
  const state = setUp({ entries: [], recipes: recipes, prices: { [LEATHER]: auction(10), [POTION]: auction(100) } });
  assert.equal(cheapestRecipeFor(ARMOR, currentSupply())?.id, 1);
  assert.equal(cheapestRecipeFor(ARMOR, currentSupply())?.id, 1);
  state.tsm = tsmPrices({ prices: { [LEATHER]: auction(50), [POTION]: auction(100) } });
  assert.equal(cheapestRecipeFor(ARMOR, currentSupply())?.id, 2);
  assert.equal(cheapestRecipeFor(LEATHER, currentSupply()), null);
});

const DAILY_TRANSMUTE: Recipe = { id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]], cooldown: 82800 };
const ARMOR_FROM_POTIONS: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[POTION, 3]] };

test("a material whose recipe has a cooldown is bought though crafting it is cheaper, and its Craft button keeps its price and works", function buysInsteadOfWaiting() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [ARMOR_FROM_POTIONS, DAILY_TRANSMUTE], prices: { [LEATHER]: auction(10), [POTION]: auction(100) } });
  const bought = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.deepEqual([bought.recommended, bought.buyQuantity, bought.cost, restTotal(bought, "craft")], ["buy", 3, 300, 30]);
  crafting.list.overrides = { [POTION]: "craft" };
  const crafted = planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0];
  assert.deepEqual([crafted.craftCount, crafted.cost], [3, 30]);
});

test("a recipe with a cooldown is still used for a material nothing sells, and for an item you add yourself", function waitsWhenItMust() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [ARMOR_FROM_POTIONS, DAILY_TRANSMUTE], prices: { [LEATHER]: auction(10) } });
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.children[0].craftCount, 3);
  setUp({ entries: [{ itemId: POTION, quantity: 1 }], recipes: [DAILY_TRANSMUTE], prices: { [LEATHER]: auction(10), [POTION]: listed(100) } });
  assert.equal(planList(crafting.list, "Test Hero", currentSupply())[0].root.mode, "craft");
});

test("a recipe without a cooldown is preferred over a cheaper one with it", function prefersRecipeWithoutCooldown() {
  const smelt: Recipe = { id: 3, profession: "Mining", itemId: POTION, quantity: 1, reagents: [[THREAD, 1]] };
  setUp({ entries: [], recipes: [smelt, DAILY_TRANSMUTE], prices: { [LEATHER]: auction(1), [POTION]: auction(100) } });
  assert.equal(cheapestRecipeFor(POTION, currentSupply())?.id, 3);
  assert.equal(marketCost(POTION, currentSupply()), 10);
});

test("market costs follow whether crafts with a cooldown count", function marketCostsFollowCooldowns() {
  setUp({ entries: [], recipes: [DAILY_TRANSMUTE], prices: { [LEATHER]: auction(10), [POTION]: auction(100) } });
  assert.equal(marketCost(POTION, currentSupply()), 100);
  assert.equal(marketCost(POTION, planSupply({ usesCooldowns: true })), 10);
  assert.equal(marketCost(POTION, currentSupply()), 100);
});

test("the item search lists nothing under 2 letters, then names that start with the text, then words, then the rest", function itemSearch() {
  setUp({ entries: [], recipes: [
    { id: 1, profession: "Tailoring", itemId: 7001, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 2, profession: "Tailoring", itemId: 7002, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 3, profession: "Alchemy", itemId: 7003, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 4, profession: "Leatherworking", itemId: 7004, quantity: 1, reagents: [[LEATHER, 1]] }
  ] });
  Object.assign(window.FOREVER_CRAFTING_ITEMS, {
    7001: { name: "Black Mageweave Vest", quality: "UNCOMMON", icon: 1 },
    7002: { name: "Gloves of the Black Swamp", quality: "RARE", icon: 2 },
    7003: { name: "Elixir of Blackness", quality: "COMMON", icon: 3 },
    7004: { name: "Blacksmith Apron", quality: "UNCOMMON", icon: 4 }
  });
  assert.deepEqual(searchSuggestions("b"), []);
  const found = searchSuggestions(" bla");
  assert.deepEqual(found.map(function nameOf(entry) { return entry.name; }), ["Black Mageweave Vest", "Blacksmith Apron", "Elixir of Blackness", "Gloves of the Black Swamp"]);
  assert.deepEqual([found[3].before, found[3].match, found[3].after], ["Gloves of the ", "Bla", "ck Swamp"]);
  assert.equal(found[0].professions, "Tailoring");
  assert.equal(found[3].qualityClass, "quality-rare");
});

test("an item on the crafting page shows its stats once the gear data is loaded, and what is known otherwise", function craftingTooltip() {
  setUp({ entries: [] });
  window.FOREVER_RECIPE_LEVELS = { 1: [235, 250, 260, 270] };
  const items = window.FOREVER_ITEMS;
  itemData.state = "loading";
  assert.deepEqual(craftedItemTooltip(ARMOR).lines.map(function textOf(line) { return line.text; }), ["Loading its stats…", "Leatherworking 235"]);
  window.FOREVER_ITEMS = [{ id: ARMOR, name: "Leather Armor", quality: "UNCOMMON", slot: "CHEST", itemSubclass: "Leather", binding: "ON_EQUIP", armor: 98, stats: { AGILITY: 14 }, effects: ["Equip: Increases your chance to dodge by 1%."], requiredLevel: 47 }];
  itemData.state = "ready";
  const gear = craftedItemTooltip(ARMOR);
  assert.equal(gear.title, "Leather Armor");
  assert.equal(gear.subtitle, "Chest · Leather");
  assert.deepEqual(gear.lines.map(function textOf(line) { return line.text; }), ["Binds when equipped", "98 Armor", "+14 Agility", "Equip: Increases your chance to dodge by 1%.", "Requires level 47", "Leatherworking 235"]);
  window.FOREVER_CRAFT_PRODUCTS = { [POTION]: [5000, 1, 10, ""] };
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.concat([{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]] }]);
  window.FOREVER_RECIPE_LEVELS[2] = [1, 10, 20, 30];
  assert.deepEqual(craftedItemTooltip(POTION).lines.map(function textOf(line) { return line.text; }), ["Sells to a vendor for 50s", "Alchemy 1"]);
  window.FOREVER_ITEMS = items;
  window.FOREVER_CRAFT_PRODUCTS = undefined;
  window.FOREVER_RECIPE_LEVELS = {};
  itemData.state = "idle";
});

test("the tool pages read Questie for patterns too, even ones Battle.net hides", function patternItemIds() {
  setUp({ entries: [], recipes: [{ id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4]], teachingItemId: 5577 }] });
  assert.deepEqual(craftingAndPatternItemIds().sort(), [LEATHER, THREAD, ARMOR, POTION, 5577].sort());
});

test("a recipe says which of your characters knows it, or what learning it costs and where", function recipeKnownBy() {
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) } });
  window.FOREVER_RECIPE_LEVELS = { 1: [235, 250, 260, 270] };
  window.FOREVER_TRAINING_COSTS = { recipes: { 1: 5000 }, ranks: {} };
  let plans = planList(crafting.list, "Test Hero", currentSupply());
  let requirement = planRequirements(plans[0]).recipes[0];
  assert.equal(requirement.knownBy, "");
  assert.equal(requirement.learnCost, 5000);
  assert.equal(requirement.source?.text, "Learned from a Leatherworking trainer.");
  assert.equal(recipesToLearnCost(plans.concat(plans)), 5000);
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, notFromTrainers: [1] };
  requirement = planRequirements(plans[0]).recipes[0];
  assert.equal(requirement.learnCost, null);
  assert.equal(requirement.source?.text, "No trainer teaches it, and no pattern for it is known.");
  state.snapshots["test-hero"].professions = [{ name: "Leatherworking", skillPoints: 240, recipeIds: [1] }];
  plans = planList(crafting.list, "Test Hero", currentSupply());
  requirement = planRequirements(plans[0]).recipes[0];
  assert.equal(requirement.knownBy, "Test Hero knows this recipe");
  assert.equal(requirement.learnCost, null);
  assert.equal(requirement.source, null);
  assert.equal(recipesToLearnCost(plans), 0);
  assert.equal(knownByText(["Mira Stonebrook", "Pell"]), "Mira Stonebrook and Pell know this recipe");
  assert.equal(knownByText(["One", "Two", "Three"]), "One, Two and Three know this recipe");
  window.FOREVER_RECIPE_LEVELS = {};
  window.FOREVER_TRAINING_COSTS = undefined;
});

test("the crafting page asks for the WoW folder, or for a login with the addon when the folder has no saved bags", function inventoryHintText() {
  const { state } = resetPlanner();
  state.wowFolderConnected = false;
  assert.equal(inventoryHint(), "Connect your WoW folder to use what your characters have.");
  state.folderNeedsPermission = true;
  assert.equal(inventoryHint(), "", "Chrome's Allow notice says what to do");
  state.folderNeedsPermission = false;
  state.wowFolderConnected = true;
  assert.equal(inventoryHint(), "No character has saved their bags yet. Log in with the Upgradinator addon, then /reload in game.");
  state.inventory = inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 1 } })]);
  assert.equal(inventoryHint(), "");
  state.wowFolderConnected = false;
});

test("items that need no crafting take your materials first, as the page lists them first", function readyMadePlannedFirst() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 2 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(5000) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 4 } })]) });
  const plans = planList(crafting.list, "Test Hero", currentSupply());
  assert.deepEqual(plans.map(function itemIdOf(plan) { return plan.entry.itemId; }), [ARMOR, LEATHER]);
  assert.equal(plans[1].root.ownUsed, 2);
  assert.equal(plans[1].root.buyQuantity, 0);
  assert.equal(plans[0].root.children[0].ownUsed, 2);
  assert.equal(plans[0].root.children[0].buyQuantity, 2);
});

test("items that need no crafting come first, and only crafts move up and down, among themselves", function groupsReadyMadeFirst() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 2 }, { itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: auction(5000) } });
  const groups = craftingGroups(planList(crafting.list, "Test Hero", currentSupply()));
  assert.deepEqual(groups.readyMade.map(function placeOf(row) { return [row.index, row.plan.entry.itemId, row.moveUp, row.moveDown]; }), [[1, LEATHER, null, null]]);
  assert.deepEqual(groups.toCraft.map(function placeOf(row) { return [row.index, row.plan.entry.itemId, row.moveUp, row.moveDown]; }), [[0, ARMOR, null, 2], [2, ARMOR, 0, null]]);
  assert.deepEqual(groups.toCraft.map(function keyOf(row) { return row.key; }), ["0:" + ARMOR, "2:" + ARMOR]);
});

test("items that can't be had yet are left out of the search, the list and the recipes plans use", function laterItemsLeftOut() {
  const laterReagent = 7100;
  setUp({ entries: [], recipes: [
    { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2]] },
    { id: 2, profession: "Leatherworking", itemId: 5001, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 3, profession: "Leatherworking", itemId: 5002, quantity: 1, reagents: [[laterReagent, 1]] },
    { id: 4, profession: "Leatherworking", itemId: 5003, quantity: 1, reagents: [[ARMOR, 1]] },
    { id: 5, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[5001, 1]] }
  ] });
  Object.assign(window.FOREVER_CRAFTING_ITEMS, {
    5001: { name: "Leather Kit", quality: "COMMON", icon: 1 },
    5002: { name: "Leather Charm", quality: "COMMON", icon: 1 },
    5003: { name: "Leather Wrap", quality: "COMMON", icon: 1 }
  });
  window.FOREVER_RECIPE_LEVELS = { 1: [1, 10, 20, 30], 2: [1, 10, 20, 30], 3: [1, 10, 20, 30], 4: [1, 10, 20, 30], 5: [1, 10, 20, 30] };
  window.FOREVER_LATER_ITEMS = [laterReagent];
  window.FOREVER_ITEM_SCAN = { gameVersion: "1.60.1", gameBuild: "1", scannedAt: "2026-12-18", notInGame: [5001] };
  assert.deepEqual(searchSuggestions("leather").map(function nameOf(entry) { return entry.name; }), ["Leather Armor", "Leather Wrap"]);
  assert.deepEqual(Array.from(recipesByItem().keys()).sort(), [ARMOR, 5003]);
  assert.deepEqual(professionRecipes("Leatherworking").map(function idOf(recipe) { return recipe.id; }), [1, 4]);
  window.FOREVER_LATER_ITEMS = [ARMOR];
  assert.deepEqual(searchSuggestions("leather").map(function nameOf(entry) { return entry.name; }), ["Leather Charm"]);
  assert.deepEqual(professionRecipes("Leatherworking").map(function idOf(recipe) { return recipe.id; }), [3]);
  window.FOREVER_RECIPE_LEVELS = {};
});

test("the recipe index follows new recipes", function recipeIndexFollows() {
  setUp({ entries: [] });
  assert.deepEqual(Array.from(recipesByItem().keys()), [ARMOR]);
  window.FOREVER_RECIPES = [{ id: 2, profession: "Alchemy", itemId: POTION, quantity: 1, reagents: [[LEATHER, 1]] }];
  assert.deepEqual(Array.from(recipesByItem().keys()), [POTION]);
});

test("market costs follow new vendor prices and vendor stock limits", function marketCostsFollowVendors() {
  setUp({ entries: [], prices: { [THREAD]: auction(50) } });
  assert.equal(marketCost(THREAD, currentSupply()), 10);
  window.FOREVER_VENDOR_LIMITS = { [THREAD]: { H: 5 } };
  assert.equal(marketCost(THREAD, currentSupply()), 50);
  window.FOREVER_VENDOR_LIMITS = {};
  window.FOREVER_CRAFTING_ITEMS = Object.assign({}, window.FOREVER_CRAFTING_ITEMS, { [THREAD]: { name: "Coarse Thread", quality: "COMMON", icon: 2, vendorPrice: 20 } });
  assert.equal(marketCost(THREAD, currentSupply()), 20);
});
