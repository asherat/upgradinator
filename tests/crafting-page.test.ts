import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import type { HTMLElement as PageElement } from "happy-dom";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { aggregatePlans, defaultCraftingList } from "../web/src/crafting-plan.ts";
import type { CraftingEntry, Inventory, Plan, PlanNode, Recipe } from "../web/src/crafting-plan.ts";
import { STORAGE_KEYS } from "../web/src/state.ts";
import type { PlannerState } from "../web/src/state.ts";
import { crafting, loadCraftingList, saveCraftingList } from "../web/src/ui/crafting-settings.ts";
import { ICON_PATHS } from "../web/src/ui/icons.ts";
import type { MaterialChoice } from "../web/src/ui/material-choice.ts";
import { classIconUrl } from "../web/src/prices.ts";
import { addByName, addFromLocationHash, addItem, changeQuantity, chooseMode, crafterRow, craftingGroups, craftingPageView, includeCharacter, inventoryRows, materialModeChoices, modeChoices, nodeExplanation, planRequirements, plannedList, searchSuggestions, shareMaterials, useInventory } from "../web/src/ui/crafting-page.ts";

const LEATHER = 2318;
const THREAD = 2320;
const CORE_LEATHER = 7082;
const ARMOR = 5000;
const KIT = 5001;
const BELT = 5002;
const LEATHER_ARMOR: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2]] };

interface SetUpOptions {
  entries: CraftingEntry[];
  recipes?: Recipe[];
  prices?: Record<string, Record<string, number>>;
  inventory?: Inventory | null;
}

function setUp(options: SetUpOptions): PlannerState {
  const { snapshot, state } = resetPlanner();
  snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = {
    [LEATHER]: { name: "Light Leather", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [THREAD]: { name: "Coarse Thread", quality: "COMMON", icon: 2, vendorPrice: 10 },
    [CORE_LEATHER]: { name: "Core Leather", quality: "UNCOMMON", icon: 3, vendorPrice: 0, bindOnPickup: true },
    [ARMOR]: { name: "Leather Armor", quality: "UNCOMMON", icon: 4, vendorPrice: 0 },
    [KIT]: { name: "Light Armor Kit", quality: "COMMON", icon: 5, vendorPrice: 0 },
    [BELT]: { name: "Molten Belt", quality: "EPIC", icon: 6, vendorPrice: 0, bindOnPickup: true }
  };
  window.FOREVER_RECIPES = options.recipes || [LEATHER_ARMOR];
  window.FOREVER_TRAINING_COSTS = undefined;
  window.FOREVER_RECIPE_LEVELS = {};
  state.questie = questieDetails({ items: { [THREAD]: questieItem([{ type: "vendor", npc: "Supplier" }]) } });
  state.tsm = tsmPrices({ prices: options.prices || {} });
  state.inventory = options.inventory || null;
  crafting.list = Object.assign(defaultCraftingList(), { entries: options.entries });
  localStorage.removeItem(STORAGE_KEYS.crafting);
  return state;
}

function savedCraftingList(): Record<string, unknown> {
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.crafting) || "null");
}

function summaryOf(choice: MaterialChoice): (string | number | boolean)[] {
  return [choice.label, choice.pressed, choice.showsMoney, choice.copper, choice.text];
}

function choiceSummary(node: PlanNode): (string | number | boolean)[][] {
  return modeChoices(node).map(summaryOf);
}

function materialSummary(node: PlanNode): (string | number | boolean)[][] {
  return materialModeChoices(node).map(summaryOf);
}

function withStatusLine(run: (statusLine: PageElement, page: Window) => void, url?: string): void {
  const page = new Window({ url: url || "https://planner.test/crafting.html" });
  const statusLine = page.document.createElement("div");
  statusLine.id = "status-line";
  page.document.body.append(statusLine);
  Object.assign(globalThis, { document: page.document, history: page.history });
  Object.defineProperty(window, "location", { value: page.location, configurable: true });
  try {
    run(statusLine, page);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "history");
    Reflect.deleteProperty(window, "location");
  }
}

test("the craft offers the ways to get it, and each material the ways to get what your characters don't have, with the one the plan uses pressed and what each costs", function modeChoiceButtons() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [THREAD]: auction(5), [ARMOR]: listed(1000) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3 } })]) });
  const root = plannedList()[0].root;
  assert.deepEqual(modeChoices(root), [
    { mode: "ah", label: "AH ", iconPath: ICON_PATHS.auction, pressed: false, classes: "mode-button", showsMoney: true, copper: 1000, text: "" },
    { mode: "craft", label: "Craft ", iconPath: ICON_PATHS.craft, pressed: true, classes: "mode-button mode-button-recommended", showsMoney: true, copper: 220, text: "" }
  ]);
  const [leather, thread] = root.children;
  assert.deepEqual(materialModeChoices(leather).map(function modeOf(choice) { return [choice.mode, choice.iconPath]; }), [["ah", ICON_PATHS.auction]]);
  assert.deepEqual(materialSummary(leather), [["AH ", true, true, 50, ""]], "your 3 are used first, so AH prices the 1 still needed");
  assert.deepEqual(materialSummary(thread), [["Vendor ", true, true, 20, ""], ["AH ", false, true, 10, ""]]);
});

test("a material's AH, Vendor or Craft decides only what your characters don't have, priced by whole batches", function materialPickDecidesRest() {
  const kitRecipe: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 5, reagents: [[LEATHER, 1]] };
  const armorWithKits: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [KIT, 6]] };
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [armorWithKits, kitRecipe], prices: { [LEATHER]: auction(50), [KIT]: auction(40) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3, [KIT]: 2 } })]) });
  let [leather, kit] = plannedList()[0].root.children;
  assert.equal(nodeExplanation(kit), "use 2 you have · craft 1× (makes 5 each) · 1 left over");
  assert.deepEqual(materialSummary(kit), [["AH ", false, true, 160, ""], ["Craft ", true, true, 50, ""]], "one batch makes the 4 still needed");
  chooseMode(KIT, "ah");
  chooseMode(LEATHER, "ah");
  [leather, kit] = plannedList()[0].root.children;
  assert.deepEqual([nodeExplanation(kit), kit.cost], ["use 2 you have · buy 4 from the auction house", 160]);
  assert.deepEqual([nodeExplanation(leather), leather.cost], ["use 3 you have · buy 1 from the auction house", 50]);
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [armorWithKits, kitRecipe], prices: { [LEATHER]: auction(50), [KIT]: auction(40) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 4 } })]) });
  assert.deepEqual(materialModeChoices(plannedList()[0].root.children[0]), [], "nothing to choose when your characters have them all");
});

test("a material's Craft button prices the rest with whole batches of its parts too", function craftPricesRestWithPartBatches() {
  const recipes: Recipe[] = [
    { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[KIT, 1]] },
    { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 1, reagents: [[THREAD, 1]] },
    { id: 3, profession: "Leatherworking", itemId: THREAD, quantity: 10, reagents: [[LEATHER, 1]] }
  ];
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 10 }], recipes: recipes, prices: { [LEATHER]: auction(100), [KIT]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [KIT]: 9 } })]) });
  state.questie = questieDetails({ items: {} });
  assert.deepEqual(materialSummary(plannedList()[0].root.children[0]), [["AH ", true, true, 50, ""], ["Craft ", false, true, 100, ""]], "the 1 still needed takes a batch of 10 parts");
  chooseMode(KIT, "craft");
  assert.equal(plannedList()[0].root.children[0].cost, 100);
});

test("the planner's own pick keeps its outline after you choose another way", function plannersPickOutlined() {
  const kitRecipe: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 5, reagents: [[LEATHER, 1]] };
  const armorWithKit: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2], [KIT, 1]] };
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [armorWithKit, kitRecipe], prices: { [LEATHER]: auction(50), [THREAD]: auction(5), [KIT]: auction(40) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3 } })]) });
  function outlined(node: PlanNode): string[] {
    return materialModeChoices(node).filter(function isOutlined(choice) { return choice.classes.indexOf("mode-button-recommended") !== -1; }).map(function modeOf(choice) { return choice.mode; });
  }
  const [leather, thread, kit] = plannedList()[0].root.children;
  assert.deepEqual(outlined(leather), ["ah"]);
  assert.deepEqual(outlined(thread), ["vendor"]);
  assert.deepEqual([kit.mode, outlined(kit)], ["buy", ["ah"]]);
  chooseMode(THREAD, "ah");
  chooseMode(KIT, "craft");
  const [, chosenThread, chosenKit] = plannedList()[0].root.children;
  assert.deepEqual(materialSummary(chosenThread).map(function pressedOf(choice) { return choice[1]; }), [false, true]);
  assert.deepEqual(outlined(chosenThread), ["vendor"]);
  assert.deepEqual([chosenKit.craftCount, outlined(chosenKit)], [1, ["ah"]]);
});

test("a material bought on the auction house has AH pressed, and a craft without prices shows a question mark", function auctionPressedAndUnknownCraft() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [ARMOR]: listed(1000) } });
  let root = plannedList()[0].root;
  assert.deepEqual(choiceSummary(root), [["AH ", true, true, 1000, ""], ["Craft ", false, false, 0, "?"]]);
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) } });
  root = plannedList()[0].root;
  assert.deepEqual(materialSummary(root.children[0]), [["AH ", true, true, 200, ""]]);
});

test("a material's line says what you use, craft and buy, and where", function nodeExplanations() {
  const kitRecipe: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 5, reagents: [[LEATHER, 1]] };
  const armorWithKit: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2], [KIT, 2]] };
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [armorWithKit, kitRecipe], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [LEATHER]: 3 } })]) });
  const root = plannedList()[0].root;
  assert.equal(nodeExplanation(root), "craft 1×");
  assert.equal(nodeExplanation(root.children[0]), "use 3 you have · buy 1 from the auction house");
  assert.equal(nodeExplanation(root.children[1]), "buy 2 from the vendor");
  assert.equal(nodeExplanation(root.children[2]), "craft 1× (makes 5 each) · 3 left over");
});

test("what a batch makes beyond its own craft goes to the crafts below it, without anyone mailing it", function batchLeftoversShared() {
  const kitRecipe: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 5, reagents: [[LEATHER, 1]] };
  const armorWithKit: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2], [KIT, 2]] };
  setUp({ entries: [{ itemId: KIT, quantity: 3 }, { itemId: ARMOR, quantity: 1 }], recipes: [armorWithKit, kitRecipe], prices: { [LEATHER]: auction(50), [KIT]: auction(900) } });
  let plans = plannedList();
  assert.equal(nodeExplanation(plans[0].root), "craft 1× (makes 5 each) · 2 left over");
  const kit = plans[1].root.children[2];
  assert.equal(nodeExplanation(kit), "use 2 left over from above");
  assert.equal(kit.craftCount, 0);
  assert.equal(kit.cost, 0);
  assert.deepEqual(aggregatePlans(plans).taking, []);
  shareMaterials(false);
  plans = plannedList();
  assert.equal(nodeExplanation(plans[1].root.children[2]), "craft 1× (makes 5 each) · 3 left over");
});

test("an entry covered by what a craft above makes over stays with the crafts, after the craft that makes it", function leftoversStayWithCrafts() {
  const kitRecipe: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 5, reagents: [[LEATHER, 1]] };
  setUp({ entries: [{ itemId: KIT, quantity: 3 }, { itemId: KIT, quantity: 2 }], recipes: [kitRecipe], prices: { [LEATHER]: auction(50), [KIT]: auction(900) } });
  const plans = plannedList();
  assert.deepEqual(plans.map(rootExplanation), ["craft 1× (makes 5 each) · 2 left over", "use 2 left over from above"]);
  const groups = craftingGroups(plans);
  assert.deepEqual(groups.readyMade, []);
  assert.deepEqual(groups.toCraft.map(function indexOf(row) { return row.index; }), [0, 1]);
});

function rootExplanation(plan: Plan): string {
  return nodeExplanation(plan.root);
}

test("a craft you have but chose to craft or buy anyway says how many you have, and a material without a price says so", function explanationHaveAndNoPrice() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Alt", { bags: { [ARMOR]: 1 } })]) });
  assert.equal(nodeExplanation(plannedList()[0].root), "use 1 you have");
  chooseMode(ARMOR, "craft");
  assert.equal(nodeExplanation(plannedList()[0].root), "craft 1× · you have 1");
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }] });
  assert.equal(nodeExplanation(plannedList()[0].root.children[0]), "buy 4, no price known");
});

test("choosing how to get a material changes the plan, but the choice isn't saved for the next visit", function chooseModeNotSaved() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50), [ARMOR]: listed(5000) } });
  assert.equal(plannedList()[0].root.mode, "craft");
  chooseMode(ARMOR, "ah");
  assert.equal(plannedList()[0].root.mode, "ah");
  assert.deepEqual(crafting.list.overrides, { [ARMOR]: "ah" });
  assert.equal(savedCraftingList().overrides, undefined);
  assert.equal(savedCraftingList().entries, undefined);
});

test("a recipe known only by a character of the other faction, or one without a save, counts as not known", function knownOnlyInScope() {
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) } });
  state.settings.characters.push({ slug: "ally-alt", displayName: "Ally Alt" }, { slug: "unsaved-alt", displayName: "Unsaved Alt" });
  state.snapshots["ally-alt"] = { level: 60, className: "Warrior", factionType: "ALLIANCE", faction: "Alliance", ruleset: "Normal", equipment: {}, professions: [{ name: "Leatherworking", skillPoints: 300, recipeIds: [1] }], reputations: {} };
  assert.equal(planRequirements(plannedList()[0]).recipes[0].knownBy, "");
  state.snapshots["ally-alt"].faction = "Horde";
  assert.equal(planRequirements(plannedList()[0]).recipes[0].knownBy, "Ally Alt knows this recipe");
});

test("a bind-on-pickup material nobody has is listed to gather on the crafter, added up over the plan", function bindOnPickupRequirement() {
  const coreArmor: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[CORE_LEATHER, 2], [KIT, 1]] };
  const coreKit: Recipe = { id: 2, profession: "Leatherworking", itemId: KIT, quantity: 1, reagents: [[CORE_LEATHER, 1]] };
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [coreArmor, coreKit], prices: { [CORE_LEATHER]: auction(900) } });
  let requirements = planRequirements(plannedList()[0]);
  assert.deepEqual(requirements.bindOnPickup, [{ key: "bind-" + CORE_LEATHER, itemId: CORE_LEATHER, text: " ×3 bind on pickup: gather or craft it on Test" }]);
  assert.equal(requirements.craftedIsBindOnPickup, false);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [CORE_LEATHER]: 3 } })]);
  requirements = planRequirements(plannedList()[0]);
  assert.deepEqual(requirements.bindOnPickup, []);
});

test("the crafting page names its crafter with the class's icon and colour, and no one before a character is known", function namesCrafter() {
  const state = setUp({ entries: [] });
  assert.deepEqual(craftingPageView().crafter, { name: "Test Hero", iconUrl: classIconUrl("druid"), nameClass: "class-name class-name-druid" });
  state.snapshots = {};
  assert.equal(craftingPageView().crafter, null);
});

test("a crafted item that binds on pickup is flagged, since only the crafter can use it", function craftedBindOnPickup() {
  const belt: Recipe = { id: 3, profession: "Leatherworking", itemId: BELT, quantity: 1, reagents: [[LEATHER, 2]] };
  setUp({ entries: [{ itemId: BELT, quantity: 1 }], recipes: [belt], prices: { [LEATHER]: auction(50) } });
  const requirements = planRequirements(plannedList()[0]);
  assert.equal(requirements.craftedIsBindOnPickup, true);
  assert.deepEqual(requirements.recipes.map(function rowOf(row) { return [row.key, row.profession, row.itemId]; }), [["recipe-3", "Leatherworking recipe: ", BELT]]);
});

test("the crafter list names each character with the profession and its skill once, on this side only", function crafterRows() {
  const state = setUp({
    entries: [],
    inventory: inventoryOf([
      inventoryCharacter("Mira Stonebrook", { professions: [{ name: "Leatherworking", level: 225, maxLevel: 300, recipeIds: [] }, { name: "Skinning", level: 230, maxLevel: 300, recipeIds: [] }] }),
      inventoryCharacter("Test Hero", { professions: [{ name: "Leatherworking", level: 151, maxLevel: 225, recipeIds: [] }] }),
      inventoryCharacter("Ally Tanner", { faction: "Alliance", professions: [{ name: "Leatherworking", level: 300, maxLevel: 300, recipeIds: [] }] })
    ])
  });
  state.snapshots["test-hero"].professions = [{ name: "Leatherworking", skillPoints: 150 }, { name: "Tailoring" }];
  assert.deepEqual(crafterRow("Leatherworking"), { profession: "Leatherworking", names: "Mira Stonebrook (225), Test Hero (151)", classes: "summary-value" });
  assert.deepEqual(crafterRow("Tailoring"), { profession: "Tailoring", names: "Test Hero", classes: "summary-value" });
  assert.deepEqual(crafterRow("Alchemy"), { profession: "Alchemy", names: "none of your characters", classes: "summary-value verdict-bad" });
  state.inventory = null;
  assert.equal(crafterRow("Leatherworking").names, "Test Hero (150)");
  state.snapshots["test-hero"].faction = "Alliance";
  crafting.list.scope = "Normal|Horde";
  state.settings.characters.push({ slug: "pell", displayName: "Pell" });
  state.snapshots.pell = { level: 30, className: "Rogue", factionType: "HORDE", faction: "Horde", ruleset: "Normal", equipment: {}, professions: [{ name: "Leatherworking", skillPoints: 90 }], reputations: {} };
  assert.equal(crafterRow("Leatherworking").names, "Pell (90)");
});

test("a ruleset and faction picked on the crafting page holds only while its tab is open", function scopeForOpenTab() {
  setUp({ entries: [] });
  crafting.list.scope = "Normal|Alliance";
  crafting.list.useInventory = false;
  saveCraftingList();
  assert.deepEqual([savedCraftingList().scope, savedCraftingList().useInventory], [undefined, false]);
  localStorage.setItem(STORAGE_KEYS.crafting, JSON.stringify({ useInventory: false, scope: "PvP|Horde" }));
  loadCraftingList();
  assert.deepEqual([crafting.list.scope, crafting.list.useInventory], [null, false], "a pick an earlier version saved is dropped too");
});

test("the inventory list shows this side's characters by name with their gold, and which are left out", function inventoryRowList() {
  const state = setUp({
    entries: [],
    inventory: inventoryOf([
      inventoryCharacter("Pell", { money: 1500 }),
      inventoryCharacter("Bank Alt", { money: 250000 }),
      inventoryCharacter("Ally Twink", { faction: "Alliance" })
    ])
  });
  includeCharacter("Pell", false);
  assert.deepEqual(inventoryRows(), [
    { key: "Bank Alt", name: "Bank Alt", label: " Bank Alt ", money: 250000, included: true },
    { key: "Pell", name: "Pell", label: " Pell ", money: 1500, included: false }
  ]);
  state.inventory = null;
  assert.equal(inventoryRows(), null);
});

test("leaving a character out or back in is saved, and leaving it out twice lists it once", function includeCharacterSaved() {
  setUp({ entries: [] });
  includeCharacter("Pell", false);
  includeCharacter("Pell", false);
  includeCharacter("Bank Alt", false);
  assert.deepEqual(crafting.list.excludedCharacters, ["Pell", "Bank Alt"]);
  assert.deepEqual(savedCraftingList().excludedCharacters, ["Pell", "Bank Alt"]);
  includeCharacter("Pell", true);
  assert.deepEqual(crafting.list.excludedCharacters, ["Bank Alt"]);
  assert.deepEqual(savedCraftingList().excludedCharacters, ["Bank Alt"]);
});

test("a character left out of the inventory gives no materials to the plan", function excludedCharacterStock() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Pell", { bags: { [LEATHER]: 3 } })]) });
  assert.equal(plannedList()[0].root.children[0].ownUsed, 3);
  includeCharacter("Pell", false);
  assert.equal(plannedList()[0].root.children[0].ownUsed, 0);
});

test("switching off what your characters have makes the plan buy everything, and the switch is saved", function useInventorySwitch() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Pell", { bags: { [LEATHER]: 3 } })]) });
  useInventory(false);
  assert.equal(plannedList()[0].root.children[0].ownUsed, 0);
  assert.equal(plannedList()[0].root.children[0].buyQuantity, 4);
  assert.equal(savedCraftingList().useInventory, false);
  useInventory(true);
  assert.equal(plannedList()[0].root.children[0].ownUsed, 3);
  assert.equal(savedCraftingList().useInventory, true);
});

test("switching off sharing lets every craft use all your materials, and the switch is saved", function shareMaterialsSwitch() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: ARMOR, quantity: 1 }], prices: { [LEATHER]: auction(50) }, inventory: inventoryOf([inventoryCharacter("Pell", { bags: { [LEATHER]: 4 } })]) });
  assert.equal(plannedList()[1].root.children[0].ownUsed, 0);
  shareMaterials(false);
  assert.equal(plannedList()[1].root.children[0].ownUsed, 4);
  assert.equal(savedCraftingList().sharesMaterials, false);
});

test("a typed amount is a whole number of at least 1", function changeQuantities() {
  setUp({ entries: [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 2 }] });
  changeQuantity(1, "5");
  assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 5 }]);
  changeQuantity(0, "lots");
  changeQuantity(1, "0");
  assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 1 }]);
  changeQuantity(0, "-3");
  assert.equal(crafting.list.entries[0].quantity, 1);
  changeQuantity(1, "2.5");
  changeQuantity(0, "0.5");
  assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 1 }, { itemId: LEATHER, quantity: 2 }]);
});

test("adding an item puts it on the list, adds to the amount when it is already there, and says so", function addsItems() {
  setUp({ entries: [] });
  withStatusLine(function addTwice(statusLine) {
    addItem(ARMOR, "2");
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 2 }]);
    assert.equal(statusLine.textContent, "Added Leather Armor.");
    assert.equal(statusLine.dataset.kind, "success");
    addItem(ARMOR, "");
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 3 }]);
    addItem(ARMOR, "1.9");
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 4 }], "a typed amount is a whole number");
  });
});

test("adding by name finds the craftable item whatever the case and spaces, and names a typo it can't find", function addsByName() {
  setUp({ entries: [] });
  withStatusLine(function addNamed(statusLine) {
    assert.equal(addByName("  leather ARMOR ", "2"), true);
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 2 }]);
    assert.equal(statusLine.textContent, "Added Leather Armor.");
    assert.equal(addByName("Light Leather", "1"), false);
    assert.equal(addByName("Lether Armor", "1"), false);
    assert.equal(statusLine.textContent, "No recipe makes \"Lether Armor\". Pick a name from the suggestions.");
    assert.equal(statusLine.dataset.kind, "error");
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 2 }]);
  });
});

test("Craft all replaces the list with the items in the link, skipping broken ones, and clears the link", function craftAllFromLink() {
  setUp({ entries: [{ itemId: LEATHER, quantity: 9 }] });
  withStatusLine(function loadLink(statusLine, page) {
    addFromLocationHash();
    assert.deepEqual(crafting.list.entries, [{ itemId: ARMOR, quantity: 2 }, { itemId: LEATHER, quantity: 1 }, { itemId: KIT, quantity: 1 }]);
    assert.equal(statusLine.textContent, "Loaded 3 items from your gear plan.");
    assert.equal(page.location.href, "https://planner.test/crafting.html");
  }, "https://planner.test/crafting.html#items=5000:2,2318,0:4,5001:0");
});

test("Craft all leaves out items that can't be had yet", function craftAllLeavesOutLaterItems() {
  setUp({ entries: [] });
  window.FOREVER_LATER_ITEMS = [ARMOR];
  withStatusLine(function loadLink(statusLine) {
    addFromLocationHash();
    assert.deepEqual(crafting.list.entries, [{ itemId: KIT, quantity: 2 }]);
    assert.equal(statusLine.textContent, "Loaded 1 item from your gear plan.");
    assert.equal(addByName("Leather Armor", "1"), false);
  }, "https://planner.test/crafting.html#items=5000:1,5001:2");
});

test("a link that isn't a Craft all list leaves the crafting list alone", function otherLinkIgnored() {
  setUp({ entries: [{ itemId: LEATHER, quantity: 9 }] });
  Object.defineProperty(window, "location", { value: { hash: "#items=5000;2", pathname: "/crafting.html" }, configurable: true });
  addFromLocationHash();
  assert.deepEqual(crafting.list.entries, [{ itemId: LEATHER, quantity: 9 }]);
  Reflect.deleteProperty(window, "location");
});

test("the item search also finds text inside a word, after names with it at a word's start, and lists 30 at most", function searchInsideWords() {
  const recipes: Recipe[] = [
    { id: 1, profession: "Leatherworking", itemId: 7001, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 2, profession: "Leatherworking", itemId: 7002, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 3, profession: "Tailoring", itemId: 7003, quantity: 1, reagents: [[LEATHER, 1]] },
    { id: 4, profession: "Tailoring", itemId: 7003, quantity: 1, reagents: [[THREAD, 1]] },
    { id: 5, profession: "Leatherworking", itemId: 7003, quantity: 1, reagents: [[THREAD, 2]] },
    { id: 6, profession: "Alchemy", itemId: 7004, quantity: 1, reagents: [[LEATHER, 1]] }
  ];
  setUp({ entries: [], recipes: recipes });
  Object.assign(window.FOREVER_CRAFTING_ITEMS, {
    7001: { name: "Heavy Armor Kit", quality: "COMMON", icon: 1 },
    7002: { name: "Armor Kit", quality: "COMMON", icon: 1 },
    7003: { name: "Charm of Warmth", quality: "UNCOMMON", icon: 1 },
    7004: { name: "Elixir of Giants", quality: "COMMON", icon: 1 }
  });
  const found = searchSuggestions("ARM");
  assert.deepEqual(found.map(function nameOf(entry) { return entry.name; }), ["Armor Kit", "Heavy Armor Kit", "Charm of Warmth"]);
  assert.deepEqual([found[2].before, found[2].match, found[2].after], ["Ch", "arm", " of Warmth"]);
  assert.equal(found[2].professions, "Tailoring, Leatherworking");
  assert.equal(found[2].qualityClass, "quality-uncommon");
  const many: Recipe[] = [];
  for (let index = 0; index < 35; index += 1) {
    many.push({ id: 100 + index, profession: "Engineering", itemId: 8000 + index, quantity: 1, reagents: [[LEATHER, 1]] });
    window.FOREVER_CRAFTING_ITEMS[8000 + index] = { name: "Gizmo " + (100 + index), quality: "COMMON", icon: 1 };
  }
  window.FOREVER_RECIPES = many;
  const gizmos = searchSuggestions("gizmo");
  assert.equal(gizmos.length, 30);
  assert.equal(gizmos[0].name, "Gizmo 100");
  assert.equal(gizmos[29].name, "Gizmo 129");
});

test("on another auction house the first of your characters there crafts, with its own bind-on-pickup materials and Bartering", function crafterFromScope() {
  const coreArmor: Recipe = { id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[CORE_LEATHER, 2], [THREAD, 2]] };
  const state = setUp({ entries: [{ itemId: ARMOR, quantity: 1 }], recipes: [coreArmor], inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [CORE_LEATHER]: 2 } }), inventoryCharacter("Pell", { faction: "Alliance", bags: { [CORE_LEATHER]: 2 } })]) });
  state.settings.characters.push({ slug: "pell", displayName: "Pell" });
  state.snapshots.pell = { level: 30, className: "Rogue", factionType: "ALLIANCE", faction: "Alliance", ruleset: "Normal", equipment: {}, professions: [], reputations: {}, perks: { Bartering: 2 } };
  let materials = plannedList()[0].root.children;
  assert.deepEqual(materials[0].taken, [{ character: "Test Hero", place: "bags", count: 2 }]);
  assert.equal(materials[1].cost, 2 * 10);
  crafting.list.scope = "Normal|Alliance";
  materials = plannedList()[0].root.children;
  assert.deepEqual(materials[0].taken, [{ character: "Pell", place: "bags", count: 2 }]);
  assert.equal(materials[1].cost, 2 * 9);
  state.settings.selectedCharacterSlug = null;
  crafting.list.scope = null;
  assert.deepEqual(plannedList()[0].root.children[0].taken, [{ character: "Test Hero", place: "bags", count: 2 }]);
});
