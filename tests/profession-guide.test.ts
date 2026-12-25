import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, guideOf, guideStep, inventoryCharacter, inventoryOf, questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { buyOffer, buyOneOffer, collectNodes, defaultCraftingList, vendorOffer } from "../web/src/crafting-plan.ts";
import type { Inventory, Recipe } from "../web/src/crafting-plan.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { buildGuide, guideVariants, lessonRecipeId, levelingCosts, netCost } from "../web/src/profession-guide.ts";
import { buildGuideCheckingPatterns } from "../web/src/profession-patterns.ts";
import { SKILL_RANKS, learnCost, patternOf, recipeColor, skillRankAt, skillUpChance, workingOvertimeBonus } from "../web/src/profession-recipes.ts";
import type { RecipeLevels, TrainingCosts } from "../web/src/profession-recipes.ts";
import type { Guide, GuideStep, PlannedGuide } from "../web/src/profession-guide.ts";
import { exportText } from "../web/src/ui/shopping-export.ts";
import { combinedPart, mergeSameCraftSteps, partLeft, planSteps } from "../web/src/profession-plan.ts";
import { madeAboveCount, prepMaterials, stepMaterials } from "../web/src/profession-material-tree.ts";
import type { MaterialNode } from "../web/src/profession-material-tree.ts";
import { mailPostage, summedTally } from "../web/src/profession-tallies.ts";
import type { CharacterTally } from "../web/src/profession-tallies.ts";
import { lessonCostToday, materialRoutes, remainingNetCost, salesPartOf } from "../web/src/profession-stages.ts";
import type { VendorTip } from "../web/src/profession-stages.ts";
import type { CrafterContext, PlannedStep, PrepPart, StepPart } from "../web/src/profession-plan.ts";
import { heldValueOf } from "../web/src/money-back.ts";
import type { MoneyBack } from "../web/src/money-back.ts";
import { crafterContext, switchRoutes } from "../web/src/ui/profession-page.ts";
import { canUndoNewPlan, choosePlanPath, discardGuide, guideForm, guideWithoutSmallMails, ignoredCharactersOf, madeLine, makeGuide, newPlanHint, openPlanPath, planAsked, professionChoices, remakeFromSkill, removedPlanNotice, savedGuide, skipRecipe, skippedRecipeRows, toggleIgnoredCharacter, togglePreps, toggleSteps, toggleTask, undoNewPlan, unskipRecipe } from "../web/src/ui/profession-page.ts";
import { compareProfessions, compareRowsByCost, comparison, comparisonNote, comparisonRows, hideComparison, refreshComparison } from "../web/src/ui/profession-comparison.ts";
import type { ComparisonRow } from "../web/src/ui/profession-comparison.ts";
import { altPartsByStage, altStageIndexes, groupSummary, taskKey } from "../web/src/ui/profession-checklist.ts";
import type { ChecklistGroup, ChecklistItem, ChecklistLine, MaterialRow, StageAlts } from "../web/src/ui/profession-checklist.ts";
import { bankTaking, buyGroups, costStillToBuy, guideSummary, otherCharacterTaking, planRouteSwitch, planTabs, planTotals, routeSavingOf, shoppingRows, skipNote, stageRows, toggleStageBought } from "../web/src/ui/profession-stage-rows.ts";
import type { CharacterTaking, StageRow } from "../web/src/ui/profession-stage-rows.ts";
import { learnRows } from "../web/src/ui/profession-step-rows.ts";
import type { MaterialTreeRow, SkillBar, StepRow } from "../web/src/ui/profession-step-rows.ts";
import { currentSupply, planSupply } from "../web/src/ui/price-scope.ts";
import { STORAGE_KEYS, saveSettings, selectedCharacter, state } from "../web/src/state.ts";
import { takeChangeFromOtherTab } from "../web/src/ui/other-tabs.ts";
import { otherTabsSaved, planning } from "../web/src/ui/planning.ts";
import { validatedSettings } from "../web/src/settings.ts";
import type { TsmPrices } from "../web/src/tsm.ts";
import type { Character, PlanPath, SavedGuide } from "../web/src/types.ts";

const LINEN = 2589;
const WOOL = 2592;
const PATTERN = 9000;
const RANK_BOOK = 9001;
const BOLT = 2996;
const COPPER_ROD = 6218;
const SILVER_ROD = 6339;
const DUST = 10940;
const MOTE = 247786;

interface ProfessionData {
  recipes: Recipe[];
  levels: Record<string, RecipeLevels>;
  prices: TsmPrices["prices"];
  trainingCosts?: TrainingCosts;
  inventory?: Inventory;
  patternReputations?: Record<string, [number, number]>;
}

interface TreeSummary {
  item: number;
  count: string;
  status: string;
  fixed: string;
  options: (string | number | boolean)[][];
  children: TreeSummary[];
}

function auctionHouse(prices: TsmPrices["prices"], fields?: Partial<TsmPrices>): TsmPrices {
  return tsmPrices(Object.assign({ prices: prices, scope: "Normal-Horde" }, fields));
}

function savedPlan(guide: Guide, fields?: Partial<SavedGuide>): SavedGuide {
  const saved: SavedGuide = { createdAt: 0, guide: guide, doneSteps: [], boughtMaterials: [] };
  return Object.assign(saved, fields);
}

function vendorPays(vendor: number): MoneyBack {
  return { each: 0, fallback: 0, sellable: 0, auction: null, saleRate: 0, disenchant: null, vendor: vendor };
}

function setUp(options: ProfessionData): Character {
  const { character, snapshot } = resetPlanner();
  snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = {
    [LINEN]: { name: "Linen Cloth", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [WOOL]: { name: "Wool Cloth", quality: "COMMON", icon: 2, vendorPrice: 0 },
    [PATTERN]: { name: "Pattern: Fancy Wool", quality: "UNCOMMON", icon: 3, vendorPrice: 0 },
    [BOLT]: { name: "Bolt of Linen Cloth", quality: "COMMON", icon: 4, vendorPrice: 0 },
    [COPPER_ROD]: { name: "Runed Copper Rod", quality: "COMMON", icon: 5, vendorPrice: 0, bindOnPickup: true },
    [SILVER_ROD]: { name: "Runed Silver Rod", quality: "COMMON", icon: 6, vendorPrice: 0, bindOnPickup: true },
    [DUST]: { name: "Strange Dust", quality: "COMMON", icon: 7, vendorPrice: 0 }
  };
  window.FOREVER_TOOLS = {
    categories: { 373: { name: "Runed Copper Rod", type: 3, mask: 1, itemId: COPPER_ROD }, 374: { name: "Runed Silver Rod", type: 3, mask: 3, itemId: SILVER_ROD } },
    items: { [COPPER_ROD]: 373, [SILVER_ROD]: 374 }
  };
  window.FOREVER_RECIPES = options.recipes;
  window.FOREVER_TRAINING_COSTS = options.trainingCosts;
  window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: {}, patterns: options.patternReputations };
  window.FOREVER_STACK_SIZES = { [LINEN]: 20, [WOOL]: 20, [PATTERN]: 1, [BOLT]: 10, [COPPER_ROD]: 1, [SILVER_ROD]: 1, [DUST]: 20 };
  window.FOREVER_RECIPE_LEVELS = options.levels;
  window.FOREVER_RECIPE_NAMES = {};
  state.questie = questieDetails({});
  state.tsm = auctionHouse(options.prices);
  state.inventory = options.inventory || null;
  crafting.list = defaultCraftingList();
  return character;
}

function ANYONE(): boolean {
  return true;
}

test("a recipe is a sure skill-up while orange and fades to nothing at grey", function fadesToGrey() {
  const levels: RecipeLevels = [1, 25, 37, 50];
  assert.equal(skillUpChance(levels, 10, 0), 1);
  assert.equal(skillUpChance(levels, 25, 0), 1);
  assert.equal(skillUpChance(levels, 40, 0), 0.4);
  assert.equal(skillUpChance(levels, 50, 0), 0);
  assert.equal(recipeColor(levels, 24), "orange");
  assert.equal(recipeColor(levels, 30), "yellow");
  assert.equal(recipeColor(levels, 45), "green");
  assert.equal(recipeColor(levels, 50), "grey");
});

test("Working Overtime raises a yellow or green recipe's chance by 4% of itself a rank, never past sure and never on a grey one", function workingOvertimeRaisesChance() {
  const levels: RecipeLevels = [1, 25, 37, 50];
  assert.equal(workingOvertimeBonus(5), 0.2);
  assert.equal(Math.round(skillUpChance(levels, 40, workingOvertimeBonus(5)) * 100), 48);
  assert.equal(skillUpChance(levels, 26, workingOvertimeBonus(5)), 1);
  assert.equal(skillUpChance(levels, 50, workingOvertimeBonus(5)), 0);
});

test("a plan made with Working Overtime counts fewer crafts for the same skill", function workingOvertimeCountsFewerCrafts() {
  const linenOnly: ProfessionData = {
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 10, 15, 20] },
    prices: { [LINEN]: auction(10) }
  };
  setUp(linenOnly);
  const plain = buildGuide("Tailoring", 10, 19, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  setUp(linenOnly);
  const perked = buildGuide("Tailoring", 10, 19, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [], workingOvertimeRank: 5 }, currentSupply());
  assert.equal(perked.workingOvertimeRank, 5);
  assert.ok(perked.steps[0].crafts < plain.steps[0].crafts);
  assert.ok(perked.total < plain.total);
});

test("levels with the cheapest recipe per skill point and counts the expected crafts", function levelsWithCheapestRecipe() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 10, 15, 20], 2: [10, 20, 25, 30] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(30) }
  });
  const guide = buildGuide("Tailoring", 1, 20, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.stuckAt, null);
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to, step.color]; }), [[1, 1, 17, "orange"], [2, 17, 20, "orange"]]);
  assert.equal(guide.steps[0].crafts, 20);
  assert.equal(guide.steps[1].crafts, 3);
  assert.equal(guide.total, guide.steps[0].cost + guide.steps[1].cost);
});

test("doesn't start a fading recipe that is cheaper for a point or two over a sure one", function keepsSureRecipe() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 50, 60, 70], 2: [1, 5, 10, 20] },
    prices: { [LINEN]: auction(40), [WOOL]: auction(25) }
  });
  const guide = buildGuide("Tailoring", 10, 20, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to]; }), [[1, 10, 20]]);
  assert.equal(guide.steps[0].crafts, 10);
});

test("makes all the parts while they give sure points, then the item made from them, instead of using the parts up early", function makesPartsFirst() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[100, 1], [WOOL, 1]] }
    ],
    levels: { 1: [1, 20, 25, 30], 2: [10, 30, 35, 40] },
    prices: { [LINEN]: auction(30), [WOOL]: auction(10), 100: auction(25) }
  });
  const guide = buildGuide("Tailoring", 1, 35, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [1, 2]);
  assert.equal(guide.total, 830);
});

test("still uses up parts made for skill when nothing later needs them", function usesUpSpareParts() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[100, 1], [WOOL, 1]] },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[DUST, 1]] }
    ],
    levels: { 1: [1, 10, 15, 20], 2: [15, 25, 30, 35], 3: [15, 25, 30, 35] },
    prices: { [LINEN]: auction(5), [WOOL]: auction(10), [DUST]: auction(12), 100: auction(20) }
  });
  const guide = buildGuide("Tailoring", 1, 25, { knownRecipeIds: [1, 2, 3], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const recipes = guide.steps.map(function recipeOf(step) { return step.recipeId; });
  assert.ok(recipes.indexOf(2) !== -1);
  assert.equal(recipes.indexOf(3), -1);
});

test("does not use a recipe before it can be learned", function waitsUntilLearnable() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [20, 40, 45, 50] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(1) }
  });
  const guide = buildGuide("Tailoring", 1, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to]; }), [[1, 1, 20], [2, 20, 30]]);
});

test("buys a pattern only when it pays off, and lists it once", function buysPayingPattern() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 40, 45, 50], 2: [1, 40, 45, 50] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(10), [PATTERN]: auction(500) }
  });
  const guide = buildGuide("Tailoring", 1, 40, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [2]);
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return [lesson.recipeId, lesson.teachingItemId, lesson.cost]; }), [[2, PATTERN, 500]]);
  assert.equal(guide.total, 39 * 10 + 500);
});

test("a pattern you haven't bought yet counts in what's still to buy, and the buy group says the same", function countsUnboughtPattern() {
  const character = setUp({
    recipes: [{ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }],
    levels: { 2: [1, 40, 45, 50] },
    prices: { [WOOL]: auction(10), [PATTERN]: auction(500) }
  });
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  const stage = stageRows(saved, null, character)[0];
  assert.equal(stage.stillToBuy, 10 * 10 + 500);
  const shop = stage.groups.find(function isShop(group) { return group.isShop; });
  assert.ok(shop);
  assert.equal(groupSummary(shop).cost, stage.stillToBuy);
  assert.equal(groupSummary(shop).progress, "0 of 2 done");
});

const WOOL_FROM_PATTERN: ProfessionData = {
  recipes: [{ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }],
  levels: { 2: [1, 40, 45, 50] },
  prices: { [WOOL]: auction(10), [PATTERN]: auction(500) }
};

test("a pattern your crafter holds costs the plan what it would sell for, and is taken from the bank instead of bought", function takesHeldPattern() {
  const character = setUp(Object.assign({ inventory: inventoryOf([inventoryCharacter("Test Hero", { bank: { [PATTERN]: 1 } })]) }, WOOL_FROM_PATTERN));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [], held: new Map([[PATTERN, 1]]) }, currentSupply());
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return [lesson.recipeId, lesson.cost]; }), [[2, heldValueOf(PATTERN, currentSupply())]]);
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(describeGroups(stage.groups), [
    [1, "Test Hero · auction house", "", [["Buy", "on the auction house", [["10×", WOOL]]]], []],
    [2, "Test Hero · bank and mailbox", "", [["Take and learn", "in bank", []]], []]
  ]);
  assert.equal(stage.stillToBuy, 10 * 10);
  assert.equal(stage.cost, 10 * 10 + heldValueOf(PATTERN, currentSupply()));
});

test("a material the plan keeps to sell and buys instead isn't taken from the bags in the stage either", function keepsMaterialWorthSelling() {
  const character = setUp({
    recipes: [{ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }],
    levels: { 2: [1, 40, 45, 50] },
    prices: {},
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 10 } })])
  });
  window.FOREVER_CRAFTING_ITEMS[WOOL].vendorPrice = 300;
  state.questie = questieDetails({ items: { [WOOL]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  state.tsm = auctionHouse({ [WOOL]: auction(3000) }, { saleRates: { [WOOL]: 1 }, soldPerDay: { [WOOL]: 100 } });
  const guide = buildGuide("Tailoring", 1, 6, { knownRecipeIds: [2], canCraft: ANYONE, ownedTools: [], held: new Map([[WOOL, 10]]) }, currentSupply());
  assert.deepEqual([guide.total, guide.heldUsed], [5 * 300, 0]);
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(describeGroups(stage.groups), [[1, "Test Hero · vendor", "", [["Buy", "from a vendor", [["5×", WOOL]]]], []]]);
  assert.equal(stage.cost, 5 * 300);
});

test("a material the plan keeps to sell isn't asked for again once the bags hold what you bought for the step", function countsBoughtBesideKept() {
  const character = setUp({
    recipes: [{ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }],
    levels: { 2: [1, 40, 45, 50] },
    prices: {},
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 10 } })])
  });
  window.FOREVER_CRAFTING_ITEMS[WOOL].vendorPrice = 300;
  state.questie = questieDetails({ items: { [WOOL]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  state.tsm = auctionHouse({ [WOOL]: auction(3000) }, { saleRates: { [WOOL]: 1 }, soldPerDay: { [WOOL]: 100 } });
  const guide = buildGuide("Tailoring", 1, 6, { knownRecipeIds: [2], canCraft: ANYONE, ownedTools: [], held: new Map([[WOOL, 10]]) }, currentSupply());
  assert.deepEqual(guide.steps[0].keptHeld, [[WOOL, 10]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 15 } })]);
  const bought = stageRows(savedPlan(guide), null, character)[0];
  assert.equal(bought.stillToBuy, 0);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 12 } })]);
  assert.equal(stageRows(savedPlan(guide), null, character)[0].stillToBuy, 3 * 300);
  const stillKept = savedPlan(guide);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 10 }, writtenAt: 1000 })]);
  stillKept.boughtMaterials = ["Apprentice:" + WOOL];
  stillKept.boughtAt = { ["Apprentice:" + WOOL]: 2000 };
  assert.deepEqual(stageRows(stillKept, null, character)[0].materials.map(function rowOf(row) { return [row.quantity, row.bought]; }), [["5×", true]], "the save doesn't show the buy yet, so its line stays, ticked");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [WOOL]: 5 }, writtenAt: 1000 })]);
  const sold = savedPlan(guide);
  assert.equal(stageRows(sold, null, character)[0].stillToBuy, 5 * 300, "5 wool could be what's left of the 10 to sell");
  sold.boughtMaterials = ["Apprentice:" + WOOL];
  sold.boughtAt = { ["Apprentice:" + WOOL]: 1 };
  assert.equal(stageRows(sold, null, character)[0].stillToBuy, 0, "once the buy was ticked, the bags hold what was bought");
});

test("a pattern in your crafter's bags is just learned, says nowhere to buy it, and a bind-on-pickup one on an alt is bought", function learnsPatternInBags() {
  const character = setUp(Object.assign({ inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [PATTERN]: 1 } })]) }, WOOL_FROM_PATTERN));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [], held: new Map([[PATTERN, 1]]) }, currentSupply());
  const bank = stageRows(savedPlan(guide), null, character)[0].groups.find(function isBank(group) { return group.key === "bank"; });
  assert.ok(bank);
  assert.deepEqual(bank.lines.map(function lineOf(line) { return [line.label, line.note, line.hasCost, line.pattern && line.pattern.source.lines.length]; }), [["Learn", "", false, 0]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Smith", { bags: { [PATTERN]: 1 } })]);
  window.FOREVER_CRAFTING_ITEMS[PATTERN].bindOnPickup = true;
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(describeGroups(stage.groups), [[1, "Test Hero · auction house", "", [["Buy", "on the auction house", [["10×", WOOL]]], ["Buy and learn", "", []]], []]]);
});

test("a pattern an alt holds is mailed to the crafter, who learns it", function mailsHeldPattern() {
  const character = setUp(Object.assign({ inventory: inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Smith", { bank: { [PATTERN]: 1 } })]) }, WOOL_FROM_PATTERN));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [], held: new Map([[PATTERN, 1]]) }, currentSupply());
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(describeGroups(stage.groups), [
    [1, "Alt Smith", "log in, mail", [["Mail to Test Hero (your crafter)", "postage for 1 stack", [["1×", PATTERN, "in bank"]]]], []],
    [2, "Test Hero · auction house", "", [["Buy", "on the auction house", [["10×", WOOL]]]], []],
    [3, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["1×", PATTERN]]], ["Learn", "", []]], []]
  ]);
});

test("a known recipe needs no pattern and no learning level", function knownRecipeNeedsNoPattern() {
  setUp({
    recipes: [{ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }],
    levels: { 2: [30, 40, 45, 50] },
    prices: { [WOOL]: auction(10) }
  });
  const guide = buildGuide("Tailoring", 10, 20, { knownRecipeIds: [2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.lessons.length, 0);
  assert.equal(guide.steps[0].crafts, 10);
});

test("stops where no recipe gives skill", function stopsWithoutSkill() {
  setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 10, 15, 20] },
    prices: { [LINEN]: auction(10) }
  });
  const guide = buildGuide("Tailoring", 1, 40, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.stuckAt, 20);
});

const LINEN_FROM_70_TO_80: ProfessionData = {
  recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
  levels: { 1: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(10) }
};

test("a settings file's profession plans load, also those saved with the material list and end colours older versions kept", function loadsOldPlans() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const older = Object.assign({}, guide, { materials: [{ itemId: LINEN, quantity: 10, cost: 100, craft: false }], steps: guide.steps.map(function withEndColor(step) { return Object.assign({}, step, { colorTo: "orange" }); }) });
  const file = { characters: [{ slug: "test-hero", displayName: "Test Hero", professionGuides: { Tailoring: savedPlan(guide) }, profitGuides: { Tailoring: savedPlan(older) } }] };
  const loaded = validatedSettings(JSON.parse(JSON.stringify(file)))?.characters[0];
  assert.ok(loaded?.professionGuides?.Tailoring && loaded.profitGuides?.Tailoring);
  assert.deepEqual(planTotals(loaded.profitGuides.Tailoring, 70, character), planTotals(loaded.professionGuides.Tailoring, 70, character));
});

function planWithEveryPart(): SavedGuide {
  const step = guideStep({ recipeId: 1, itemId: 100, from: 70, to: 80, crafts: 10, reagents: [[LINEN, 1]], tools: [COPPER_ROD], toolCost: 5, makes: 1, craftedForPoints: [BOLT], keptToSell: [100], keptHeld: [[100, 2]], extraCrafts: [[1, 1]], backSoFar: 3 });
  const guide = guideOf({ from: 70, to: 80, steps: [step], lessons: [{ recipeId: 1, itemId: 100, learnAt: 70, teachingItemId: null, cost: 20 }], total: 125 });
  Object.assign(guide, { moneyBack: 30, heldUsed: 4, usesCooldowns: true, countsAuctionSales: true, workingOvertimeRank: 2, skippedRecipeIds: [2], leftOutRecipeIds: [3], skipCosts: [{ recipeId: 1, extra: 50, stuckAt: null, spendsMore: 10 }] });
  return Object.assign(savedPlan(guide), {
    doneSteps: [0],
    doneStepsAt: { 0: 1000 },
    donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 2, at: 1000 }],
    doneTasks: ["mail:Test Hero:1"],
    doneTasksAt: { "mail:Test Hero:1": 1000 },
    boughtMaterials: ["2589"],
    boughtAt: { 2589: 1000 },
    materialChoices: { [BOLT]: "craft" },
    stepRoutes: { 1: { [BOLT]: "ah" } },
    ignoredCharacters: ["Alt Smith"]
  });
}

const DAMAGED_PLAN_PARTS: [string, unknown][] = [
  ["createdAt", "yesterday"], ["doneSteps", [null]], ["doneStepsAt", { 0: null }], ["donePrep", [{}]], ["doneTasks", 5], ["doneTasksAt", { mail: "x" }], ["boughtMaterials", [null]], ["boughtAt", 5],
  ["materialChoices", 5], ["stepRoutes", { 1: null }], ["ignoredCharacters", "Alt Smith"], ["guide.from", null], ["guide.to", undefined], ["guide.total", "x"], ["guide.stuckAt", undefined],
  ["guide.usesCooldowns", 5], ["guide.lessons", [null]], ["guide.lessons.0.learnAt", "x"], ["guide.lessons.0.teachingItemId", undefined], ["guide.skippedRecipeIds", 5], ["guide.leftOutRecipeIds", {}],
  ["guide.skipCosts", [null]], ["guide.skipCosts.0.extra", null], ["guide.steps", [null]], ["guide.steps.0.itemId", "x"], ["guide.steps.0.unitCost", null], ["guide.steps.0.reagents", [null]],
  ["guide.steps.0.reagents.0", [LINEN]], ["guide.steps.0.makes", "x"], ["guide.steps.0.tools", 5], ["guide.steps.0.craftedForPoints", 5], ["guide.steps.0.keptToSell", {}], ["guide.steps.0.keptHeld", [5]],
  ["guide.steps.0.extraCrafts", [[1, null]]]
];

function planWithDamage(path: string, value: unknown): SavedGuide {
  const saved = planWithEveryPart();
  const keys = path.split(".");
  let owner = saved as unknown as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) {
    owner = owner[key] as Record<string, unknown>;
  }
  owner[keys[keys.length - 1]] = value;
  return saved;
}

function planInFile(saved: SavedGuide): SavedGuide | undefined {
  const file = { characters: [{ slug: "test-hero", displayName: "Test Hero", professionGuides: { Tailoring: saved } }] };
  const loaded = validatedSettings(JSON.parse(JSON.stringify(file)));
  assert.equal(loaded?.characters.length, 1);
  return loaded?.characters[0].professionGuides?.Tailoring;
}

test("a profession plan with a damaged part is dropped from a settings file, not the file, and a whole one keeps every part", function dropsDamagedPlans() {
  assert.deepEqual(planInFile(planWithEveryPart()), JSON.parse(JSON.stringify(planWithEveryPart())));
  for (const [path, value] of DAMAGED_PLAN_PARTS) {
    assert.equal(planInFile(planWithDamage(path, value)), undefined, path);
  }
});

const BANDAGES: ProfessionData = {
  recipes: [
    { id: 1, profession: "First Aid", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
    { id: 2, profession: "First Aid", itemId: 101, quantity: 1, reagents: [[LINEN, 2]] }
  ],
  levels: { 1: [1, 30, 45, 60], 2: [40, 50, 75, 100] },
  prices: { [LINEN]: auction(10) },
  trainingCosts: { recipes: { 2: 300 }, ranks: {} }
};

test("a pattern only a trade-camp vendor sells costs Merchant's Favor, so a plan can't buy it with gold", function skipsFavorPatterns() {
  setUp({
    recipes: [{ id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN }],
    levels: { 3: [1, 10, 20, 30] },
    prices: { [LINEN]: auction(10) },
    trainingCosts: { recipes: {}, ranks: {} }
  });
  window.FOREVER_CRAFTING_ITEMS[PATTERN] = { name: "Pattern: Fancy Wool", quality: "UNCOMMON", icon: 3, vendorPrice: 1625, bindOnPickup: true };
  const recipe = window.FOREVER_RECIPES[0];
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 248196, friendlyTo: "AH" }, { type: "vendor", npcId: 256729, friendlyTo: "AH" }]) } });
  assert.equal(learnCost(recipe, currentSupply()), null);
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 3005, friendlyTo: "AH" }]) } });
  assert.equal(learnCost(recipe, currentSupply()), 1625);
});

const TIMBERMAW_HOLD = 576;
const FRIENDLY = 4;
const HONORED = 5;

function setUpTimbermawPattern(prices: TsmPrices["prices"]): Character {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 200, 250, 300], 5: [1, 1, 1, 2] },
    prices: Object.assign({ [LINEN]: auction(10), [BOLT]: auction(100) }, prices),
    patternReputations: { [PATTERN]: [TIMBERMAW_HOLD, HONORED] }
  });
  window.FOREVER_CRAFTING_ITEMS[PATTERN].vendorPrice = 50;
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 5, friendlyTo: "AH" }]) } });
  return character;
}

function lessonsTo11(): [number, number][] {
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] }, planSupply({}));
  return guide.lessons.map(function lessonOf(lesson) { return [lesson.cost, lessonCostToday(lesson, null, planSupply({}))]; });
}

test("a plan buys a reputation vendor's pattern only within one standing of what it needs, else only where the auction house lists it", function buysPatternsWithinReach() {
  const neutral = setUpTimbermawPattern({});
  assert.deepEqual(lessonsTo11(), []);
  state.snapshots[neutral.slug].reputations = { [TIMBERMAW_HOLD]: FRIENDLY };
  assert.deepEqual(lessonsTo11(), [[50, 50]]);
  setUpTimbermawPattern({ [PATTERN]: { minBuyout: 200, numAuctions: 1, marketValue: 200 } });
  assert.deepEqual(lessonsTo11(), [[200, 200]]);
});

test("a pattern's row names the standing its vendor still asks for, but not when the plan buys it on the auction house", function namesStandingForVendorOnly() {
  const character = setUpTimbermawPattern({});
  window.FOREVER_REPUTATIONS = { "Timbermaw Hold": { id: TIMBERMAW_HOLD, side: null } };
  const lesson = { recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: PATTERN, cost: 40 };
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 11, crafts: 10, reagents: [[BOLT, 1]] });
  const saved = savedPlan(guideOf({ from: 1, to: 11, steps: [step], lessons: [lesson] }));
  function patternSources(): (string | undefined)[] {
    const lines = stageRows(saved, 1, character)[0].groups.flatMap(function linesOf(group) { return group.lines; });
    return lines.filter(function isPattern(line) { return line.pattern !== null; }).map(function sourceOf(line) { return line.pattern?.source.text; });
  }
  assert.deepEqual(patternSources(), ["Requires Timbermaw Hold - Honored (you're Neutral)"]);
  window.FOREVER_REPUTATIONS = undefined;
  setUpTimbermawPattern({ [PATTERN]: { minBuyout: 20, numAuctions: 1, marketValue: 20 } });
  assert.deepEqual(patternSources(), ["Source unknown, check the auction house"]);
});

test("a saved plan that teaches a reputation vendor's pattern out of reach keeps crafting with it, at the vendor's price", function keepsTaughtPatternOutOfReach() {
  const character = setUpTimbermawPattern({});
  const lesson = { recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: PATTERN, cost: 40 };
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 11, crafts: 10, reagents: [[BOLT, 1]] });
  const saved = savedPlan(guideOf({ from: 1, to: 11, steps: [step], lessons: [lesson] }));
  const bolts = planSteps(saved, crafterContext(character, "Tailoring", 1, []), planSupply({})).steps[0].plans[0].root;
  assert.deepEqual([bolts.buyQuantity, bolts.craftCount], [0, 10]);
  assert.equal(lessonCostToday(lesson, null, planSupply({})), 50);
});

test("a recipe only a quest teaches, or one Forever doesn't have, can't be learned; one Wowhead says nothing about counts as a trainer's", function tellsHowRecipesAreLearned() {
  const notFromTrainers = [1, 2];
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 4, profession: "Tailoring", itemId: 103, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 5, profession: "Tailoring", itemId: 104, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 10, 20, 30], 2: [40, 50, 60, 70], 3: [40, 50, 60, 70], 4: [40, 50, 60, 70], 5: [40, 50, 60, 70] },
    prices: { [LINEN]: auction(10), [PATTERN]: auction(500) },
    trainingCosts: { recipes: { 4: 250 }, ranks: {}, notFromTrainers: notFromTrainers }
  });
  const recipes = window.FOREVER_RECIPES;
  assert.equal(learnCost(recipes[0], currentSupply()), 0);
  assert.equal(learnCost(recipes[1], currentSupply()), null);
  assert.equal(learnCost(recipes[4], currentSupply()), 0);
  notFromTrainers.push(5);
  assert.equal(learnCost(recipes[2], currentSupply()), 500);
  assert.equal(patternOf(recipes[2]), PATTERN);
  assert.equal(learnCost(recipes[3], currentSupply()), 250);
  assert.equal(patternOf(recipes[3]), null);
  const guide = buildGuide("Tailoring", 40, 50, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [4]);
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return [lesson.recipeId, lesson.teachingItemId, lesson.cost]; }), [[4, null, 250]]);
});

test("doesn't hold off a recipe for its fee when the plan learns it anyway", function learnsDespiteFee() {
  setUp(BANDAGES);
  const guide = buildGuide("First Aid", 1, 75, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function rangeOf(step) { return [step.recipeId, step.from, step.to]; }), [[1, 1, 47], [2, 47, 75]]);
  assert.deepEqual(guide.lessons.map(function feeOf(lesson) { return [lesson.recipeId, lesson.cost]; }), [[1, 0], [2, 300]]);
});

test("starts a new step where a trainer rank ends", function splitsAtTrainerRank() {
  setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to, step.crafts]; }), [[1, 70, 75, 5], [1, 75, 80, 5]]);
  assert.equal(skillRankAt(74).name, "Apprentice");
  assert.equal(skillRankAt(75).name, "Journeyman");
  assert.equal(skillRankAt(300).name, "Artisan");
});

test("splits a plan into rank stages, each with its own shopping list and a running total", function splitsIntoRankStages() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { boughtMaterials: ["Apprentice:" + LINEN] });
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages.map(function titleOf(stage) { return stage.title; }), ["Apprentice 70 → 75", "Journeyman 75 → 80"]);
  assert.equal(stages[0].training, "");
  assert.match(stages[1].training, /train Journeyman/);
  assert.deepEqual(stages.map(function totals(stage) { return [stage.cost, stage.runningTotal]; }), [[50, 50], [50, 100]]);
  assert.equal(stages[0].materials[0].bought, true);
  assert.equal(stages[1].materials[0].bought, false);
  assert.deepEqual(shoppingRows(stages).map(function row(entry) { return [entry.itemId, entry.quantity, entry.cost]; }), [[LINEN, "5×", 50]]);
  assert.equal(costStillToBuy(stages), 50);
});

test("a saved plan shows today's prices for its steps, stages and total, and its own prices without TSM", function showsTodaysPrices() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  state.tsm = auctionHouse({ [LINEN]: auction(20) });
  let stages = stageRows(saved, null, character);
  assert.deepEqual(stages.map(function totals(stage) { return [stage.cost, stage.runningTotal]; }), [[100, 100], [100, 200]]);
  assert.deepEqual(stages.map(function stepCost(stage) { return stage.steps[0].step.cost; }), [100, 100]);
  assert.equal(guideSummary(saved, stages).total, 200);
  assert.match(guideSummary(saved, stages).made, /^Planned .* · today's prices$/);
  state.tsm = null;
  stages = stageRows(saved, null, character);
  assert.deepEqual(stages.map(function totals(stage) { return [stage.cost, stage.runningTotal]; }), [[50, 50], [50, 100]]);
  assert.match(guideSummary(saved, stages).made, /^Prices from /);
});

function setUpCheapAndPaidBackCrafts(paidBackPrice: number): Character {
  return setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(40), [WOOL]: auction(paidBackPrice) }
  });
}

test("counts the money back for what you make: a craft that costs a little more but sells back for more wins, and the stages and total show it", function countsMoneyBack() {
  const character = setUpCheapAndPaidBackCrafts(42);
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [30, 1, 10, ""] };
  try {
    const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
    assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
    assert.equal(guide.moneyBack, 300);
    assert.equal(netCost(guide), guide.total - 300);
    const saved = savedPlan(guide);
    const stages = stageRows(saved, null, character);
    assert.deepEqual(stages.map(function totals(stage) { return [stage.cost, stage.moneyBack, stage.runningTotal]; }), [[210, 150, 60], [210, 150, 120]]);
    assert.deepEqual(stages[0].steps[0].moneyBack, { total: 150, label: "Money back (vendor)", net: 60, detail: "5 × about 30c: vendor 30c", hover: "Cost 2s 10c · Money back (vendor) 1s 50c · Net 60c\n5 × about 30c: vendor 30c" });
    assert.equal(guideSummary(saved, stages).moneyBack, 300);
    window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [90, 1, 10, ""] };
    assert.equal(stageRows(saved, null, character)[0].steps[0].moneyBack?.hover, "Cost 2s 10c · Money back (vendor) 4s 50c · +2s 40c back\n5 × about 90c: vendor 90c");
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("the money back counts every item a craft makes, over all the steps shown as one", function countsEveryItemMade() {
  const character = setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 2, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(40) }
  });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [30, 1, 10, ""] };
  function moneyBackOfSteps(steps: GuideStep[]): (number | undefined)[] {
    return stageRows(savedPlan(guideOf({ from: 10, to: 18, steps: steps })), null, character)[0].steps.map(function totalOf(row) { return row.moneyBack?.total; });
  }
  const first = guideStep({ recipeId: 1, itemId: 100, from: 10, to: 15, crafts: 5, makes: 2, cost: 200, reagents: [[LINEN, 1]] });
  const second = Object.assign({}, first, { from: 15, to: 18, crafts: 3, cost: 120 });
  try {
    assert.deepEqual(moneyBackOfSteps([first]), [10 * 30]);
    assert.deepEqual(moneyBackOfSteps([first, second]), [16 * 30]);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("easy leveling spends more when a vendor pays it back", function spendsMoreForMoneyBack() {
  setUpCheapAndPaidBackCrafts(51);
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [30, 1, 10, ""] };
  try {
    const easy = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
    assert.deepEqual(easy.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
    assert.equal(easy.total, 510);
    assert.equal(netCost(easy), 210);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("easy leveling and profit spend extra only when that saves at least a third of it", function refusesPoorTrades() {
  setUpCheapAndPaidBackCrafts(48);
  try {
    for (const countsAuctionSales of [false, true]) {
      const options = { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [], countsAuctionSales: countsAuctionSales };
      window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [10, 1, 10, ""] };
      const poorTrade = buildGuide("Tailoring", 70, 80, options, currentSupply());
      assert.deepEqual(poorTrade.steps.map(function recipeOf(step) { return step.recipeId; }), [1, 1]);
      assert.equal(netCost(poorTrade), 400);
      window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [11, 1, 10, ""] };
      const fairTrade = buildGuide("Tailoring", 70, 80, options, currentSupply());
      assert.deepEqual(fairTrade.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
      assert.equal(netCost(fairTrade), 370);
    }
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

function guideOfThreeCrafts(levels: ProfessionData["levels"], prices: [number, number], vendorPrices: [number, number], countsAuctionSales: boolean): Guide {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: levels,
    prices: { [LINEN]: auction(1000), [WOOL]: auction(prices[0]), [BOLT]: auction(prices[1]) }
  });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [vendorPrices[0], 1, 10, ""], 102: [vendorPrices[1], 1, 10, ""] };
  try {
    return buildGuide("Tailoring", 80, 100, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [], countsAuctionSales: countsAuctionSales }, currentSupply());
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
}

test("easy leveling and profit refuse a poor trade on one step even when another step makes a good one", function judgesEachStep() {
  for (const countsAuctionSales of [false, true]) {
    const guide = guideOfThreeCrafts({ 1: [1, 120, 130, 140], 2: [1, 90, 90, 90], 3: [90, 120, 130, 140] }, [1240, 1240], [260, 480], countsAuctionSales);
    assert.deepEqual(stepSpans(guide), [[1, 80, 90], [3, 90, 100]]);
    assert.equal(guide.total, 22400);
    assert.equal(netCost(guide), 17600);
  }
});

test("easy leveling takes the craft that pays back most, however much more it spends than the cheapest plan", function hasNoSpendLimit() {
  const easy = guideOfThreeCrafts({ 1: [1, 120, 130, 140], 2: [1, 120, 130, 140], 3: [1, 120, 130, 140] }, [1200, 1400], [500, 800], false);
  assert.deepEqual(stepSpans(easy), [[3, 80, 100]]);
  assert.equal(easy.total, 28000);
  assert.equal(netCost(easy), 12000);
});

test("a recipe that gives a point less than one craft in ten is passed over, unless nothing else gives points", function passesOverRareSkillUps() {
  const data: ProfessionData = {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 60, 80, 100], 2: [1, 150, 170, 190] },
    prices: { [LINEN]: auction(1), [WOOL]: auction(100) }
  };
  setUp(data);
  const withBoth = buildGuide("Tailoring", 97, 99, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepSpans(withBoth), [[2, 97, 99]]);
  assert.equal(withBoth.total, 200);
  setUp(data);
  const withOne = buildGuide("Tailoring", 97, 99, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [], skippedRecipeIds: [2] }, currentSupply());
  assert.deepEqual(stepSpans(withOne), [[1, 97, 99]]);
  assert.equal(withOne.stuckAt, null);
  setUp(data);
  const stillOften = buildGuide("Tailoring", 94, 96, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepSpans(stillOften), [[1, 94, 96]]);
});

test("profit spends more to sell on the auction house only when the sales save at least a third of it", function refusesPoorSales() {
  setUpCheapAndPaidBackCrafts(140);
  const options = { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [], countsAuctionSales: true };
  state.tsm = auctionHouse({ [LINEN]: auction(40), [WOOL]: auction(140), 101: auction(120) }, { saleRates: { 101: 1 }, soldPerDay: { 101: 50 } });
  const poorSales = buildGuide("Tailoring", 70, 80, options, currentSupply());
  assert.equal(poorSales.total, 400);
  assert.equal(netCost(poorSales), 400);
  state.tsm = auctionHouse({ [LINEN]: auction(40), [WOOL]: auction(140), 101: auction(160) }, { saleRates: { 101: 1 }, soldPerDay: { 101: 50 } });
  const goodSales = buildGuide("Tailoring", 70, 80, options, currentSupply());
  assert.equal(goodSales.total, 1400);
  assert.equal(netCost(goodSales), 1400 - 10 * 152);
});

test("makes only about a day's sales of an item to sell, then switches to what pays back without the auction house", function makesADaysSales() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: {}
  });
  state.tsm = auctionHouse({ [LINEN]: auction(40), [WOOL]: auction(45), 100: auction(100) }, { saleRates: { 100: 1 }, soldPerDay: { 100: 2 } });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [30, 1, 10, ""] };
  try {
    const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [], countsAuctionSales: true }, currentSupply());
    assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to, step.crafts]; }), [[1, 70, 72, 2], [2, 72, 75, 3], [2, 75, 80, 5]]);
    assert.equal(guide.moneyBack, 2 * 95 + 8 * 30);
    assert.equal(netCost(guide), 2 * 40 + 8 * 45 - (2 * 95 + 8 * 30));
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("after prices change, says how much a new plan from your current skill would save, and stays quiet otherwise", function hintsAtNewPlan() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(300), [WOOL]: auction(3000) }
  });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [1, 2] }];
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  assert.equal(newPlanHint(saved, character, 70), null);
  state.tsm = auctionHouse({ [LINEN]: auction(3000), [WOOL]: auction(300) });
  state.wowFolderConnected = true;
  assert.equal(newPlanHint(saved, character, 70), null, "while the folder is still being read");
  state.folderRead = true;
  assert.deepEqual(newPlanHint(saved, character, 70), { from: 70, text: "A new plan from 70 would cost about 2g 70s less with today's prices, counting the money back." });
  assert.equal(newPlanHint(saved, character, 75)?.text, "A new plan from 75 would cost about 1g 35s less with today's prices, counting the money back.");
  state.tsm = auctionHouse({ [LINEN]: auction(320), [WOOL]: auction(3000) });
  assert.equal(newPlanHint(saved, character, 70), null);
});

test("the new-plan hint follows Questie, which says what vendors sell", function hintFollowsQuestie() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(3000), [WOOL]: auction(30000) }
  });
  window.FOREVER_CRAFTING_ITEMS[WOOL].vendorPrice = 300;
  state.questie = null;
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [1, 2] }];
  const saved = savedPlan(buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  assert.equal(newPlanHint(saved, character, 70), null);
  state.questie = questieDetails({ items: { [WOOL]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 2g 70s less with today's prices, counting the money back.");
});

const LINEN_OR_WOOL: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
    { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
  ],
  levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(300), [WOOL]: auction(200) }
};

test("a skipped recipe stays out of the plan even when the character knows it", function skipsKnownRecipe() {
  setUp(LINEN_OR_WOOL);
  const options = { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] };
  assert.deepEqual(usedRecipeIds(buildGuide("Tailoring", 70, 80, options, currentSupply())), [2]);
  const skipped = buildGuide("Tailoring", 70, 80, Object.assign({ skippedRecipeIds: [2] }, options), currentSupply());
  assert.deepEqual(usedRecipeIds(skipped), [1]);
});

test("skipping a step part-way remakes the plan from your skill, not from the plan's start", async function skipsFromSkill() {
  const character = setUp(LINEN_OR_WOOL);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [1, 2] }];
  character.professionGuides = { Tailoring: savedPlan(buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply())) };
  await skipRecipe(character.professionGuides.Tailoring, 2);
  const remade = character.professionGuides.Tailoring.guide;
  assert.deepEqual([remade.from, remade.to, usedRecipeIds(remade)], [75, 80, [1]]);
});

function usedRecipeIds(guide: Guide): number[] {
  return Array.from(new Set(guide.steps.map(function idOf(step) { return step.recipeId; })));
}

function stepSpans(guide: Guide): number[][] {
  return guide.steps.map(function span(step) {
    return [step.recipeId, step.from, step.to];
  });
}

function startTailoringAt70(character: Character): void {
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [1, 2] }];
  guideForm.profession = "Tailoring";
  guideForm.from = 70;
  guideForm.to = 80;
}

function woolPlanWithAlt(woolPrice: number, altWool: number): [string[], number[]] {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [WOOL]: altWool } })]);
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(woolPrice * 2), [WOOL]: auction(woolPrice) }, inventory: inventory }));
  const guide = buildGuide("Tailoring", 70, 100, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  const mailers = otherCharacterTaking(stages, character, []).map(function nameOf(group) { return group.character; });
  return [mailers, shoppingRows(stages).map(function countOf(row) { return row.count; })];
}

test("an alt is left out of a plan when its mail saves less than 1g and less than a tenth of what the plan costs", function leavesOutSmallMails() {
  assert.deepEqual(woolPlanWithAlt(200, 1), [[], [30]], "1 wool for 2s, less its postage, against a plan of 60s");
  assert.deepEqual(woolPlanWithAlt(200, 5), [["Alt"], [25]], "5 wool save a tenth of what the plan costs");
  assert.deepEqual(woolPlanWithAlt(20000, 1), [["Alt"], [29]], "1 wool for 2g saves more than 1g");
});

test("an alt left out for a small mail stays out once you hold what the list asked for", function smallMailStaysOut() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 100, 110, 120], 5: [1, 10, 20, 30] },
    prices: { [LINEN]: auction(200) },
    inventory: inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [BOLT]: 2 } })])
  });
  const saved = savedPlan(guideOf({ from: 70, to: 100, steps: [guideStep({ recipeId: 1, itemId: 100, from: 70, to: 100, crafts: 30, cost: 30 * 200, reagents: [[BOLT, 1]], makes: 1 })] }));
  const before = stageRows(saved, 70, character);
  assert.deepEqual([before[0].toBuy.map(function countOf(line) { return line.quantity; }), otherCharacterTaking(before, character, [])], [[30], []]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 30 } }), inventoryCharacter("Alt", { bags: { [BOLT]: 2 } })]);
  const after = stageRows(saved, 70, character);
  assert.deepEqual([after[0].toBuy, otherCharacterTaking(after, character, [])], [[], []]);
});

function tailoringSearches(linenPrice: number, woolPrice: number, alts: Record<string, Record<string, number>>): [number[], number, number] {
  const holders = Object.keys(alts).map(function holderOf(name) { return inventoryCharacter(name, { bags: alts[name] }); });
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { inventory: inventoryOf([inventoryCharacter("Test Hero", {})].concat(holders)) }));
  state.tsm = auctionHouse({ [LINEN]: auction(linenPrice), [WOOL]: auction(woolPrice) }, { saleRates: { [LINEN]: 1, [WOOL]: 1 }, soldPerDay: { [LINEN]: 100, [WOOL]: 100 } });
  let searches = 0;
  const countingBuilder: typeof buildGuide = function countingBuilder(profession, from, to, options, supply) {
    searches += 1;
    return buildGuideCheckingPatterns(profession, from, to, options, supply);
  };
  const guide = guideWithoutSmallMails(character, { profession: "Tailoring", from: 70, to: 100, usesCooldowns: false, countsAuctionSales: false, workingOvertimeRank: 0, skippedRecipeIds: [] }, null, planSupply({}), countingBuilder);
  return [usedRecipeIds(guide), guide.heldUsed || 0, searches];
}

test("the pattern search runs once, without the alts whose mail a plain plan already shows to be too small", function searchesOnceWithoutSmallMails() {
  assert.deepEqual(tailoringSearches(300, 200, { "Alt": { [WOOL]: 1 } }), [[2], 0, 1]);
});

test("a new plan counts no stock of an alt whose mail only turns out too small once another alt is left out", function checksSmallMailsAgain() {
  assert.deepEqual(tailoringSearches(1000, 999, { "Alt Wool": { [WOOL]: 1 }, "Alt Linen": { [LINEN]: 1 } }), [[2], 0, 2]);
});

test("an alt's mail is weighed against the steps still to do, not the ones already done", function weighsOpenSteps() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [WOOL]: 5 } })]);
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [WOOL]: auction(200) }, inventory: inventory }));
  const done = guideStep({ recipeId: 2, itemId: 101, from: 10, to: 70, crafts: 60, cost: 100000, reagents: [[WOOL, 1]] });
  const open = guideStep({ recipeId: 2, itemId: 101, from: 70, to: 100, crafts: 30, cost: 6000, reagents: [[WOOL, 1]] });
  const stages = stageRows(savedPlan(guideOf({ from: 10, to: 100, steps: [done, open] })), 70, character);
  assert.deepEqual(otherCharacterTaking(stages, character, []).map(function nameOf(group) { return group.character; }), ["Alt"]);
});

test("a material's owners leave out an alt whose mail saves too little, as its count does", function hoverLeavesOutSmallMails() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [WOOL]: 1 } })]);
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { inventory: inventory }));
  const guide = buildGuide("Tailoring", 70, 100, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0].materialTree[0];
  assert.deepEqual([row.count, row.owners.lines.map(function textOf(line) { return line.text; })], ["0 / 5 ×", ["None of your characters has any."]]);
});

test("the owners of a first craft made for two steps leave out that alt too", function mergedHoverLeavesOutSmallMails() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 7, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 100, 110, 120], 2: [1, 100, 110, 120] },
    prices: { [LINEN]: auction(200) },
    inventory: inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [LINEN]: 1 } })])
  });
  const step = { from: 10, to: 20, crafts: 10, cost: 2000, makes: 1, reagents: [[BOLT, 1]] as [number, number][] };
  const steps = [guideStep(Object.assign({ recipeId: 1, itemId: 100 }, step)), guideStep(Object.assign({ recipeId: 2, itemId: 101 }, step, { from: 20, to: 30 }))];
  const row = stageRows(savedPlan(guideOf({ from: 10, to: 30, steps: steps })), null, character)[0].steps[0].firstCrafts[0].materialTree[0];
  assert.deepEqual([row.count, row.owners.lines.map(function textOf(line) { return line.text; })], ["0 / 20 ×", ["None of your characters has any."]]);
});

test("a new plan isn't shaped by what an alt holds when mailing it saves too little", async function plansWithoutSmallMails() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { inventory: inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [LINEN]: 2 } })]) }));
  startTailoringAt70(character);
  guideForm.to = 110;
  await makeGuide(planAsked(), "easy");
  assert.deepEqual(stepSpans(tailoringGuide(character, "easy").guide), [[2, 70, 75], [2, 75, 110]]);
});

test("a new plan still counts a pattern held by an alt whose materials aren't worth mailing", async function keepsLeftOutAltsPattern() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt", { bags: { [LINEN]: 2, [PATTERN]: 1 } })]);
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 150, 160, 170], 2: [1, 150, 160, 170] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(200), [PATTERN]: auction(50000) },
    inventory: inventory
  });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [2] }];
  guideForm.profession = "Tailoring";
  guideForm.from = 75;
  guideForm.to = 150;
  await makeGuide(planAsked(), "easy");
  assert.deepEqual(stepSpans(tailoringGuide(character, "easy").guide), [[1, 75, 150]]);
});

test("a new plan uses what your characters hold in bags, bank and mailbox before buying", async function usesHeldMaterials() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 4 } }), inventoryCharacter("Alt", { mail: { [LINEN]: 3 } })]) }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  assert.deepEqual(stepSpans(tailoringGuide(character, "easy").guide), [[1, 70, 75], [1, 75, 77], [2, 77, 80]]);
  state.tsm = auctionHouse(LINEN_OR_WOOL.prices, { saleRates: { [LINEN]: 1 }, soldPerDay: { [LINEN]: 100 } });
  await makeGuide(planAsked(), "easy");
  assert.deepEqual(stepSpans(tailoringGuide(character, "easy").guide), [[2, 70, 75], [2, 75, 80]]);
  state.tsm = auctionHouse(LINEN_OR_WOOL.prices);
  state.inventory = null;
  await makeGuide(planAsked(), "easy");
  assert.deepEqual(stepSpans(tailoringGuide(character, "easy").guide), [[2, 70, 75], [2, 75, 80]]);
});

test("a new plan is only suggested when it saves on what you still have to buy, counting what you hold", async function countsHeldInHint() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(300), [WOOL]: auction(3000) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  assert.deepEqual(stepSpans(saved.guide), [[1, 70, 75], [1, 75, 80]]);
  state.tsm = auctionHouse({ [LINEN]: auction(3000), [WOOL]: auction(300) });
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 10 } })]);
  assert.equal(newPlanHint(saved, character, 70), null);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 5 } })]);
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 1g 35s less with today's prices, counting the money back.");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 10 } })]);
  state.tsm = auctionHouse({ [LINEN]: auction(3000), [WOOL]: auction(300) }, { saleRates: { [LINEN]: 1 }, soldPerDay: { [LINEN]: 100 } });
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 2g 55s less with today's prices, counting the money back.");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero")]);
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 2g 70s less with today's prices, counting the money back.");
});

test("the tab counts what you hold at what it would sell for, as the new-plan hint does, so a remade plan's tab drops by what the hint said", async function tabsCountHeldAtSaleValue() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(3000), [WOOL]: auction(1500) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const old = tailoringGuide(character, "easy");
  assert.deepEqual(stepSpans(old.guide), [[2, 70, 75], [2, 75, 80]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [LINEN]: 10 } })]);
  const before = planTotals(old, 70, character);
  assert.equal(before.total - before.moneyBack, 10 * 1500);
  assert.equal(newPlanHint(old, character, 70)?.text, "A new plan from 70 would cost about 1g 50s less with today's prices, counting the money back.");
  await remakeFromSkill(old, 70);
  const after = planTotals(tailoringGuide(character, "easy"), 70, character);
  assert.equal(after.total - after.moneyBack, 10 * 1500 - 15000);
});

test("a finished step costs what it bought at today's prices and leaves what you hold to the steps still to do, which take its parts first", function pricesFinishedStepsAtMarket() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 1], [LINEN, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: {},
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [BOLT]: 5, [LINEN]: 5 } })])
  });
  state.tsm = auctionHouse({ [LINEN]: auction(10), [BOLT]: auction(100) }, { saleRates: { [BOLT]: 1 }, soldPerDay: { [BOLT]: 100 } });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [1, 2] }];
  const saved = savedPlan(guideOf({ from: 70, to: 80, steps: [
    guideStep({ recipeId: 1, itemId: BOLT, from: 70, to: 75, crafts: 5, cost: 100, makes: 1, reagents: [[LINEN, 2]] }),
    guideStep({ recipeId: 2, itemId: 101, from: 75, to: 80, crafts: 5, cost: 550, makes: 1, reagents: [[BOLT, 1], [LINEN, 1]] })
  ] }));
  assert.deepEqual(stageRows(saved, 75, character).map(function costOf(stage) { return stage.cost; }), [5 * 2 * 10, 0]);
  assert.deepEqual(planTotals(saved, 75, character), { total: 5 * 2 * 10, moneyBack: 0, salesBack: 0 });
});

test("a saved plan crafts a part from materials you hold when that costs less than buying it, even when buying is a little cheaper at market prices", function craftsPartsFromHeldMaterials() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(60), [BOLT]: auction(110) },
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 20 } })])
  });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [1, 2] }];
  const saved = savedPlan(guideOf({ from: 75, to: 80, steps: [
    guideStep({ recipeId: 2, itemId: 101, from: 75, to: 80, crafts: 5, cost: 550, makes: 1, reagents: [[BOLT, 1]] })
  ] }));
  const stage = stageRows(saved, 75, character)[0];
  assert.deepEqual(stage.materials.map(function itemOf(row) { return row.itemId; }), [], "no bolts to buy: your linen makes them");
  assert.equal(stage.stillToBuy, 0);
  state.inventory = null;
  assert.deepEqual(stageRows(saved, 75, character)[0].materials.map(function itemOf(row) { return row.itemId; }), [BOLT], "without linen in your bags, buying the bolts is cheaper");
});

function setUpSmeltedBolts(linenPrice: number, boltPrice: number): Character {
  const character = setUp({
    recipes: [
      { id: 5, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 5: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(linenPrice), [BOLT]: auction(boltPrice) }
  });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [2] }, { name: "Mining", skillPoints: 75, recipeIds: [5] }];
  return character;
}

function boltsPlan(): SavedGuide {
  return savedPlan(guideOf({ from: 75, to: 80, steps: [guideStep({ recipeId: 2, itemId: 101, from: 75, to: 80, crafts: 5, cost: 500, makes: 1, reagents: [[BOLT, 1]] })] }));
}

function planRouteSaving(saved: SavedGuide, character: Character) {
  const stages = stageRows(saved, 75, character);
  return routeSavingOf(planRouteSwitch(saved, stages, 75, character), costStillToBuy(stages));
}

function boughtItems(saved: SavedGuide, character: Character): number[] {
  return stageRows(saved, 75, character)[0].materials.map(function itemOf(row) { return row.itemId; });
}

test("a plan keeps how it gets each material when prices move, until you switch it", function keepsRoutes() {
  const character = setUpSmeltedBolts(1000, 5000);
  const saved = boltsPlan();
  saved.stepRoutes = materialRoutes(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide));
  assert.deepEqual(saved.stepRoutes, { 0: { [BOLT]: "craft" } });
  state.tsm = auctionHouse({ [LINEN]: auction(5000), [BOLT]: auction(6000) });
  assert.deepEqual(boughtItems(saved, character), [LINEN], "still smelts the bolts, as planned");
  const saving = planRouteSaving(saved, character);
  assert.equal(saving?.text, "Prices moved: buying 1 material now saves 2g.");
  saved.materialChoices = { [LINEN]: "ah" };
  switchRoutes(saved, saving?.choices || {});
  assert.deepEqual(boughtItems(saved, character), [BOLT]);
  assert.deepEqual([saved.stepRoutes, saved.materialChoices], [{ 0: { [BOLT]: "ah" } }, { [LINEN]: "ah" }], "a switch changes the plan's saved way, not your own picks");
  assert.equal(planRouteSaving(saved, character), null);
});

test("a material you chose by hand wins over the way the plan saved", function clickWinsOverRoute() {
  const character = setUpSmeltedBolts(1000, 5000);
  const saved = Object.assign(boltsPlan(), { stepRoutes: { 0: { [BOLT]: "craft" } }, materialChoices: { [BOLT]: "ah" } });
  assert.deepEqual(boughtItems(saved, character), [BOLT]);
});

function twoBoltSteps(): { character: Character; saved: SavedGuide } {
  const character = setUpSmeltedBolts(6000, 9000);
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.concat([{ id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }]);
  window.FOREVER_RECIPE_LEVELS = Object.assign({}, window.FOREVER_RECIPE_LEVELS, { 3: [1, 100, 120, 140] });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 75, recipeIds: [2, 3] }, { name: "Mining", skillPoints: 75, recipeIds: [5] }];
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 20 } })]);
  const saved = savedPlan(guideOf({ from: 75, to: 85, steps: [
    guideStep({ recipeId: 2, itemId: 101, from: 75, to: 80, crafts: 10, cost: 0, makes: 1, reagents: [[BOLT, 1]] }),
    guideStep({ recipeId: 3, itemId: 102, from: 80, to: 85, crafts: 10, cost: 90000, makes: 1, reagents: [[BOLT, 1]] })
  ] }));
  return { character: character, saved: saved };
}

test("a new plan keeps the way it chose at each step, so it costs what the planner chose", function routesPerStep() {
  const { character, saved } = twoBoltSteps();
  const chosen = planTotals(saved, 75, character);
  assert.equal(chosen.total, 90000, "the first step smelts your linen, the second buys its bolts");
  saved.stepRoutes = materialRoutes(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide));
  assert.deepEqual(saved.stepRoutes, { 0: { [BOLT]: "craft" }, 1: { [BOLT]: "ah" } });
  assert.deepEqual(planTotals(saved, 75, character), chosen);
  assert.equal(planRouteSaving(saved, character), null);
});

test("a list you bought in full never opens again when an earlier step crafts what a later one buys", function boughtListStaysClosed() {
  const { character, saved } = twoBoltSteps();
  saved.stepRoutes = { 0: { [BOLT]: "craft" }, 1: { [BOLT]: "ah" } };
  assert.deepEqual(stageRows(saved, 75, character)[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[BOLT, "10×"]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 20, [BOLT]: 10 } })]);
  assert.deepEqual(boughtItems(saved, character), [], "the first step takes the bought bolts, so your linen makes the second step's");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 20 } })]);
  assert.deepEqual(stageRows(saved, 80, character)[0].materials, [], "also once the first step has used them up");
});

test("prices never switch a saved craft, or a saved buy before the step that crafts", function keepsOtherSavedWays() {
  const { character, saved } = twoBoltSteps();
  state.inventory = null;
  saved.stepRoutes = { 0: { [BOLT]: "craft" }, 1: { [BOLT]: "craft" } };
  assert.deepEqual(stageRows(saved, 75, character)[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "40×"]], "though bolts are cheaper to buy");
  state.tsm = auctionHouse({ [LINEN]: auction(1000), [BOLT]: auction(9000) });
  saved.stepRoutes = { 0: { [BOLT]: "ah" }, 1: { [BOLT]: "craft" } };
  assert.deepEqual(stageRows(saved, 75, character)[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[BOLT, "10×"], [LINEN, "20×"]], "though bolts are cheaper to craft");
});

function boltWays(saved: SavedGuide, character: Character): string[] {
  const ways: string[] = [];
  for (const plan of planSteps(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide)).steps[0].plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (node.itemId === BOLT && node.craftCount > 0) {
        ways.push("craft");
      } else if (node.itemId === BOLT) {
        ways.push("buy");
      }
    }
  }
  return ways;
}

test("a step whose nodes of one material went different ways saves no way for it", function disagreeingNodes() {
  const { character, saved } = twoBoltSteps();
  saved.guide.steps = [guideStep({ recipeId: 2, itemId: 101, from: 75, to: 85, crafts: 10, cost: 90000, makes: 1, reagents: [[BOLT, 1]], extraCrafts: [[102, 10]] })];
  assert.deepEqual(boltWays(saved, character), ["craft", "buy"], "your linen smelts the first bolts, the rest are bought");
  assert.deepEqual(materialRoutes(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide)), {});
});

function costlyBoltsPlan(): SavedGuide {
  return savedPlan(guideOf({ from: 100, to: 115, steps: [guideStep({ recipeId: 2, itemId: 101, from: 100, to: 115, crafts: 19, cost: 380000, unitCost: 20000, makes: 1, color: "yellow", reagents: [[BOLT, 1]] })] }));
}

function laterBolts(saved: SavedGuide, context: CrafterContext): [number, number] {
  const node = planSteps(saved, context, planSupply(saved.guide)).steps[0].laterPlans[0].root;
  return [node.craftCount, node.buyQuantity];
}

test("a step bought in two batches whose batches get a material different ways saves no way for it", function batchesDisagree() {
  const character = setUpSmeltedBolts(6000, 9000);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 34 } })]);
  const context = crafterContext(character, "Tailoring", 100, []);
  const saved = costlyBoltsPlan();
  const chosen = planTotals(saved, 100, character);
  assert.deepEqual(laterBolts(saved, context), [0, 2], "your linen smelts the first batch's bolts, the later batch buys them");
  saved.stepRoutes = materialRoutes(saved, context, planSupply(saved.guide));
  assert.deepEqual(saved.stepRoutes, {});
  assert.deepEqual(planTotals(saved, 100, character), chosen);
});

test("a way only the later batch needs is saved too, so prices never switch it", function keepsLaterBatchRoute() {
  const character = setUpSmeltedBolts(1000, 5000);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [BOLT]: 17 } })]);
  const context = crafterContext(character, "Tailoring", 100, []);
  const saved = costlyBoltsPlan();
  saved.stepRoutes = materialRoutes(saved, context, planSupply(saved.guide));
  assert.deepEqual(saved.stepRoutes, { 0: { [BOLT]: "craft" } });
  state.tsm = auctionHouse({ [LINEN]: auction(5000), [BOLT]: auction(6000) });
  assert.deepEqual(laterBolts(saved, context), [2, 0]);
});

test("a later batch never offers a craft none of your characters can make", function laterBatchOffersNoUnknownCraft() {
  const character = setUpSmeltedBolts(1000, 5000);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 100, recipeIds: [2] }];
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [BOLT]: 17 } })]);
  const saved = costlyBoltsPlan();
  assert.deepEqual(laterBolts(saved, crafterContext(character, "Tailoring", 100, [])), [0, 2]);
  assert.deepEqual(stageRows(saved, 100, character)[0].cheaperRoutes, { estimate: 0, choices: {} });
});

test("a step's cooldown note counts the later batch's crafts too", function countsLaterBatchCooldowns() {
  const character = setUpSmeltedBolts(1000, 5000);
  window.FOREVER_RECIPES = window.FOREVER_RECIPES.map(function withCooldown(recipe) {
    if (recipe.itemId === BOLT) {
      return Object.assign({}, recipe, { cooldown: 3600 });
    }
    return recipe;
  });
  const saved = costlyBoltsPlan();
  saved.guide.usesCooldowns = true;
  const planned = planSteps(saved, crafterContext(character, "Tailoring", 100, []), planSupply(saved.guide)).steps[0];
  assert.deepEqual([planned.firstBatch, planned.parts[0].cooldowns.crafts], [17, 19]);
});

test("a switch offers what planning again with it saves, and never flips back", function switchSavesWhatReplanningSaves() {
  const { character, saved } = twoBoltSteps();
  saved.stepRoutes = { 0: { [BOLT]: "ah" }, 1: { [BOLT]: "ah" } };
  assert.equal(planTotals(saved, 75, character).total, 180000);
  const saving = planRouteSaving(saved, character);
  assert.equal(saving?.text, "Prices moved: crafting 1 material yourself now saves 9g.", "your linen smelts one step's bolts, not both steps'");
  switchRoutes(saved, saving?.choices || {});
  assert.deepEqual(saved.stepRoutes, { 0: { [BOLT]: "craft" }, 1: { [BOLT]: "ah" } });
  assert.equal(planTotals(saved, 75, character).total, 90000);
  assert.equal(planRouteSaving(saved, character), null);
});

test("a price move whose ways can't save enough by themselves never plans the whole plan again", function smallMovesSkipReplanning() {
  const character = setUpSmeltedBolts(1000, 5000);
  const saved = boltsPlan();
  saved.stepRoutes = materialRoutes(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide));
  state.tsm = auctionHouse({ [LINEN]: auction(2510), [BOLT]: auction(5000) });
  const stages = stageRows(saved, 75, character);
  assert.deepEqual(stages[0].cheaperRoutes, { estimate: 100, choices: { 0: { [BOLT]: "ah" } } });
  assert.deepEqual(planRouteSwitch(saved, stages, 75, character), { saving: 0, choices: {} });
});

test("your own pick is never read as a moved price, and a switch keeps it", function picksAreNotMovedPrices() {
  const character = setUpSmeltedBolts(1000, 5000);
  const saved = boltsPlan();
  saved.stepRoutes = materialRoutes(saved, crafterContext(character, "Tailoring", 75, []), planSupply(saved.guide));
  saved.materialChoices = { [BOLT]: "ah" };
  assert.equal(planRouteSaving(saved, character), null, "buying the bolts is your own choice, not a price move");
  switchRoutes(saved, { 0: { [BOLT]: "craft" } });
  assert.deepEqual(saved.materialChoices, { [BOLT]: "ah" });
});

test("the plan says a cheaper way exists only when it saves at least 1g and a tenth of what is left to buy", function routeSavingBar() {
  assert.equal(routeSavingOf({ saving: 9999, choices: { 0: { 1: "craft" } } }, 0), null);
  assert.equal(routeSavingOf({ saving: 15000, choices: { 0: { 1: "craft" } } }, 200000), null);
  assert.equal(routeSavingOf({ saving: 20000, choices: { 0: { 1: "craft" }, 1: { 1: "craft", 2: "craft" } } }, 100000)?.text, "Prices moved: crafting 2 materials yourself now saves 2g.");
  assert.equal(routeSavingOf({ saving: 20000, choices: { 0: { 1: "craft", 2: "ah" } } }, 100000)?.text, "Prices moved: getting 2 materials another way now saves 2g.");
});

test("no new plan is suggested when it saves more than 1g but less than a tenth of what is left", async function hintNeedsATenth() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(29000), [WOOL]: auction(30000) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  assert.deepEqual(usedRecipeIds(saved.guide), [1]);
  state.tsm = auctionHouse({ [LINEN]: auction(30000), [WOOL]: auction(28000) });
  assert.equal(newPlanHint(saved, character, 70), null);
  state.tsm = auctionHouse({ [LINEN]: auction(30000), [WOOL]: auction(26000) });
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 4g less with today's prices, counting the money back.");
});

test("a new plan from your skill plans with the Working Overtime rank the addon read last, not the old plan's", async function remakesWithCurrentRank() {
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  state.snapshots[character.slug].perks = { "Working Overtime": 2 };
  await makeGuide(planAsked(), "easy");
  const old = tailoringGuide(character, "easy");
  assert.equal(old.guide.workingOvertimeRank, 2);
  state.snapshots[character.slug].perks = { "Working Overtime": 3 };
  await remakeFromSkill(old, 70);
  assert.equal(tailoringGuide(character, "easy").guide.workingOvertimeRank, 3);
  await skipRecipe(tailoringGuide(character, "easy"), 2);
  assert.equal(tailoringGuide(character, "easy").guide.workingOvertimeRank, 3);
});

test("a rank your character has already trained costs nothing and gets no training line", async function skipsTrainedRank() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { levels: { 1: [1, 300, 310, 320] }, trainingCosts: { recipes: {}, ranks: { Tailoring: { Artisan: 5000 } } } }));
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 210, maxSkillPoints: 300, recipeIds: [1] }];
  guideForm.profession = "Tailoring";
  guideForm.from = 210;
  guideForm.to = 230;
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  assert.equal(saved.guide.total, 20 * 10);
  function stagesOf(): unknown[][] {
    return stageRows(saved, 210, character).map(function rowOf(stage) {
      return [stage.title, stage.training, stage.cost, stage.requirements.length];
    });
  }
  assert.deepEqual(stagesOf(), [["Expert 210 → 225", "", 150, 0], ["Artisan 225 → 230", "", 50, 0]]);
  assert.equal(planTotals(saved, 210, character).total, 20 * 10);
  state.snapshots[character.slug].professions[0].maxSkillPoints = 225;
  assert.deepEqual(stagesOf(), [["Expert 210 → 225", "", 150, 0], ["Artisan 225 → 230", "First train Artisan (from skill 200, level 35)", 5050, 1]]);
  const untrained = stageRows(saved, 225, character)[1];
  assert.deepEqual([untrained.requirements[0].met, untrained.stillToBuy], [false, 5050], "at 225 of 225 the rank is still to train");
});

test("a partly done step counts what you hold against the crafts still to do", async function countsHeldForPartlyDoneStep() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(300), [WOOL]: auction(3000) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  state.tsm = auctionHouse({ [LINEN]: auction(30000), [WOOL]: auction(300) });
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 8 } })]);
  assert.equal(newPlanHint(saved, character, 72), null);
});

test("a recipe with a fee isn't learned because a few held materials make its next points look free", function heldStockRunsOutInLookahead() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(300), [WOOL]: auction(270) },
    trainingCosts: { recipes: { 1: 2000 }, ranks: {} }
  });
  const guide = buildGuide("Tailoring", 70, 75, { knownRecipeIds: [2], canCraft: ANYONE, ownedTools: [], held: new Map([[LINEN, 1]]) }, currentSupply());
  assert.deepEqual(stepSpans(guide), [[2, 70, 75]]);
});

test("making the suggested plan can be undone until another plan is made", async function undoesNewPlan() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(300), [WOOL]: auction(3000) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const old = tailoringGuide(character, "easy");
  toggleSteps(old, [0]);
  state.tsm = auctionHouse({ [LINEN]: auction(3000), [WOOL]: auction(300) });
  assert.equal(canUndoNewPlan(character), false);
  await remakeFromSkill(old, 70);
  assert.notEqual(tailoringGuide(character, "easy"), old);
  assert.equal(canUndoNewPlan(character), true);
  choosePlanPath("profit");
  assert.equal(canUndoNewPlan(character), false);
  choosePlanPath("easy");
  undoNewPlan();
  assert.equal(tailoringGuide(character, "easy"), old);
  assert.deepEqual(tailoringGuide(character, "easy").doneSteps, [0]);
  assert.equal(canUndoNewPlan(character), false);
  await remakeFromSkill(old, 70);
  toggleTask(tailoringGuide(character, "easy"), "trainer", false);
  assert.equal(canUndoNewPlan(character), false);
  await remakeFromSkill(tailoringGuide(character, "easy"), 70);
  await makeGuide(planAsked(), "easy");
  assert.equal(canUndoNewPlan(character), true, "a plan made over another can be undone too");
});

test("what another tab saves while a plan is being made is kept, and Undo brings back the plan as that tab left it", async function keepsOtherTabChanges() {
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const making = makeGuide(planAsked(), "easy");
  const savedByOtherTab = JSON.parse(JSON.stringify(state.settings));
  savedByOtherTab.characters[0].plans = { "druid|0": { HEAD: [{ itemId: 7 }] } };
  savedByOtherTab.characters[0].professionGuides.Tailoring.doneSteps = [0];
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(savedByOtherTab));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  await making;
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}").characters[0];
  assert.deepEqual(stored.plans, { "druid|0": { HEAD: [{ itemId: 7 }] } });
  assert.deepEqual(stored.professionGuides.Tailoring.doneSteps, [], "the new plan is saved too");
  undoNewPlan();
  assert.deepEqual(savedGuide(selectedCharacter(), "Tailoring", "easy")?.doneSteps, [0]);
  localStorage.clear();
});

test("everything other tabs save while a plan is being made is kept, also when the page takes long over the first of it", async function keepsEveryOtherTabChange() {
  startTailoringAt70(setUp(LINEN_OR_WOOL));
  const savedByOtherTab = JSON.parse(JSON.stringify(state.settings));
  function saveInOtherTab(itemId: number): void {
    savedByOtherTab.characters[0].plans = { "druid|0": { HEAD: [{ itemId: itemId }] } };
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(savedByOtherTab));
    takeChangeFromOtherTab(STORAGE_KEYS.settings);
  }
  const making = makeGuide(planAsked(), "easy");
  saveInOtherTab(7);
  setTimeout(saveInOtherTab, 70, 8);
  await making;
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}").characters[0];
  assert.deepEqual([stored.plans, Object.keys(stored.professionGuides)], [{ "druid|0": { HEAD: [{ itemId: 8 }] } }, ["Tailoring"]]);
  localStorage.clear();
});

test("a tick clicked while a plan is being made is saved after it, so it can't write over what another tab saved meanwhile", async function savesTicksAfterPlanning() {
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  function savedSteps(): number[] {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}").characters[0].professionGuides.Tailoring.doneSteps;
  }
  planning.busy = true;
  toggleSteps(tailoringGuide(character, "easy"), [0]);
  const meanwhile = savedSteps();
  planning.busy = false;
  await otherTabsSaved();
  assert.deepEqual([meanwhile, savedSteps()], [[], [0]]);
  localStorage.clear();
});

test("a character unticked while a new plan is being made stays unticked in that plan", async function keepsUntickWhilePlanning() {
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const making = makeGuide(planAsked(), "easy");
  toggleIgnoredCharacter(tailoringGuide(character, "easy"), "Alt Smith");
  await making;
  assert.deepEqual(tailoringGuide(character, "easy").ignoredCharacters, ["Alt Smith"]);
  localStorage.clear();
});

test("leaving the page right after a plan is worked out saves it, and what was clicked meanwhile", async function savesPlanWhenLeaving(context) {
  context.after(function endPlanning() { planning.busy = false; });
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  function storedGuide(): SavedGuide {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}").characters[0].professionGuides.Tailoring;
  }
  const earlier = tailoringGuide(character, "easy");
  earlier.createdAt = 1;
  planning.busy = true;
  const making = makeGuide(planAsked(), "easy");
  toggleIgnoredCharacter(earlier, "Alt Smith");
  window.dispatchEvent(new Event("pagehide"));
  await new Promise(function afterLeaving(resolve) { setImmediate(resolve); });
  assert.notEqual(storedGuide().createdAt, 1);
  assert.deepEqual(storedGuide().ignoredCharacters, ["Alt Smith"]);
  await making;
  localStorage.clear();
});

test("leaving the page while a plan is saved keeps what another tab saved meanwhile", async function keepsOtherTabWhenLeaving() {
  startTailoringAt70(setUp(LINEN_OR_WOOL));
  saveSettings();
  const making = makeGuide(planAsked(), "easy");
  const savedByOtherTab = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}");
  savedByOtherTab.lookaheadLevels = 7;
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(savedByOtherTab));
  window.dispatchEvent(new Event("pagehide"));
  await making;
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}");
  assert.deepEqual([stored.lookaheadLevels, Object.keys(stored.characters[0].professionGuides)], [7, ["Tailoring"]]);
  localStorage.clear();
});

test("a plan goes to the character and profession it was asked for, whatever is chosen while it is made", async function savesPlanWhereAsked() {
  const character = setUp(LINEN_OR_WOOL);
  addMiner("Horde");
  startTailoringAt70(character);
  const asked = planAsked();
  const making = makeGuide(asked, "easy");
  state.settings.selectedCharacterSlug = "alt-smith";
  guideForm.profession = "Cooking";
  await making;
  const alt = selectedCharacter();
  assert.deepEqual([Object.keys(character.professionGuides || {}), alt?.professionGuides], [["Tailoring"], undefined]);
  await makeGuide(asked, "profit", true);
  assert.deepEqual([character.profitGuides, alt?.profitGuides], [undefined, undefined], "the prices are another character's by now");
  const plan = tailoringGuide(character, "easy");
  await skipRecipe(plan, 2);
  await remakeFromSkill(plan, 70);
  assert.deepEqual([tailoringGuide(character, "easy"), alt?.professionGuides], [plan, undefined]);
});

test("skills no plan can use are replaced in the form by the ones the plan is made for", function showsUsedSkills() {
  setUp(LINEN_OR_WOOL);
  const seen: number[][] = [];
  for (const [from, to] of [[200, 100], ["", ""], [-3, 0], [70.5, 80.5], [400, 500], [70, 80]]) {
    Object.assign(guideForm, { from: from, to: to });
    const asked = planAsked();
    assert.deepEqual([guideForm.from, guideForm.to], [asked.from, asked.to]);
    seen.push([asked.from, asked.to]);
  }
  assert.deepEqual(seen, [[200, 201], [1, 2], [1, 2], [70, 80], [299, 300], [70, 80]]);
});

test("a plan whose character is removed while it is made is dropped", async function dropsPlanOfRemovedCharacter() {
  const character = setUp(LINEN_OR_WOOL);
  startTailoringAt70(character);
  const making = makeGuide(planAsked(), "easy");
  state.settings.characters = [];
  await making;
  assert.equal(character.professionGuides, undefined);
  assert.equal(canUndoNewPlan(character), false);
});

test("Make new plans can be undone on both tabs, and so can Remove this plan", async function undoesMadeAndRemovedPlans() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { prices: { [LINEN]: auction(300), [WOOL]: auction(3000) } }));
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  await makeGuide(planAsked(), "profit", true);
  assert.equal(canUndoNewPlan(character), false, "nothing was replaced the first time");
  const easy = tailoringGuide(character, "easy");
  const profit = tailoringGuide(character, "profit");
  toggleSteps(easy, [0]);
  await makeGuide(planAsked(), "easy");
  await makeGuide(planAsked(), "profit", true);
  assert.notEqual(tailoringGuide(character, "easy"), easy);
  choosePlanPath("profit");
  assert.equal(canUndoNewPlan(character), true);
  undoNewPlan();
  assert.equal(tailoringGuide(character, "easy"), easy);
  assert.equal(tailoringGuide(character, "profit"), profit);
  assert.deepEqual(tailoringGuide(character, "easy").doneSteps, [0]);
  choosePlanPath("easy");
  assert.equal(removedPlanNotice(character), "");
  discardGuide("Tailoring", "easy");
  assert.equal(savedGuide(character, "Tailoring", "easy"), null);
  assert.equal(removedPlanNotice(character), "Tailoring plan removed.");
  assert.equal(canUndoNewPlan(character), false);
  choosePlanPath("profit");
  assert.equal(removedPlanNotice(character), "", "the notice belongs to the tab whose plan was removed");
  choosePlanPath("easy");
  undoNewPlan();
  assert.equal(tailoringGuide(character, "easy"), easy);
  assert.equal(removedPlanNotice(character), "");
  discardGuide("Tailoring", "easy");
  toggleTask(tailoringGuide(character, "profit"), "trainer", false);
  assert.equal(removedPlanNotice(character), "", "until the plans next change");
});

test("without anything to sell back, the plan is the one it was before", function keepsPlanWithoutSales() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(40), [WOOL]: auction(45) }
  });
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 2], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [1, 1]);
  assert.equal(guide.moneyBack, 0);
});

test("a pattern is priced at today's price, and a trainer fee or a pattern no one sells keeps the plan's price", function pricesPatternsToday() {
  setUp({ recipes: [], levels: {}, prices: { [PATTERN]: auction(700) } });
  assert.equal(lessonCostToday({ recipeId: 1, itemId: 100, learnAt: 10, teachingItemId: PATTERN, cost: 500 }, null, currentSupply()), 700);
  assert.equal(lessonCostToday({ recipeId: 2, itemId: 101, learnAt: 10, teachingItemId: 9999, cost: 500 }, null, currentSupply()), 500);
  assert.equal(lessonCostToday({ recipeId: 3, itemId: 102, learnAt: 10, teachingItemId: null, cost: 300 }, null, currentSupply()), 300);
  const held = { character: "Test Hero", place: "bank", count: 1 };
  assert.equal(lessonCostToday({ recipeId: 1, itemId: 100, learnAt: 10, teachingItemId: PATTERN, cost: 500 }, held, currentSupply()), heldValueOf(PATTERN, currentSupply()));
});

test("counts trainer fees: each new trainer recipe, and each rank trained during the plan", function countsTrainerFees() {
  const character = setUp(Object.assign({ trainingCosts: { recipes: { 1: 25 }, ranks: { Tailoring: { Apprentice: 10, Journeyman: 500 } } } }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return [lesson.recipeId, lesson.cost]; }), [[1, 25]]);
  assert.equal(guide.total, 10 * 10 + 25 + 500);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages.map(function costOf(stage) { return stage.cost; }), [5 * 10 + 25, 5 * 10 + 500]);
  assert.deepEqual(stages[1].requirements.map(function rowOf(row) { return [row.key, row.cost]; }), [["training", 500]]);
  assert.deepEqual(stages[0].requirements, []);
  assert.deepEqual(stages[0].steps[0].learn.map(function rowOf(row) { return [row.range, row.cost, row.done]; }), [["at 70", 25, false]]);
  assert.equal(stages[0].steps[0].learn[0].learnable, "learnable from 1");
});

test("trainer fees not paid yet count in what's still to buy: a rank not trained yet and a trainer recipe not learned", function countsUnpaidFees() {
  const character = setUp(Object.assign({ trainingCosts: { recipes: { 1: 25 }, ranks: { Tailoring: { Journeyman: 500 } } } }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  function shopCost(stage: StageRow): number {
    const shop = stage.groups.find(function isShop(group) { return group.isShop; });
    assert.ok(shop);
    return groupSummary(shop).cost;
  }
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages.map(function stillToBuyOf(stage) { return stage.stillToBuy - shopCost(stage); }), [25, 500]);
  assert.deepEqual(stages.map(function costOf(stage) { return stage.cost; }), [5 * 10 + 25, 5 * 10 + 500]);
  toggleTask(saved, stages[0].steps[0].learn[0].tickKey, false);
  assert.equal(stageRows(saved, null, character)[0].stillToBuy - shopCost(stageRows(saved, null, character)[0]), 0);
  const trained = stageRows(saved, 76, character)[1];
  assert.equal(trained.stillToBuy, shopCost(trained));
});

test("still to buy leaves out a trainer recipe you know or no step left crafts, and a rank once a step of it is ticked", function leavesOutPaidFees() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    trainingCosts: { recipes: { 1: 25, 2: 40 }, ranks: { Tailoring: { Journeyman: 500 } } }
  }));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const first = guide.steps[0];
  assert.deepEqual([first.from, first.to], [70, 75]);
  guide.steps = [Object.assign({}, first, { to: 73, crafts: 3, cost: 30 }), Object.assign({}, first, { recipeId: 2, itemId: 101, from: 73, crafts: 2, cost: 20 })].concat(guide.steps.slice(1));
  guide.lessons = [{ recipeId: 1, itemId: 100, learnAt: 70, teachingItemId: null, cost: 25 }, { recipeId: 2, itemId: 101, learnAt: 70, teachingItemId: null, cost: 40 }];
  const saved = savedPlan(guide);
  function unpaid(stage: StageRow): number {
    const shop = stage.groups.find(function isShop(group) { return group.isShop; });
    if (shop === undefined) {
      return stage.stillToBuy;
    }
    return stage.stillToBuy - groupSummary(shop).cost;
  }
  assert.deepEqual(stageRows(saved, null, character).map(unpaid), [25 + 40, 500]);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [1] }];
  assert.equal(unpaid(stageRows(saved, null, character)[0]), 40);
  assert.equal(unpaid(stageRows(saved, 76, character)[0]), 0);
  toggleSteps(saved, stageRows(saved, null, character)[1].steps[0].indexes);
  assert.equal(unpaid(stageRows(saved, null, character)[1]), 0);
});

test("a trainer recipe you haven't learned still counts in what's still to buy while a step not done crafts it", function countsLessonStillNeeded() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { trainingCosts: { recipes: { 1: 25 }, ranks: {} } }));
  const guide = buildGuide("Tailoring", 70, 75, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const whole = guide.steps[0];
  guide.steps = [Object.assign({}, whole, { to: 72, crafts: 2, cost: 20 }), Object.assign({}, whole, { recipeId: 2, from: 72, to: 73, crafts: 1, cost: 10 }), Object.assign({}, whole, { from: 73, crafts: 2, cost: 20 })];
  guide.lessons = [{ recipeId: 1, itemId: 100, learnAt: 70, teachingItemId: null, cost: 25 }];
  const saved = savedPlan(guide, { doneSteps: [0] });
  assert.equal(stageRows(saved, null, character)[0].steps[0].learn[0].done, false);
  const stage = stageRows(saved, null, character)[0];
  const shop = stage.groups.find(function isShop(group) { return group.isShop; });
  assert.ok(shop);
  assert.equal(stage.stillToBuy - groupSummary(shop).cost, 25);
});

test("a rank learned from a book costs the book, and its stage says to learn it from its skill, with no level", function countsRankBook() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, {
    prices: { [LINEN]: auction(10), [RANK_BOOK]: auction(300) },
    trainingCosts: { recipes: { 1: 25 }, ranks: { Tailoring: { Journeyman: 500 } }, rankBooks: { Tailoring: { Journeyman: RANK_BOOK } } }
  }));
  window.FOREVER_CRAFTING_ITEMS[RANK_BOOK] = { name: "Journeyman Sewing", quality: "COMMON", icon: 8, vendorPrice: 0 };
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.total, 10 * 10 + 25 + 500 + 300);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[1].training, "First learn Journeyman (from skill 50)");
  assert.deepEqual(stages[1].requirements.map(function rowOf(row) { return [row.key, row.cost]; }), [["training", 800]]);
  assert.equal(stages[1].cost, 5 * 10 + 800);
});

function rankBookPlan(inventory: Inventory | null, fields?: Partial<SavedGuide>): StageRow[] {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, {
    prices: { [LINEN]: auction(10), [RANK_BOOK]: auction(300) },
    trainingCosts: { recipes: { 1: 25 }, ranks: { Tailoring: { Journeyman: 500 } }, rankBooks: { Tailoring: { Journeyman: RANK_BOOK } } },
    inventory: inventory || undefined
  }));
  window.FOREVER_CRAFTING_ITEMS[RANK_BOOK] = { name: "Journeyman Sewing", quality: "COMMON", icon: 8, vendorPrice: 0 };
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  return stageRows(savedPlan(guide, fields), null, character);
}

function trainingRow(stage: StageRow): [number, string] {
  const row = stage.requirements[0];
  return [row.cost, String(row.source?.text)];
}

test("a rank book you hold costs what it would sell for, isn't still to buy, and its stage says where it is", function heldRankBook() {
  const notHeld = rankBookPlan(null)[1];
  const inBank = rankBookPlan(inventoryOf([inventoryCharacter("Test Hero", { bank: { [RANK_BOOK]: 1 } })]))[1];
  assert.deepEqual(trainingRow(inBank), [500, "Journeyman Sewing — in your bank"]);
  assert.equal(inBank.cost, 5 * 10 + 500 + heldValueOf(RANK_BOOK, currentSupply()));
  assert.equal(notHeld.stillToBuy - inBank.stillToBuy, 300);
  assert.equal(notHeld.requirements[0].cost, 800);
  assert.notEqual(trainingRow(notHeld)[1], "Journeyman Sewing — in your bank");
});

test("a rank book on an alt is mailed to the crafter and costs nothing to buy, unless that alt is left out of the plan", function rankBookOnAlt() {
  const onAlt = rankBookPlan(alt({ [RANK_BOOK]: 1 }));
  assert.deepEqual(trainingRow(onAlt[1]), [500, "Journeyman Sewing — Alt mails it to you"]);
  const altGroup = onAlt.flatMap(function groupsOf(stage) { return stage.groups; }).find(function isAlt(group) { return group.name === "Alt"; });
  assert.ok(altGroup);
  assert.ok(altGroup.lines.some(function mailsBook(line) { return line.label.startsWith("Mail to") && line.items.some(function isBook(item) { return item.itemId === RANK_BOOK; }); }));
  const leftOut = rankBookPlan(alt({ [RANK_BOOK]: 1 }), { ignoredCharacters: ["Alt"] })[1];
  assert.equal(leftOut.requirements[0].cost, 800);
  assert.notEqual(trainingRow(leftOut)[1], "Journeyman Sewing — Alt mails it to you");
});

test("numbers the checklist on from one stage to the next", function numbersChecklistOn() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages.map(function numbersOf(stage) { return stage.groups.map(function numberOf(group) { return group.number; }).concat([stage.craftNumber]); }), [[1, 2], [3, 4]]);
});

test("shows two steps of the same recipe in a row as one, and ticks them together", function mergesSameRecipeRows() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 75, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const whole = guide.steps[0];
  guide.steps = [Object.assign({}, whole, { to: 72, crafts: 2, cost: 20 }), Object.assign({}, whole, { from: 72, crafts: 3, cost: 30 })];
  const saved = savedPlan(guide);
  const rows = stageRows(saved, null, character)[0].steps;
  assert.deepEqual(rows.map(function row(entry) { return [entry.step.from, entry.step.to, entry.step.crafts, entry.step.cost, entry.indexes]; }), [[70, 75, 5, 50, [0, 1]]]);
  assert.deepEqual(rows[0].materialTree.map(function itemOf(entry) { return [entry.itemId, entry.count]; }), [[LINEN, "0 / 5 ×"]]);
  toggleSteps(saved, rows[0].indexes);
  assert.deepEqual(saved.doneSteps, [0, 1]);
  assert.equal(stageRows(saved, null, character)[0].steps[0].done, true);
  toggleSteps(saved, rows[0].indexes);
  assert.deepEqual(saved.doneSteps, []);
});

const SELLS_BETTER: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
    { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
  ],
  levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
  prices: {}
};

function sellsBetterPrices(): void {
  state.tsm = auctionHouse({ [LINEN]: auction(40), [WOOL]: auction(45), 101: auction(100) }, { scope: "Normal-Horde", saleRates: { 101: 1 }, soldPerDay: { 101: 100 } });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [30, 1, 10, ""] };
}

function tailoringGuide(character: Character, path: PlanPath): SavedGuide {
  const saved = savedGuide(character, "Tailoring", path);
  assert.ok(saved);
  return saved;
}

test("one click makes an easy and a profit plan, each kept in its own tab, and the open tab is remembered", async function makesBothPlans() {
  const character = setUp(SELLS_BETTER);
  sellsBetterPrices();
  try {
    state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [1, 2] }];
    guideForm.profession = "Tailoring";
    guideForm.from = 70;
    guideForm.to = 80;
    assert.equal(openPlanPath(), "easy");
    await makeGuide(planAsked(), "easy");
    await makeGuide(planAsked(), "profit");
    const easy = savedGuide(character, "Tailoring", "easy");
    const profit = savedGuide(character, "Tailoring", "profit");
    assert.equal(easy?.guide.countsAuctionSales, false);
    assert.equal(profit?.guide.countsAuctionSales, true);
    assert.equal(savedGuide(character, "Tailoring"), easy);
    choosePlanPath("profit");
    assert.equal(state.settings.professionPlanPath, "profit");
    assert.equal(savedGuide(character, "Tailoring"), profit);
    discardGuide("Tailoring", "profit");
    assert.equal(savedGuide(character, "Tailoring", "profit"), null);
    assert.equal(savedGuide(character, "Tailoring", "easy"), easy);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("each tab shows what its plan costs, gets back and nets, and how much of that needs auction house sales", async function showsTabTotals() {
  const character = setUp(SELLS_BETTER);
  sellsBetterPrices();
  try {
    guideForm.profession = "Tailoring";
    guideForm.from = 70;
    guideForm.to = 80;
    await makeGuide(planAsked(), "easy");
    await makeGuide(planAsked(), "profit");
    const easy = planTotals(tailoringGuide(character, "easy"), 70, character);
    const profit = planTotals(tailoringGuide(character, "profit"), 70, character);
    assert.equal(easy.salesBack, 0);
    assert.ok(profit.salesBack > 0);
    assert.ok(profit.total - profit.moneyBack < easy.total - easy.moneyBack);
    const tabs = planTabs("easy", easy, profit, "");
    assert.deepEqual(tabs.map(function tabOf(tab) { return [tab.path, tab.title, tab.open, tab.hasPlan, tab.showsRisk]; }), [["easy", "Sell to vendors", true, true, false], ["profit", "Use the auction house", false, true, true]]);
    assert.equal(tabs[1].net, profit.total - profit.moneyBack);
    assert.equal(tabs[1].salesBack, profit.salesBack);
    assert.deepEqual(tabs.map(function sameOf(tab) { return tab.sameAsEasy; }), [false, false]);
    const making = planTabs("easy", easy, null, "tab:profit");
    assert.deepEqual(making.map(function stateOf(tab) { return [tab.hasPlan, tab.busy]; }), [[true, false], [false, true]]);
    const same = planTabs("profit", easy, easy, "");
    assert.deepEqual(same.map(function sameOf(tab) { return [tab.path, tab.sameAsEasy, tab.showsRisk]; }), [["easy", false, false], ["profit", true, false]]);
    const remaking = planTabs("easy", easy, easy, "tab:profit");
    assert.equal(remaking[1].sameAsEasy, false);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("only the money back above what a vendor pays depends on selling", function countsSalesPart() {
  assert.equal(salesPartOf({ count: 4, total: 400, back: vendorPays(30) }), 400 - 4 * 30);
  assert.equal(salesPartOf({ count: 4, total: 120, back: vendorPays(30) }), 0);
});

test("the comparison follows the open tab and says how it counts the money back", function comparisonFollowsTab() {
  setUp(LINEN_FROM_70_TO_80);
  state.tsm = auctionHouse({ [LINEN]: auction(10) }, { scope: "Normal-Horde" });
  choosePlanPath("easy");
  compareProfessions();
  assert.equal(comparison.path, "easy");
  assert.ok(comparisonRows(null).length > 0);
  choosePlanPath("profit");
  assert.deepEqual(comparisonRows(null), []);
  refreshComparison();
  assert.equal(comparison.path, "profit");
  assert.ok(comparisonRows(null).length > 0);
  assert.equal(comparisonNote("easy"), "minus what a vendor pays for what you make");
  assert.equal(comparisonNote("profit"), "minus what you'd get back selling what you make on the auction house");
  hideComparison();
  assert.deepEqual(comparisonRows(null), []);
  choosePlanPath("easy");
});

test("the plan's header line says when it was made and the character's skill", function saysWhenPlanned() {
  assert.equal(madeLine("Planned 2 Dec, 15:24 · today's prices", 165), "Planned 2 Dec, 15:24 · today's prices · your skill 165");
  assert.equal(madeLine("Prices from 2 Dec, 15:24", null), "Prices from 2 Dec, 15:24");
});

function alt(bags: Record<string, number>): Inventory {
  return inventoryOf([inventoryCharacter("Alt", { bags: bags })]);
}

test("uses what your characters have before buying, in stage order", function usesCharactersStockFirst() {
  const character = setUp(Object.assign({ inventory: alt({ [LINEN]: 7 }) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].hasMaterials, false);
  assert.deepEqual(stages[0].taking.map(function row(entry) { return [entry.character, entry.count, entry.places]; }), [["Alt", 5, { bags: 5 }]]);
  assert.deepEqual(stages[1].materials.map(function row(entry) { return [entry.itemId, entry.quantity, entry.cost]; }), [[LINEN, "3×", 30]]);
  assert.equal(stages[1].taking[0].count, 2);
  assert.equal(costStillToBuy(stages), 30 + 30, "the alt mails its 7 Linen in one stack");
});

test("an alt needed in two stages logs in once: its group and the crafter's collecting come in the first stage, with both stages' lines", function altLogsInOnce() {
  const character = setUp(Object.assign({ inventory: alt({ [LINEN]: 7 }) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages.map(function keyOf(stage) { return stage.key; }), ["Apprentice", "Journeyman"]);
  assert.deepEqual(describeGroups(stages[0].groups), [
    [1, "Alt", "log in, mail for the whole plan", [["Mail to Test Hero (your crafter)", "postage for 1 stack", [["7×", LINEN, "in bags"]]]], []],
    [2, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt", "", [["7×", LINEN]]]], []]
  ]);
  assert.deepEqual(describeGroups(stages[1].groups), [[4, "Test Hero · auction house", "", [["Buy", "on the auction house", [["3×", LINEN]]]], []]]);
  assert.deepEqual(stages.map(function costOf(stage) { return [stage.cost, stage.stillToBuy]; }), [[0, 30], [30, 30]], "one mail of 7 Linen is one stack's postage, and the stages cost what they did");
  assert.equal(costStillToBuy(stages), 30 + 30);
});

function lineDoneStates(stage: StageRow): boolean[][] {
  return stage.groups.map(function doneOf(group) { return group.lines.map(function lineDone(line) { return line.done; }); });
}

test("an alt's mail and the crafter's collecting are one line each, done once every rank's old tick is there, and one tick does them all", function oneMailPerAlt() {
  const character = setUp(Object.assign({ inventory: alt({ [LINEN]: 7 }) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  saved.doneTasks = [taskKey("Journeyman", ["mail", "Alt", "Test Hero"]), taskKey("Journeyman", ["collect", "Test Hero", "Alt"])];
  assert.deepEqual(lineDoneStates(stageRows(saved, null, character)[0]), [[false], [false]], "one rank's old tick isn't the whole mail");
  saved.doneTasks = saved.doneTasks.concat([taskKey("Apprentice", ["mail", "Alt", "Test Hero"]), taskKey("Apprentice", ["collect", "Test Hero", "Alt"])]);
  const ticked = stageRows(saved, null, character);
  assert.deepEqual(lineDoneStates(ticked[0]), [[true], [true]], "every rank's old tick makes the merged line done");
  assert.equal(ticked[0].stillToBuy, 0);
  saved.doneTasks = [];
  const mailKey = stageRows(saved, null, character)[0].groups[0].lines[0].key;
  toggleTask(saved, mailKey, false);
  assert.deepEqual(saved.doneTasks.slice().sort(), [taskKey("Apprentice", ["mail", "Alt", "Test Hero"]), taskKey("Journeyman", ["mail", "Alt", "Test Hero"])].sort());
  assert.deepEqual(lineDoneStates(stageRows(saved, null, character)[0]), [[true], [false]]);
  toggleTask(saved, mailKey, true);
  assert.deepEqual([saved.doneTasks, saved.doneTasksAt], [[], {}]);
});

test("an alt's tally summed over ranks adds its mail, crafts and collecting item by item without changing the ranks' own", function sumsAltTally() {
  const first: CharacterTally = { name: "Bea", receives: new Map([["Cy|2589", { count: 3, parts: { bags: 3 } }]]), crafts: new Map([["2996", { crafts: 2, made: 2, uses: new Map([["", 2]]) }]]), sends: new Map([["Hero", new Map([[String(LINEN), { count: 5, parts: { bags: 5 } }]])]]), bank: new Map(), bankForAlts: new Map(), bags: new Map() };
  const second: CharacterTally = { name: "Bea", receives: new Map([["Cy|2589", { count: 2, parts: { bank: 2 } }]]), crafts: new Map([["2996", { crafts: 1, made: 1, uses: new Map([["", 1]]) }]]), sends: new Map([["Hero", new Map([[String(LINEN), { count: 2, parts: { bank: 2 } }]])]]), bank: new Map(), bankForAlts: new Map(), bags: new Map() };
  const summed = summedTally([first, second]);
  assert.deepEqual(summed.sends.get("Hero")?.get(String(LINEN)), { count: 7, parts: { bags: 5, bank: 2 } });
  assert.deepEqual(summed.receives.get("Cy|2589"), { count: 5, parts: { bags: 3, bank: 2 } });
  assert.deepEqual(summed.crafts.get("2996"), { crafts: 3, made: 3, uses: new Map([["", 3]]) });
  assert.equal(first.sends.get("Hero")?.get(String(LINEN))?.count, 5);
});

function senderTally(name: string, recipient: string): CharacterTally {
  const sends = new Map([[recipient, new Map([[String(LINEN), { count: 1, parts: { bags: 1 } }]])]]);
  return { name: name, receives: new Map(), crafts: new Map(), sends: sends, bank: new Map(), bankForAlts: new Map(), bags: new Map() };
}

test("an alt that mails another alt comes no later than the alt it mails, and every part keeps its own stage's name", function altMailsBeforeItsRecipient() {
  const stages: StageAlts[] = [
    { rankName: "Apprentice", stepsDone: false, tallies: [senderTally("Hero", "Abe"), senderTally("Bea", "Hero")], materials: [], vendorTips: [] },
    { rankName: "Journeyman", stepsDone: false, tallies: [senderTally("Hero", "Cy"), senderTally("Abe", "Bea"), senderTally("Cy", "Hero")], materials: [], vendorTips: [] }
  ];
  assert.deepEqual(Array.from(altStageIndexes(stages, "Hero").entries()), [["Bea", 0], ["Abe", 0], ["Cy", 1]]);
  assert.deepEqual(altPartsByStage(stages, "Hero").map(function partsOf(parts) { return parts.map(function described(part) { return part.tally.name + "@" + part.rankName; }); }), [["Hero@Apprentice", "Bea@Apprentice", "Abe@Journeyman"], ["Hero@Journeyman", "Cy@Journeyman"]], "your crafter's mail comes in the stage of the alt it goes to");
});

test("what your crafter buys and makes for alts is listed once, with its first mail, when the alts' work is in different stages", function listsCrafterWorkOnce() {
  const own = senderTally("Hero", "Abe");
  own.sends.set("Cy", new Map([[String(BOLT), { count: 1, parts: { crafted: 1 } }]]));
  own.crafts.set(String(BOLT), { crafts: 1, made: 1, uses: new Map([["", 1]]) });
  const wool: MaterialRow = { key: "Journeyman:" + WOOL, itemId: WOOL, count: 1, quantity: "1×", cost: 1, hasPrice: true, fromVendor: false, bought: false, moreLater: false, buyer: "Hero" };
  const stages: StageAlts[] = [
    { rankName: "Apprentice", stepsDone: false, tallies: [senderTally("Abe", "Hero")], materials: [], vendorTips: [] },
    { rankName: "Journeyman", stepsDone: false, tallies: [own, senderTally("Cy", "Hero")], materials: [wool], vendorTips: [] }
  ];
  const cards = altPartsByStage(stages, "Hero").flat().filter(function isYours(part) { return part.tally.name === "Hero"; });
  assert.deepEqual(cards.map(function workOf(part) { return [Array.from(part.tally.sends.keys()), part.tally.crafts.size, part.materials.length]; }), [[["Abe"], 1, 1], [["Cy"], 0, 0]]);
});

test("an alt's group goes to the first stage that needs it and still has a step to do, so a finished stage keeps no later work", function altSkipsFinishedStages() {
  const stages: StageAlts[] = [
    { rankName: "Apprentice", stepsDone: true, tallies: [senderTally("Bea", "Hero")], materials: [], vendorTips: [] },
    { rankName: "Journeyman", stepsDone: false, tallies: [senderTally("Bea", "Hero")], materials: [], vendorTips: [] },
    { rankName: "Expert", stepsDone: true, tallies: [senderTally("Cy", "Hero")], materials: [], vendorTips: [] }
  ];
  assert.deepEqual(Array.from(altStageIndexes(stages, "Hero").entries()), [["Bea", 1], ["Cy", 2]], "an alt only needed in finished stages stays in its first");
  assert.deepEqual(altPartsByStage(stages, "Hero").map(function partsOf(parts) { return parts.map(function described(part) { return part.tally.name + "@" + part.rankName; }); }), [[], ["Bea@Apprentice", "Bea@Journeyman"], ["Cy@Expert"]]);
});

test("lists what to collect from each other character once, summed over the stages", function listsWhatToCollect() {
  const character = setUp(Object.assign({ inventory: alt({ [LINEN]: 7 }) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  const groups = otherCharacterTaking(stages, character, []);
  assert.deepEqual(groups.map(function nameOf(group) { return group.character; }), ["Alt"]);
  assert.deepEqual(groups[0].rows.map(function row(entry) { return [entry.itemId, entry.quantity, entry.places]; }), [[LINEN, "7×", "7 in bags"]]);
  character.displayName = "Alt";
  assert.deepEqual(otherCharacterTaking(stages, character, []), []);
});

test("a character left out of a plan isn't used, shows as ignored, and the plan buys instead", function leavesOutIgnoredCharacter() {
  const character = setUp(Object.assign({ inventory: alt({ [LINEN]: 7 }) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { ignoredCharacters: ["Alt"] });
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages[0].taking, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "5×"]]);
  assert.deepEqual(otherCharacterTaking(stages, character, ignoredCharactersOf(saved)).map(function groupOf(group) { return [group.character, group.included, group.rows.length]; }), [["Alt", false, 0]]);
  toggleIgnoredCharacter(saved, "Alt");
  assert.deepEqual(saved.ignoredCharacters, []);
  const restored = stageRows(saved, null, character);
  assert.equal(restored[0].taking[0].character, "Alt");
  assert.deepEqual(otherCharacterTaking(restored, character, ignoredCharactersOf(saved)).map(function groupOf(group) { return [group.character, group.included]; }), [["Alt", true]]);
});

test("the crafting page's stock switch and unticked characters don't change a profession plan", async function ignoresCraftingStockSettings() {
  const character = setUp(Object.assign({}, LINEN_OR_WOOL, { inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 4 } }), inventoryCharacter("Alt", { mail: { [LINEN]: 3 } })]) }));
  crafting.list.useInventory = false;
  crafting.list.excludedCharacters = ["Alt"];
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  assert.deepEqual(stepSpans(saved.guide), [[1, 70, 75], [1, 75, 77], [2, 77, 80]]);
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages[0].taking.map(function row(entry) { return [entry.character, entry.count]; }), [["Test Hero", 4], ["Alt", 1]]);
});

test("an unticked enchanter still counts for disenchanting what the plan makes", function keepsUntickedEnchanter() {
  const character = setUp(Object.assign({ inventory: inventoryOf([inventoryCharacter("Enchanter")]) }, LINEN_FROM_70_TO_80, { prices: { [LINEN]: auction(10), [DUST]: auction(100) } }));
  state.settings.characters.push({ slug: "enchanter", displayName: "Enchanter" });
  state.snapshots.enchanter = Object.assign({}, state.snapshots["test-hero"], { professions: [{ name: "Enchanting", skillPoints: 100 }] });
  state.tsm = auctionHouse({ [LINEN]: auction(10), [DUST]: auction(100) }, { saleRates: { [DUST]: 1 } });
  state.disenchant = { materials: [{ itemId: DUST, sources: [{ kind: "armor", quality: 2, minItemLevel: 5, maxItemLevel: 15, amount: 1 }] }], excluded: [] };
  window.FOREVER_CRAFT_PRODUCTS = { 100: [30, 2, 10, "armor"] };
  try {
    const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [], countsAuctionSales: true }, currentSupply());
    assert.equal(stageRows(savedPlan(guide), null, character)[0].steps[0].moneyBack?.label, "Money back (disenchant)");
    assert.equal(stageRows(savedPlan(guide, { ignoredCharacters: ["Enchanter"] }), null, character)[0].steps[0].moneyBack?.label, "Money back (disenchant)");
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
    state.disenchant = null;
  }
});

test("your crafter's own stock stays in even when its name is on the ignored list", function keepsCrafterStock() {
  const character = setUp(Object.assign({ inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 7 } })]) }, LINEN_FROM_70_TO_80));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide, { ignoredCharacters: ["Test Hero"] }), null, character);
  assert.equal(stages[0].hasMaterials, false);
});

test("groups a buy list by where to buy, and leaves out a place with nothing to buy", function groupsBuyList() {
  const linen = { itemId: LINEN, fromVendor: false };
  const thread = { itemId: 2320, fromVendor: true };
  assert.deepEqual(buyGroups([thread, linen]).map(function group(entry) { return [entry.label, entry.rows]; }), [["On the auction house", [linen]], ["From a vendor", [thread]]]);
  assert.deepEqual(buyGroups([linen]).map(function labelOf(entry) { return entry.label; }), ["On the auction house"]);
});

test("a vendor with limited stock isn't a source of materials, but still sells a pattern", function skipsLimitedVendor() {
  const options: ProfessionData = {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 10, 15, 20], 2: [1, 10, 15, 20] },
    prices: { [LINEN]: auction(10), [BOLT]: auction(100) }
  };
  setUp(options);
  window.FOREVER_CRAFTING_ITEMS[BOLT].vendorPrice = 5;
  window.FOREVER_CRAFTING_ITEMS[PATTERN].vendorPrice = 300;
  state.questie = questieDetails({ items: { [BOLT]: questieItem([{ type: "vendor", friendlyTo: "AH" }]), [PATTERN]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  window.FOREVER_VENDOR_LIMITS = { [BOLT]: { H: 4 }, [PATTERN]: { H: 1 } };
  assert.equal(vendorOffer(BOLT, currentSupply()), null);
  assert.equal(buyOffer(BOLT, currentSupply())?.where, "auction house");
  assert.equal(buyOneOffer(PATTERN, currentSupply())?.where, "vendor");
  window.FOREVER_VENDOR_LIMITS = { [BOLT]: { A: 4 } };
  assert.equal(vendorOffer(BOLT, currentSupply())?.where, "vendor");
});

function vendorTipText(tip: VendorTip): string {
  if (tip.buy) {
    return tip.itemId + " buy " + tip.price;
  }
  return tip.itemId + " avoid " + tip.price;
}

function shopVendorTips(guide: Guide, character: Character): string[] {
  const shop = stageRows(savedPlan(guide), null, character)[0].groups.find(function isShop(group) { return group.isShop; });
  return (shop?.vendorTips || []).map(vendorTipText);
}

test("a stage says which of its materials to buy if a limited-stock vendor has them, without counting them in the plan", function vendorTips() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1], [WOOL, 1], [LINEN, 1]] },
      { id: 3, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 20]] }
    ],
    levels: { 1: [1, 10, 15, 20], 3: [1, 10, 15, 20] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(30), [BOLT]: auction(100) },
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 1000 } })])
  });
  window.FOREVER_CRAFTING_ITEMS[BOLT].vendorPrice = 25;
  window.FOREVER_CRAFTING_ITEMS[WOOL].vendorPrice = 80;
  window.FOREVER_CRAFTING_ITEMS[LINEN].vendorPrice = 5;
  const sold = questieItem([{ type: "vendor", friendlyTo: "AH" }]);
  state.questie = questieDetails({ items: { [BOLT]: sold, [WOOL]: sold, [LINEN]: sold } });
  window.FOREVER_VENDOR_LIMITS = { [BOLT]: { H: 4 }, [WOOL]: { H: 4 }, [LINEN]: { H: 4 } };
  state.tsm = auctionHouse({ [LINEN]: auction(10), [WOOL]: auction(30), [BOLT]: auction(100) }, { saleRates: { [LINEN]: 1 }, soldPerDay: { [LINEN]: 100000 } });
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 10, crafts: 9, reagents: [[BOLT, 1], [WOOL, 1], [LINEN, 1]] });
  const lessons = [{ recipeId: 3, itemId: BOLT, learnAt: 1, teachingItemId: null, cost: 0 }];
  const guide = guideOf({ from: 1, to: 10, steps: [step], lessons: lessons });
  assert.deepEqual(shopVendorTips(guide, character), [BOLT + " buy 25", WOOL + " avoid 80"]);
  const enoughLinen = state.inventory;
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [LINEN]: 9 } })]);
  assert.equal(stageRows(savedPlan(guide), null, character)[0].materials.find(function isBolt(row) { return row.itemId === BOLT; })?.cost, 900);
  state.inventory = enoughLinen;
  const craftsBoltsForPoints = guideOf({ from: 1, to: 10, steps: [Object.assign({}, step, { craftedForPoints: [BOLT] })], lessons: lessons });
  assert.deepEqual(shopVendorTips(craftsBoltsForPoints, character), [WOOL + " avoid 80"]);
  state.tsm = auctionHouse({ [LINEN]: auction(1), [WOOL]: auction(30), [BOLT]: auction(100) });
  assert.deepEqual(shopVendorTips(guide, character), [BOLT + " avoid 25", WOOL + " avoid 80"]);
  state.tsm = auctionHouse({ [LINEN]: auction(1), [BOLT]: auction(100) });
  assert.deepEqual(shopVendorTips(guide, character), [BOLT + " avoid 25", WOOL + " buy 80"]);
  window.FOREVER_VENDOR_LIMITS = { [BOLT]: { A: 4 } };
  assert.deepEqual(shopVendorTips(guide, character), []);
});

test("a limited-stock vendor's price is weighed against what crafting the few your bags don't cover costs", function vendorTipForTheRest() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 3, profession: "Tailoring", itemId: BOLT, quantity: 10, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 10, 15, 20], 3: [1, 10, 15, 20] },
    prices: { [LINEN]: auction(100), [BOLT]: auction(300) },
    inventory: inventoryOf([inventoryCharacter("Test Hero", { bags: { [BOLT]: 8 } })])
  });
  window.FOREVER_CRAFTING_ITEMS[BOLT].vendorPrice = 50;
  state.questie = questieDetails({ items: { [BOLT]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  window.FOREVER_VENDOR_LIMITS = { [BOLT]: { H: 4 } };
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 10, crafts: 9, reagents: [[BOLT, 1]] });
  assert.deepEqual(shopVendorTips(guideOf({ from: 1, to: 10, steps: [step] }), character), [BOLT + " buy 50"], "the 1 still needed takes a batch costing 100");
});

test("skipping a pattern makes a new plan without it, and Undo brings it back", async function skipsAndRestoresPattern() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [1, 30, 40, 50] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(30), [PATTERN]: auction(50) }
  });
  const options = { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] };
  const guide = buildGuideCheckingPatterns("Tailoring", 1, 20, options, currentSupply());
  assert.deepEqual(guide.skipCosts, [{ recipeId: 2, extra: 19 * 30 - (50 + 19 * 10), stuckAt: null }]);
  character.professionGuides = { Tailoring: savedPlan(guide) };
  assert.deepEqual(character.professionGuides.Tailoring.guide.steps.map(function idOf(step) { return step.recipeId; }), [2]);
  await skipRecipe(character.professionGuides.Tailoring, 2);
  const skipped = character.professionGuides.Tailoring;
  assert.deepEqual(skipped.guide.steps.map(function idOf(step) { return step.recipeId; }), [1]);
  assert.deepEqual(skipped.guide.lessons.map(function idOf(lesson) { return lesson.recipeId; }), [1]);
  assert.deepEqual(skipped.guide.skipCosts, []);
  assert.deepEqual(skippedRecipeRows(skipped).map(function idOf(row) { return row.recipeId; }), [2]);
  assert.match(skippedRecipeRows(skipped)[0].name, /^Pattern: /);
  await unskipRecipe(skipped, 2);
  const remade = character.professionGuides.Tailoring;
  assert.deepEqual(remade.guide.steps.map(function idOf(step) { return step.recipeId; }), [2]);
  assert.deepEqual(remade.guide.skippedRecipeIds, []);
  assert.deepEqual(remade.guide.skipCosts, [{ recipeId: 2, extra: 330, stuckAt: null }]);
  const unknownItem = stageRows(remade, null, character)[0].groups.flatMap(function linesOf(group) { return group.lines; }).filter(function isPattern(line) { return line.pattern !== null; });
  assert.deepEqual(unknownItem.map(function itemOf(line) { return line.pattern?.itemId; }), [PATTERN]);
  window.FOREVER_CRAFTING_ITEMS[101] = { name: "Fancy Wool Shirt", quality: "UNCOMMON", icon: 8, vendorPrice: 0 };
  const patterns = stageRows(remade, null, character)[0].groups.flatMap(function linesOf(group) { return group.lines; }).filter(function isPattern(line) { return line.pattern !== null; });
  assert.deepEqual(patterns.map(function noteOf(line) { return line.pattern?.skipNote; }), [{ text: "the plan costs ", copper: 330, after: " more" }]);
  assert.deepEqual(patterns.map(function itemOf(line) { return line.pattern?.itemId; }), [101]);
  assert.deepEqual(patterns.map(function patternItemOf(line) { return line.pattern?.patternItemId; }), [PATTERN]);
});

test("skipping a pattern is counted with the money back, so a pattern that costs less up front but earns more back costs more to skip", function countsMoneyBackInSkip() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(40), [WOOL]: auction(42), [PATTERN]: auction(10) }
  });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [30, 1, 10, ""] };
  try {
    const options = { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] };
    const guide = buildGuideCheckingPatterns("Tailoring", 70, 80, options, currentSupply());
    assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
    assert.equal(guide.total, 430);
    assert.equal(netCost(guide), 130);
    assert.deepEqual(guide.skipCosts, [{ recipeId: 2, extra: 400 - 130, stuckAt: null }]);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

const PATTERN_THAT_DOES_NOT_PAY_OFF: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
    { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN },
    { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }
  ],
  levels: { 1: [1, 100, 120, 140], 2: [1, 50, 60, 70], 3: [10, 60, 70, 80] },
  prices: { [LINEN]: auction(15), [WOOL]: auction(10), [BOLT]: auction(5), [PATTERN]: auction(100) }
};

test("a plan leaves out a pattern that doesn't pay for itself, and says nothing about it", function leavesOutUnpaidPattern() {
  setUp(PATTERN_THAT_DOES_NOT_PAY_OFF);
  const options = { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] };
  const greedy = buildGuide("Tailoring", 1, 20, options, currentSupply());
  assert.deepEqual(greedy.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 3]);
  assert.equal(greedy.total, 100 + 9 * 10 + 10 * 5);
  const checked = buildGuideCheckingPatterns("Tailoring", 1, 20, options, currentSupply());
  assert.deepEqual(checked.steps.map(function recipeOf(step) { return step.recipeId; }), [1, 3]);
  assert.equal(checked.total, 9 * 15 + 10 * 5);
  assert.deepEqual(checked.leftOutRecipeIds, [2]);
  assert.deepEqual(checked.skippedRecipeIds, []);
  assert.deepEqual(checked.lessons.map(function idOf(lesson) { return lesson.recipeId; }), [3]);
  assert.deepEqual(checked.skipCosts, []);
});

test("a plan leaves out two patterns together when leaving out the first alone is a poor trade", function leavesOutPatternPair() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: RANK_BOOK },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140], 3: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(40), [WOOL]: auction(45), [BOLT]: auction(49), [PATTERN]: auction(150), [RANK_BOOK]: auction(150) }
  });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [6, 1, 10, ""], 102: [0, 1, 10, ""] };
  try {
    const options = { knownRecipeIds: [3], canCraft: ANYONE, ownedTools: [] };
    const greedy = buildGuide("Tailoring", 76, 86, options, currentSupply());
    assert.deepEqual(greedy.steps.map(function recipeOf(step) { return step.recipeId; }), [1]);
    assert.equal(greedy.total, 550);
    const withoutFirst = buildGuide("Tailoring", 76, 86, Object.assign({ leftOutRecipeIds: [1] }, options), currentSupply());
    assert.deepEqual(withoutFirst.steps.map(function recipeOf(step) { return step.recipeId; }), [2]);
    assert.equal(withoutFirst.total, 600);
    assert.equal(netCost(withoutFirst), 540);
    const guide = buildGuideCheckingPatterns("Tailoring", 76, 86, options, currentSupply());
    assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [3]);
    assert.deepEqual(guide.leftOutRecipeIds, [1, 2]);
    assert.equal(guide.total, 490);
    assert.equal(netCost(guide), 490);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("a plan tries leaving out a pattern only its other variants use, since that can uncover a better plan", function leavesOutUnchosenPattern() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140], 3: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(50), [WOOL]: auction(200), [BOLT]: auction(62), [PATTERN]: auction(500) },
    trainingCosts: { recipes: { 2: 100 }, ranks: {} }
  });
  window.FOREVER_CRAFT_PRODUCTS = { 100: [0, 1, 10, ""], 101: [190, 1, 10, ""], 102: [0, 1, 10, ""] };
  try {
    const options = { knownRecipeIds: [3], canCraft: ANYONE, ownedTools: [] };
    const greedy = buildGuide("Tailoring", 70, 80, options, currentSupply());
    assert.deepEqual(greedy.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
    assert.equal(greedy.total, 2100);
    assert.equal(netCost(greedy), 200);
    const checked = buildGuideCheckingPatterns("Tailoring", 70, 80, options, currentSupply());
    assert.deepEqual(checked.steps.map(function recipeOf(step) { return step.recipeId; }), [3, 3]);
    assert.deepEqual(checked.leftOutRecipeIds, [1]);
    assert.equal(checked.total, 620);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("a plan keeps a pattern it can't do without, even when the plan without it would cost less because it stops early", function keepsNeededPattern() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 5, 8, 10], 2: [1, 30, 40, 50] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(10), [PATTERN]: auction(1000) }
  });
  const options = { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] };
  const checked = buildGuideCheckingPatterns("Tailoring", 1, 20, options, currentSupply());
  assert.equal(checked.stuckAt, null);
  assert.ok(checked.lessons.some(function isPattern(lesson) { return lesson.recipeId === 2; }));
  assert.ok(checked.skipCosts);
  assert.equal(checked.skipCosts.length, 1);
  assert.equal(checked.skipCosts[0].recipeId, 2);
  assert.ok(checked.skipCosts[0].stuckAt !== null && checked.skipCosts[0].stuckAt < 20);
});

const PATTERN_THAT_COSTS_LESS_UP_FRONT: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
    { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
  ],
  levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(50), [WOOL]: auction(30), [PATTERN]: auction(10) }
};

test("a pattern whose skip lowers the net cost by a poor trade says how much more you'd spend, on both tabs", function saysSkipSpendsMore() {
  for (const countsAuctionSales of [false, true]) {
    setUp(PATTERN_THAT_COSTS_LESS_UP_FRONT);
    window.FOREVER_CRAFT_PRODUCTS = { 100: [22, 1, 10, ""], 101: [0, 1, 10, ""] };
    try {
      const guide = buildGuideCheckingPatterns("Tailoring", 70, 80, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [], countsAuctionSales: countsAuctionSales }, currentSupply());
      assert.deepEqual(guide.steps.map(function recipeOf(step) { return step.recipeId; }), [2, 2]);
      assert.equal(guide.total, 310);
      assert.deepEqual(guide.skipCosts, [{ recipeId: 2, extra: (500 - 220) - 310, stuckAt: null, spendsMore: 500 - 310 }]);
      assert.deepEqual(skipNote(guide, 2), { text: "the plan spends ", copper: 190, after: " more" });
    } finally {
      window.FOREVER_CRAFT_PRODUCTS = undefined;
    }
  }
});

test("a pattern's skip note counts the best plan without it, which can teach a pattern the plan leaves out", function skipNoteCountsBestPlan() {
  const secondPattern = 9001;
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: secondPattern },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 1: [10, 30, 40, 50], 2: [1, 41, 51, 61], 3: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(60), [WOOL]: auction(220), [BOLT]: auction(260), [PATTERN]: auction(700), [secondPattern]: auction(700) }
  });
  window.FOREVER_CRAFTING_ITEMS[secondPattern] = { name: "Pattern: Fancy Linen", quality: "UNCOMMON", icon: 3, vendorPrice: 0 };
  window.FOREVER_CRAFT_PRODUCTS = { 100: [10, 1, 10, ""], 101: [40, 1, 10, ""], 102: [0, 1, 10, ""] };
  try {
    const options = { knownRecipeIds: [3], canCraft: ANYONE, ownedTools: [] };
    const guide = buildGuideCheckingPatterns("Tailoring", 1, 75, options, currentSupply());
    const skipped = buildGuideCheckingPatterns("Tailoring", 1, 75, Object.assign({ skippedRecipeIds: [1] }, options), currentSupply());
    assert.deepEqual(guide.leftOutRecipeIds, [2]);
    assert.deepEqual(skipped.lessons.map(lessonRecipeId), [2]);
    assert.deepEqual(guide.skipCosts, [{ recipeId: 1, extra: Math.round(netCost(skipped) - netCost(guide)), stuckAt: null }]);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("a pattern's skip note says what skipping does: costs more, saves, the same, or where the plan stops", function describesSkipNotes() {
  const guide = guideOf({ skipCosts: [{ recipeId: 5, extra: 0, stuckAt: 40 }, { recipeId: 6, extra: -120, stuckAt: null }, { recipeId: 7, extra: 0, stuckAt: null }, { recipeId: 8, extra: 250, stuckAt: null }] });
  assert.deepEqual(skipNote(guide, 5), { text: "the plan stops at 40 without it", copper: null, after: "" });
  assert.deepEqual(skipNote(guide, 6), { text: "saves ", copper: 120, after: "" });
  assert.deepEqual(skipNote(guide, 7), { text: "the plan costs the same", copper: null, after: "" });
  assert.deepEqual(skipNote(guide, 8), { text: "the plan costs ", copper: 250, after: " more" });
  assert.equal(skipNote(guideOf({}), 8), null);
});

const SHIRTS_FROM_BOLTS: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
    { id: 5, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
  ],
  levels: { 1: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(10), [BOLT]: auction(100) }
};

test("a trainer recipe the plan learns only for a part counts in what's still to buy while a step not done crafts that part", function countsPartLesson() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS, {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
    ],
    levels: { 1: [1, 100, 120, 140], 5: [1, 100, 120, 140] },
    trainingCosts: { recipes: { 5: 30 }, ranks: {} }
  }));
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  guide.steps = guide.steps.map(function onlyShirts(step) { return Object.assign({}, step, { recipeId: 1, itemId: 100 }); });
  guide.lessons = [{ recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: null, cost: 30 }];
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(stage.steps[0].materialTree.map(function rowOf(row) { return [row.itemId, row.fixedSource]; }), [[BOLT, "Made in the step above"]]);
  const shop = stage.groups.find(function isShop(group) { return group.isShop; });
  assert.ok(shop);
  assert.equal(stage.stillToBuy - groupSummary(shop).cost, 30);
});

test("crafts a cheaper material first and buys its materials instead", function craftsCheaperMaterial() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  state.snapshots[character.slug].professions = [{ name: "Mining", skillPoints: 50, recipeIds: [5] }];
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(firstCraftsOf(stages[0].steps[0]), [["First craft", "4×", BOLT]]);
  assert.deepEqual(describeTree(stages[0].steps[0].firstCrafts[0].materialTree).map(function itemOf(entry) { return [entry.item, entry.count, entry.children.length]; }), [[LINEN, "0 / 8 ×", 0]]);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "8×"]]);
});

test("buys a material of the crafter's other profession whose recipe it doesn't know, as it would from an alt", function buysUnknownOtherProfessionMaterial() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  state.snapshots[character.slug].professions = [{ name: "Mining", skillPoints: 50, recipeIds: [] }];
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity, entry.cost]; }), [[BOLT, "4×", 400]]);
});

test("buys a material made by a profession the character doesn't have", function buysOtherProfessionMaterial() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: function onlyTailoring(recipe) { return recipe.profession === "Tailoring"; }, ownedTools: [] }, currentSupply());
  assert.equal(guide.steps[0].unitCost, 100);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity, entry.cost]; }), [[BOLT, "4×", 400]]);
});

function addMiner(faction: string, recipeIds: number[] = [5]): void {
  state.settings.characters.push({ slug: "alt-smith", displayName: "Alt Smith", hiddenItemIds: [] });
  state.snapshots["alt-smith"] = { level: 30, className: "Paladin", factionType: "HORDE", faction: faction, ruleset: "Normal", equipment: {}, professions: [{ name: "Mining", skillPoints: 100, recipeIds: recipeIds }], reputations: {} };
}

test("the new-plan hint follows the crafter's standings, which say what a vendor sells", function hintFollowsStandings() {
  const character = setUpTimbermawPattern({ [LINEN]: auction(200), [BOLT]: auction(5000) });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }];
  const saved = savedPlan(buildGuide("Tailoring", 1, 11, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] }, planSupply({})));
  assert.equal(newPlanHint(saved, character, 1), null);
  state.snapshots[character.slug].reputations = { [TIMBERMAW_HOLD]: FRIENDLY };
  assert.equal(newPlanHint(saved, character, 1)?.text, "A new plan from 1 would cost about 4g 82s less with today's prices, counting the money back.");
});

test("the new-plan hint follows another character learning a recipe the plan could use", async function hintFollowsOtherCrafters() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 5, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(100), [BOLT]: auction(5000), [WOOL]: auction(3000) }
  });
  startTailoringAt70(character);
  await makeGuide(planAsked(), "easy");
  const saved = tailoringGuide(character, "easy");
  assert.deepEqual(usedRecipeIds(saved.guide), [2]);
  assert.equal(newPlanHint(saved, character, 70), null);
  addMiner("Horde");
  assert.equal(newPlanHint(saved, character, 70)?.text, "A new plan from 70 would cost about 2g 80s less with today's prices, counting the money back.");
});

test("lets another of your characters craft a material it knows, and says who", function letsAltCraft() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "8×"]]);
  assert.deepEqual(describeGroups(stages[0].groups), [
    [1, "Alt Smith", "log in, buy, craft, mail", [["Buy", "on the auction house", [["8×", LINEN]]], ["Craft", "", [["4×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]], []],
    [2, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["4×", BOLT]]]], []]
  ]);
  assert.equal(stages[0].craftNumber, 3);
  assert.equal(stages[0].craftName, "Test Hero");
  assert.equal(stages[0].groups[0].look.icon.replace(/forever-[a-z]+/, "forever-xx"), "https://render.worldofwarcraft.com/forever-xx/icons/56/classicon_paladin.jpg");
  assert.equal(stages[0].groups[0].look.nameClass, "class-name class-name-paladin");
  assert.deepEqual([stages[0].groups[1].name, stages[0].groups[1].place], ["Test Hero", "· bank and mailbox"]);
});

test("an unticked alt still crafts a material it knows; only its bags are left out", function untickedAltStillCrafts() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS, { inventory: inventoryOf([inventoryCharacter("Alt Smith", { bags: { [BOLT]: 4 } })]) }));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide, { ignoredCharacters: ["Alt Smith"] }), null, character);
  assert.deepEqual(describeGroups(stages[0].groups)[0].slice(0, 4), [1, "Alt Smith", "log in, buy, craft, mail", [["Buy", "on the auction house", [["8×", LINEN]]], ["Craft", "", [["4×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]]]);
});

test("every line of a stage's checklist can be ticked, and the stage counts what's done", function ticksChecklistLines() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  let stage = stageRows(saved, null, character)[0];
  assert.equal(stage.progress, "0 of 6 done");
  toggleTask(saved, stage.groups[0].lines[2].key, false);
  toggleTask(saved, stage.groups[1].lines[0].key, false);
  stage = stageRows(saved, null, character)[0];
  assert.deepEqual(stage.groups.map(function doneOf(group) { return group.lines.map(function lineDone(line) { return line.done; }); }), [[false, false, true], [true]]);
  assert.equal(stage.progress, "2 of 6 done");
  toggleTask(saved, stage.groups[1].lines[0].key, true);
  assert.equal(stageRows(saved, null, character)[0].progress, "1 of 6 done");
});

test("a stage counts as finished only once every line and step in it is done", function stageFinishes() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  let stage = stageRows(saved, null, character)[0];
  assert.equal(stage.finished, false);
  for (const group of stage.groups) {
    for (const line of group.lines) {
      toggleTask(saved, line.key, line.done);
    }
  }
  saved.boughtMaterials = stage.groups.flatMap(function boughtKeys(group) { return group.lines.map(function keyOf(line) { return line.key; }); });
  stage = stageRows(saved, null, character)[0];
  assert.equal(stage.finished, false);
  for (const row of stage.steps) {
    for (const learn of row.learn) {
      toggleTask(saved, learn.tickKey, learn.done);
    }
    toggleSteps(saved, row.indexes);
  }
  stage = stageRows(saved, null, character)[0];
  assert.match(stage.progress, /^(\d+) of \1 done$/);
  assert.equal(stage.finished, true);
});

test("says when to learn each recipe, and ticks it once the recipe is known", function saysWhenToLearn() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stage = stageRows(savedPlan(guide), 1, character)[0];
  assert.deepEqual(stage.steps[0].learn.map(function learnOf(row) { return [row.range, row.names, row.done]; }), [["at 1", "Recipe 1", false]]);
  assert.equal(stage.hasRequirements, false);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }];
  const known = stageRows(savedPlan(guide), 1, character)[0];
  assert.equal(known.steps[0].learn[0].done, true);
});

const SHIRTS_FROM_SMELTED_BOLTS: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
    { id: 6, profession: "Mining", itemId: BOLT, quantity: 2, reagents: [[DUST, 1], [LINEN, 1]] },
    { id: 7, profession: "Mining", itemId: DUST, quantity: 1, reagents: [[WOOL, 1]] }
  ],
  levels: { 1: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(1), [WOOL]: auction(1), [DUST]: auction(50), [BOLT]: auction(100) }
};

test("an alt crafting bars says how many crafts and how many bars they make, makes the parts first and says what they are for", function altCraftsBars() {
  const character = setUp(SHIRTS_FROM_SMELTED_BOLTS);
  addMiner("Horde", [6, 7]);
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  const alt = stages[0].groups[0];
  assert.deepEqual([alt.name, alt.place], ["Alt Smith", ""]);
  assert.deepEqual(alt.lines.filter(function isCraft(line) { return line.label === "Craft"; }).map(function lineOf(line) { return [line.items[0].quantity, line.items[0].itemId, line.note]; }), [["2×", DUST, "for the Bolt of Linen Cloth"], ["2×", BOLT, "makes 4, 2 per craft"]]);
  const mail = alt.lines.find(function isMail(line) { return line.label.startsWith("Mail to"); });
  assert.ok(mail);
  assert.deepEqual([mail.labelStart, mail.person, mail.personClass, mail.labelEnd], ["Mail to ", "Test Hero", "class-name class-name-druid", " (your crafter)"]);
  assert.equal(otherCharacterTaking(stages, character, [])[0].rows.find(function isBolt(row) { return row.itemId === BOLT; })?.note, "craft 2× Bolt of Linen Cloth (makes 4, 2 per craft), buy 2× Linen Cloth");
});

function linesOf(lines: ChecklistItem[]): (string | number)[][] {
  return lines.map(function lineOf(line) {
    if (line.detail) {
      return [line.quantity, line.itemId, line.detail];
    }
    return [line.quantity, line.itemId];
  });
}

function describeGroups(groups: ChecklistGroup[]): unknown[][] {
  return groups.map(function groupOf(group) {
    return [group.number, [group.name, group.place].filter(Boolean).join(" "), group.subtitle, group.lines.map(function lineOf(line) { return [line.label, line.note, linesOf(line.items)]; }), linesOf(group.bags)];
  });
}

function firstCraftsOf(row: StepRow): (string | number)[][] {
  return row.firstCrafts.map(function lineOf(craft) {
    return [craft.line.label, craft.line.items[0].quantity, craft.line.items[0].itemId];
  });
}

test("an alt crafts with its own stock, another alt mails it the rest, the rest is bought, and the lists say who does what", function splitsWorkBetweenAlts() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [BOLT]: 1 } }), inventoryCharacter("Alt Smith", { bank: { [BOLT]: 2 } }), inventoryCharacter("Other", { bags: { [LINEN]: 1 } })]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS, { prices: { [LINEN]: auction(1000), [BOLT]: auction(10000) } }));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  function describe(groups: CharacterTaking[]): unknown[][] {
    return groups.map(function groupOf(group) {
      return [group.character, group.rows.map(function rowOf(row) { return [row.quantity, row.itemId, row.places, row.note]; })];
    });
  }
  const expected = [
    ["Other", [["1×", LINEN, "1 in bags, to Alt Smith", ""]]],
    ["Alt Smith", [["2×", BOLT, "2 in bank", "craft 1 more, buy 1× Linen Cloth"]]]
  ];
  assert.deepEqual(describe(otherCharacterTaking(stages, character, [])), expected);
  assert.deepEqual(bankTaking(stages, character).map(function rowOf(row) { return [row.quantity, row.itemId, row.places]; }), [["1×", BOLT, "1 in bank"]]);
  assert.deepEqual(describeGroups(stages[0].groups), [
    [1, "Other", "log in, mail", [["Mail to Alt Smith", "postage for 1 stack", [["1×", LINEN, "in bags"]]]], []],
    [2, "Alt Smith", "log in, collect the mail, buy, craft, mail", [["Collect the mail from Other", "", [["1×", LINEN]]], ["Buy", "on the auction house", [["1×", LINEN]]], ["Craft", "", [["1×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["3×", BOLT, "2 in bank, 1 crafted"]]]], []],
    [3, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["3×", BOLT]]], ["Take", "", [["1×", BOLT, "in bank"]]]], []]
  ]);
});

test("a mail, craft, collect or take tick ends at a newer save of its character or of the crafter, and counts again from the next click", function taskTicksEndAtNewerSave() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS, { prices: { [LINEN]: auction(1000), [BOLT]: auction(10000) } }));
  addMiner("Horde");
  function writeSaves(heroAt: number, smithAt: number, otherAt: number): void {
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [BOLT]: 1 }, writtenAt: heroAt }), inventoryCharacter("Alt Smith", { bank: { [BOLT]: 1 }, writtenAt: smithAt }), inventoryCharacter("Other", { bags: { [LINEN]: 1 }, writtenAt: otherAt })]);
  }
  writeSaves(1000, 1000, 1000);
  const saved = savedPlan(buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  function taskLines(skill: number): ChecklistLine[] {
    return stageRows(saved, skill, character)[0].groups.flatMap(function linesOf(group) { return group.lines; }).filter(function isTask(line) { return line.tick === "task"; });
  }
  function tickedLabels(skill: number): string[] {
    return taskLines(skill).filter(function isDone(line) { return line.done; }).map(function labelOf(line) { return line.label; });
  }
  function clickAll(skill: number): void {
    for (const line of taskLines(skill)) {
      toggleTask(saved, line.key, line.done);
    }
  }
  const everyTask = ["Mail to Alt Smith", "Collect the mail from Other", "Craft", "Mail to Test Hero (your crafter)", "Collect the mail from Alt Smith", "Take"];
  clickAll(1);
  assert.deepEqual(tickedLabels(1), everyTask);
  toggleTask(saved, stageRows(saved, 1, character)[0].steps[0].learn[0].tickKey, false);
  const tickedAt = saved.doneTasksAt || {};
  for (const key of Object.keys(tickedAt)) {
    tickedAt[key] = 2000;
  }
  assert.deepEqual(tickedLabels(1), everyTask, "newer than every save");
  writeSaves(1000, 3000, 1000);
  assert.deepEqual(tickedLabels(1), ["Mail to Alt Smith", "Collect the mail from Alt Smith", "Take"], "only the alt whose save is newer has its lines to do again");
  writeSaves(3000, 1000, 1000);
  assert.deepEqual(tickedLabels(2), [], "ticked after the alt's last save, but the crafter's newer save asks for more");
  assert.equal(stageRows(saved, 2, character)[0].steps[0].learn[0].done, true, "a recipe learned stays learned");
  clickAll(2);
  assert.deepEqual(tickedLabels(2), everyTask);
  delete saved.doneTasksAt;
  assert.deepEqual(tickedLabels(2), everyTask, "a tick saved without a time always counts");
});

test("an alt that crafts a cheap part mails the ones it already made instead of being told to buy and craft them again", function craftingAltKeepsItsStock() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt Smith", { bags: { [BOLT]: 4 } })]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS, { prices: { [LINEN]: auction(10), [BOLT]: auction(40) } }));
  addMiner("Horde");
  const guide = guideOf({ from: 1, to: 5, steps: [guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })] });
  assert.deepEqual(describeGroups(stageRows(savedPlan(guide), null, character)[0].groups), [
    [1, "Alt Smith", "log in, mail", [["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "in bags"]]]], []],
    [2, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["4×", BOLT]]]], []]
  ]);
});

test("an alt's craft lines put the parts first, also when an earlier step's crafts used parts it was mailed", function altCraftsPartsFirst() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [DUST]: 2 } }), inventoryCharacter("Alt Smith", {})]);
  const character = setUp(Object.assign({}, SHIRTS_FROM_SMELTED_BOLTS, { inventory: inventory }));
  addMiner("Horde", [6, 7]);
  const guide = guideOf({ from: 1, to: 9, steps: [
    guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] }),
    guideStep({ recipeId: 1, itemId: 100, from: 5, to: 9, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })
  ] });
  const alt = stageRows(savedPlan(guide), null, character)[0].groups[1];
  assert.deepEqual(alt.lines.filter(function isCraft(line) { return line.label === "Craft"; }).map(function lineOf(line) { return [line.items[0].quantity, line.items[0].itemId, line.note]; }), [["2×", DUST, "for the Bolt of Linen Cloth"], ["4×", BOLT, "makes 8, 2 per craft"]]);
});

test("an alt mails all its crafts make, so a later step's spare never needs a second mail", function altMailsSpares() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_SMELTED_BOLTS, { inventory: inventoryOf([inventoryCharacter("Test Hero", {}), inventoryCharacter("Alt Smith", {})]) }));
  addMiner("Horde", [6, 7]);
  const saved = savedPlan(guideOf({ from: 1, to: 9, steps: [
    guideStep({ recipeId: 1, itemId: 100, from: 1, to: 4, crafts: 3, makes: 1, cost: 2000, reagents: [[BOLT, 1]] }),
    guideStep({ recipeId: 1, itemId: 100, from: 4, to: 9, crafts: 5, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })
  ] }));
  const alt = stageRows(saved, null, character)[0].groups[0];
  assert.deepEqual(describeGroups([alt])[0][3], [
    ["Buy", "on the auction house", [["4×", WOOL]]],
    ["Buy", "on the auction house", [["4×", LINEN]]],
    ["Craft", "for the Bolt of Linen Cloth", [["4×", DUST]]],
    ["Craft", "makes 8, 2 per craft", [["4×", BOLT]]],
    ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["8×", BOLT, "8 crafted"]]]
  ]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { mail: { [BOLT]: 8 } }), inventoryCharacter("Alt Smith", {})]);
  assert.deepEqual(stageRows(saved, null, character)[0].groups.map(function nameOf(group) { return group.name; }), ["Test Hero"]);
});

test("an alt that crafts with a part another alt makes collects that alt's mail first", function altCollectsCraftedParts() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_SMELTED_BOLTS, { recipes: SHIRTS_FROM_SMELTED_BOLTS.recipes.map(function smithsMakeBolts(recipe) {
    if (recipe.itemId === BOLT) {
      return Object.assign({}, recipe, { profession: "Blacksmithing" });
    }
    return recipe;
  }) }));
  addMiner("Horde", [7]);
  state.settings.characters.push({ slug: "alt-forger", displayName: "Alt Forger", hiddenItemIds: [] });
  state.snapshots["alt-forger"] = Object.assign({}, state.snapshots["alt-smith"], { professions: [{ name: "Blacksmithing", skillPoints: 100, recipeIds: [6] }] });
  const guide = guideOf({ from: 1, to: 5, steps: [guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })] });
  assert.deepEqual(describeGroups(stageRows(savedPlan(guide), null, character)[0].groups), [
    [1, "Alt Smith", "log in, buy, craft, mail", [["Buy", "on the auction house", [["2×", WOOL]]], ["Craft", "", [["2×", DUST]]], ["Mail to Alt Forger", "postage for 1 stack", [["2×", DUST, "2 crafted"]]]], []],
    [2, "Alt Forger", "log in, collect the mail, buy, craft, mail", [["Collect the mail from Alt Smith", "", [["2×", DUST]]], ["Buy", "on the auction house", [["2×", LINEN]]], ["Craft", "makes 4, 2 per craft", [["2×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]], []],
    [3, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Forger", "", [["4×", BOLT]]]], []]
  ]);
});

function boltsWithDustOnlyYouMake(dustPrices: TsmPrices["prices"]): ProfessionData {
  return Object.assign({}, SHIRTS_FROM_SMELTED_BOLTS, {
    recipes: SHIRTS_FROM_SMELTED_BOLTS.recipes.map(function onlyYouMakeDust(recipe) {
      if (recipe.itemId === DUST) {
        return Object.assign({}, recipe, { profession: "Enchanting" });
      }
      return recipe;
    }),
    prices: Object.assign({ [LINEN]: auction(1), [WOOL]: auction(1), [BOLT]: auction(100) }, dustPrices)
  });
}

test("an alt that crafts with a part only your crafter can make buys that part, or gets it by mail when nothing sells it", function buysPartOnlyYouMake() {
  const steps = [guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })];
  function groupsWith(dustPrices: TsmPrices["prices"]): unknown[][] {
    const character = setUp(boltsWithDustOnlyYouMake(dustPrices));
    addMiner("Horde", [6]);
    state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
    return describeGroups(stageRows(savedPlan(guideOf({ from: 1, to: 5, steps: steps })), null, character)[0].groups);
  }
  assert.deepEqual(groupsWith({ [DUST]: auction(40) }), [
    [1, "Alt Smith", "log in, buy, craft, mail", [["Buy", "on the auction house", [["2×", DUST]]], ["Buy", "on the auction house", [["2×", LINEN]]], ["Craft", "makes 4, 2 per craft", [["2×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]], []],
    [2, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["4×", BOLT]]]], []]
  ]);
  assert.deepEqual(groupsWith({}), [
    [1, "Test Hero", "log in, buy, craft, mail", [["Buy", "on the auction house", [["2×", WOOL]]], ["Craft", "", [["2×", DUST]]], ["Mail to Alt Smith", "postage for 1 stack", [["2×", DUST, "2 crafted"]]]], []],
    [2, "Alt Smith", "log in, collect the mail, buy, craft, mail", [["Collect the mail from Test Hero", "", [["2×", DUST]]], ["Buy", "on the auction house", [["2×", LINEN]]], ["Craft", "makes 4, 2 per craft", [["2×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]], []],
    [3, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["4×", BOLT]]]], []]
  ]);
});

const SHIRTS_FROM_BOLTS_AND_DUST = [guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1], [DUST, 1]] })];

function shirtsFromBoltsAndDust(): ProfessionData {
  const data = boltsWithDustOnlyYouMake({ [DUST]: auction(40) });
  data.recipes = data.recipes.map(function needsDustToo(recipe) {
    if (recipe.itemId === 100) {
      return Object.assign({}, recipe, { reagents: [[BOLT, 1], [DUST, 1]] });
    }
    return recipe;
  });
  return data;
}

test("your crafter still makes its own share of a part it has to buy for an alt", function craftsItsOwnShare() {
  const character = setUp(shirtsFromBoltsAndDust());
  addMiner("Horde", [6]);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
  const stage = stageRows(savedPlan(guideOf({ from: 1, to: 5, steps: SHIRTS_FROM_BOLTS_AND_DUST })), null, character)[0];
  assert.deepEqual(describeGroups(stage.groups)[0][3], [["Buy", "on the auction house", [["2×", DUST]]], ["Buy", "on the auction house", [["2×", LINEN]]], ["Craft", "makes 4, 2 per craft", [["2×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]]);
  assert.deepEqual(firstCraftsOf(stage.steps[0]), [["First craft", "4×", DUST]]);
});

test("a part an alt makes for its own craft isn't on your crafter's list too", function altsPartsStayWithTheAlt() {
  const character = setUp(shirtsFromBoltsAndDust());
  addMiner("Horde", [6]);
  state.snapshots["alt-smith"].professions.push({ name: "Enchanting", skillPoints: 100, recipeIds: [7] });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
  const stage = stageRows(savedPlan(guideOf({ from: 1, to: 5, steps: SHIRTS_FROM_BOLTS_AND_DUST })), null, character)[0];
  assert.deepEqual(stage.groups[0].lines.filter(function isCraft(line) { return line.label === "Craft"; }).map(function lineOf(line) { return [line.items[0].quantity, line.items[0].itemId]; }), [["2×", DUST], ["2×", BOLT]]);
  assert.deepEqual(firstCraftsOf(stage.steps[0]), [["First craft", "4×", DUST]]);
});

test("an alt that knows a part makes it itself, also when an alt before it knows it too", function makesItsOwnPart() {
  const character = setUp(boltsWithDustOnlyYouMake({ [DUST]: auction(40) }));
  addMiner("Horde", [6]);
  state.snapshots["alt-smith"].professions.push({ name: "Enchanting", skillPoints: 100, recipeIds: [7] });
  state.settings.characters.splice(1, 0, { slug: "alt-forger", displayName: "Alt Forger", hiddenItemIds: [] });
  state.snapshots["alt-forger"] = Object.assign({}, state.snapshots["alt-smith"], { professions: [{ name: "Enchanting", skillPoints: 100, recipeIds: [7] }] });
  const steps = [guideStep({ recipeId: 1, itemId: 100, from: 1, to: 5, crafts: 4, makes: 1, cost: 2000, reagents: [[BOLT, 1]] })];
  const groups = stageRows(savedPlan(guideOf({ from: 1, to: 5, steps: steps })), null, character)[0].groups;
  assert.deepEqual(groups.map(function nameOfGroup(group) { return group.name; }).filter(function isAlt(name) { return name.startsWith("Alt"); }), ["Alt Smith"]);
});

test("your crafter leaves a part it mailed to an alt there, and its first craft lists only its own materials", function leavesMailedPart() {
  const character = setUp(shirtsFromBoltsAndDust());
  addMiner("Horde", [6]);
  state.tsm = auctionHouse({ [LINEN]: auction(1), [WOOL]: auction(1), [BOLT]: auction(100) });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
  const saved = savedPlan(guideOf({ from: 1, to: 5, steps: SHIRTS_FROM_BOLTS_AND_DUST }));
  const before = stageRows(saved, null, character)[0];
  assert.deepEqual(before.groups[0].lines.filter(function isCraft(line) { return line.label === "Craft"; }).map(function countOf(line) { return line.items[0].quantity; }), ["2×"]);
  assert.deepEqual(before.steps[0].firstCrafts[0].materialTree.map(function countOf(row) { return [row.itemId, row.count]; }), [[WOOL, "0 / 4 ×"]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Smith", { mail: { [DUST]: 2 } })]);
  const mailed = stageRows(saved, null, character)[0];
  assert.deepEqual(mailed.groups[0].name, "Alt Smith", "the part is there, so nothing is mailed again");
  assert.deepEqual(firstCraftsOf(mailed.steps[0]), [["First craft", "4×", DUST]]);
});

test("an alt keeps only what it needs of a part it holds, and mails your crafter the rest", function mailsSpareParts() {
  const data = boltsWithDustOnlyYouMake({});
  data.recipes.push({ id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[DUST, 1]] });
  data.levels[2] = [1, 100, 120, 140];
  const character = setUp(data);
  addMiner("Horde", [6]);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1, 2] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Smith", { bags: { [DUST]: 5 } })]);
  const steps = [
    guideStep({ recipeId: 2, itemId: 101, from: 1, to: 7, crafts: 6, makes: 1, cost: 6, reagents: [[DUST, 1]] }),
    guideStep({ recipeId: 1, itemId: 100, from: 7, to: 11, crafts: 4, makes: 1, cost: 400, reagents: [[BOLT, 1]] })
  ];
  const stage = stageRows(savedPlan(guideOf({ from: 1, to: 11, steps: steps })), null, character)[0];
  assert.deepEqual(linesOf(stage.groups[0].lines[stage.groups[0].lines.length - 1].items), [["3×", DUST, "in bags"], ["4×", BOLT, "4 crafted"]]);
  assert.deepEqual(stage.steps.map(firstCraftsOf), [[["First craft", "3×", DUST]], []]);
});

test("what your crafter makes for an alt from its bank is taken from the bank on the same card", function takesForAltsFirst() {
  const character = setUp(shirtsFromBoltsAndDust());
  addMiner("Horde", [6]);
  state.tsm = auctionHouse({ [LINEN]: auction(1), [WOOL]: auction(1), [BOLT]: auction(100) });
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [1] }, { name: "Enchanting", skillPoints: 100, recipeIds: [7] }];
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [WOOL]: 20 } })]);
  const groups = stageRows(savedPlan(guideOf({ from: 1, to: 5, steps: SHIRTS_FROM_BOLTS_AND_DUST })), null, character)[0].groups;
  const takes = groups.map(function takenOn(group) { return group.lines.filter(function isTake(line) { return line.label === "Take"; }).map(function itemsOf(line) { return linesOf(line.items); }); });
  assert.deepEqual(groups[0].lines.map(function labelOf(line) { return line.label; }), ["Take", "Craft", "Mail to Alt Smith"]);
  assert.deepEqual([takes[0], takes[takes.length - 1]], [[[["2×", WOOL, "in bank"]]], [[["4×", WOOL, "in bank"]]]]);
});

test("one alt makes all of a part, also what another alt that knows it crafts with, so its mail is never used up by the other", function oneMakerPerPart() {
  const character = setUp(shirtsFromBoltsAndDust());
  addMiner("Horde", [6]);
  state.snapshots["alt-smith"].professions.push({ name: "Enchanting", skillPoints: 100, recipeIds: [7] });
  state.settings.characters.splice(1, 0, { slug: "alt-forger", displayName: "Alt Forger", hiddenItemIds: [] });
  state.snapshots["alt-forger"] = Object.assign({}, state.snapshots["alt-smith"], { professions: [{ name: "Enchanting", skillPoints: 100, recipeIds: [7] }] });
  const saved = savedPlan(guideOf({ from: 1, to: 5, steps: SHIRTS_FROM_BOLTS_AND_DUST }));
  function dustCrafts(): unknown[][] {
    return stageRows(saved, null, character)[0].groups.flatMap(function craftsOf(group) {
      return group.lines.filter(function isDust(line) { return line.label === "Craft" && line.items[0].itemId === DUST; }).map(function lineOf(line) { return [group.name, line.items[0].quantity]; });
    });
  }
  assert.deepEqual(dustCrafts(), [["Alt Forger", "6×"]]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { mail: { [DUST]: 4 } }), inventoryCharacter("Alt Smith", { mail: { [DUST]: 2 } }), inventoryCharacter("Alt Forger", {})]);
  assert.deepEqual(dustCrafts(), [], "nothing is asked for again once it is mailed");
});

test("your crafter mails an alt what it holds of the materials that alt crafts with, first of all", function crafterMailsAlt() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [LINEN]: 3 } }), inventoryCharacter("Alt Smith", {})]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  const stage = stages[0];
  assert.deepEqual(otherCharacterTaking(stages, character, []).map(function nameOf(group) { return group.character; }), ["Alt Smith"], "your crafter isn't one of your other characters");
  assert.deepEqual(describeGroups(stage.groups), [
    [1, "Test Hero", "log in, mail", [["Mail to Alt Smith", "postage for 1 stack", [["3×", LINEN, "in bank"]]]], []],
    [2, "Alt Smith", "log in, collect the mail, buy, craft, mail", [["Collect the mail from Test Hero", "", [["3×", LINEN]]], ["Buy", "on the auction house", [["5×", LINEN]]], ["Craft", "", [["4×", BOLT]]], ["Mail to Test Hero (your crafter)", "postage for 1 stack", [["4×", BOLT, "4 crafted"]]]], []],
    [3, "Test Hero · bank and mailbox", "", [["Collect the mail from Alt Smith", "", [["4×", BOLT]]]], []]
  ]);
  assert.equal(stage.stillToBuy, 5 * 10 + 2 * 30, "both mails' postage counts");
});

test("the crafter's copy buttons and Tick all leave out what an alt buys", function crafterListLeavesOutAltBuys() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS, {
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1], [WOOL, 1]] }, SHIRTS_FROM_BOLTS.recipes[1]],
    prices: { [LINEN]: auction(10), [BOLT]: auction(100), [WOOL]: auction(5) }
  }));
  addMiner("Horde");
  const saved = savedPlan(buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  const stage = stageRows(saved, null, character)[0];
  assert.deepEqual(stage.materials.map(function buyOf(row) { return [row.itemId, row.buyer]; }), [[LINEN, "Alt Smith"], [WOOL, ""]]);
  assert.deepEqual([stage.toBuy, stage.hasToBuy, stage.hasMaterials], [[{ itemId: WOOL, quantity: 4, fromVendor: false }], true, true]);
  toggleStageBought(saved, stage);
  assert.deepEqual(saved.boughtMaterials, ["Apprentice:" + WOOL]);
  const ticked = stageRows(saved, null, character)[0];
  assert.deepEqual([ticked.allBought, ticked.toBuy, ticked.hasToBuy], [true, [], false]);
  assert.equal(ticked.stillToBuy, 8 * 10 + 30, "the alt's linen and its mail are still to pay");
});

function describeTree(rows: MaterialTreeRow[]): TreeSummary[] {
  return rows.map(function rowOf(row) {
    return {
      item: row.itemId,
      count: row.count,
      status: row.status,
      fixed: row.fixedSource,
      options: row.options.map(function optionOf(option) { return [option.label, option.copper, option.pressed, option.classes]; }),
      children: describeTree(row.children)
    };
  });
}

test("a material's Craft button prices what you still need by whole batches, as the crafting page does", function pricesRestByBatches() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [BOLT]: 1 } })]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS, {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Mining", itemId: BOLT, quantity: 2, reagents: [[LINEN, 2]] }
    ]
  }));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const bolts = describeTree(stageRows(savedPlan(guide), null, character)[0].steps[0].materialTree)[0];
  assert.deepEqual([bolts.item, bolts.count], [BOLT, "1 / 4 ×"]);
  assert.deepEqual(bolts.options, [["AH ", 300, false, "mode-button"], ["Craft · Alt Smith ", 40, true, "mode-button mode-button-recommended"]]);
});

test("a material's Craft button shows only when the plan can craft it, so a cooldown recipe only in a plan that uses cooldowns", function offersCooldownCraftOnlyWithCooldowns() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [BOLT]: 1 } })]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS, {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]], cooldown: 3600 }
    ]
  }));
  addMiner("Horde");
  function boltOptions(usesCooldowns: boolean, fields?: Partial<SavedGuide>): unknown[] {
    const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, planSupply({ usesCooldowns: usesCooldowns }));
    return describeTree(stageRows(savedPlan(guide, fields), null, character)[0].steps[0].materialTree)[0].options;
  }
  const bought = [["AH ", 300, true, "mode-button mode-button-recommended"]];
  assert.deepEqual(boltOptions(false), bought);
  assert.deepEqual(boltOptions(false, { materialChoices: { [BOLT]: "craft" } }), bought);
  assert.deepEqual(boltOptions(true), [["AH ", 300, false, "mode-button"], ["Craft · Alt Smith ", 60, true, "mode-button mode-button-recommended"]]);
});

test("a plan without cooldowns has your miner smelt a bar though a transmute with a cooldown is cheaper", function smeltsInsteadOfTransmuting() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS, {
    recipes: SHIRTS_FROM_BOLTS.recipes.concat([{ id: 6, profession: "Alchemy", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]], cooldown: 82800 }])
  }));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, planSupply({}));
  assert.equal(guide.total, 4 * 20);
  const bolts = describeTree(stageRows(savedPlan(guide), null, character)[0].steps[0].materialTree)[0];
  assert.deepEqual(bolts.options, [["AH ", 400, false, "mode-button"], ["Craft · Alt Smith ", 80, true, "mode-button mode-button-recommended"]]);
});

test("each step shows where its materials come from, and a chosen source is used for the whole plan", function choosesMaterialSource() {
  const inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [BOLT]: 1 } })]);
  const character = setUp(Object.assign({ inventory: inventory }, SHIRTS_FROM_BOLTS));
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  assert.deepEqual(describeTree(stageRows(saved, null, character)[0].steps[0].materialTree), [{
    item: BOLT, count: "1 / 4 ×", status: "material-row material-partial", fixed: "",
    options: [["AH ", 300, false, "mode-button"], ["Craft · Alt Smith ", 60, true, "mode-button mode-button-recommended"]],
    children: [{ item: LINEN, count: "0 / 6 ×", status: "material-row material-none", fixed: "", options: [["AH ", 60, true, "mode-button mode-button-recommended"]], children: [] }]
  }]);
  saved.materialChoices = { [BOLT]: "ah" };
  const stages = stageRows(saved, null, character);
  assert.deepEqual(describeTree(stages[0].steps[0].materialTree), [{
    item: BOLT, count: "1 / 4 ×", status: "material-row material-partial", fixed: "",
    options: [["AH ", 300, true, "mode-button"], ["Craft · Alt Smith ", 60, false, "mode-button mode-button-recommended"]],
    children: []
  }]);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[BOLT, "3×"]]);
});

test("a character of the other faction can't craft for you", function keepsFactionsApart() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  addMiner("Alliance");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[BOLT, "4×"]]);
});

test("adds up what a profession costs up to each trainer rank, rank training included, and none past where it gets stuck", function addsUpLevelingCosts() {
  setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 250, 260, 270] },
    prices: { [LINEN]: auction(10) },
    trainingCosts: { recipes: {}, ranks: { Tailoring: { Journeyman: 500, Expert: 5000 } } }
  });
  assert.deepEqual(levelingCosts("Tailoring", ANYONE, 0, false, currentSupply()), [1490 + 500, 2240 + 500 + 5000, null]);
});

function namesOf(character: Character): string[] {
  return professionChoices(character).map(function labelOf(choice) { return choice.label; });
}

test("lists only a character's own crafts and the secondary professions once it has two primaries", function listsOwnProfessions() {
  const character = setUp(LINEN_FROM_70_TO_80);
  assert.equal(namesOf(character)[0], "Alchemy");
  state.snapshots[character.slug].professions = [{ name: "Leatherworking", skillPoints: 50 }, { name: "Cooking", skillPoints: 10 }];
  assert.deepEqual(namesOf(character).slice(0, 3), ["Leatherworking (yours)", "Cooking (yours)", "Alchemy"]);
  assert.equal(namesOf(character).length, 8);
  state.snapshots[character.slug].professions.push({ name: "Skinning", skillPoints: 50 });
  assert.deepEqual(namesOf(character), ["Leatherworking", "Cooking", "First Aid"]);
});

test("says which trainer teaches a recipe and shows its recipe for one craft", function namesTrainer() {
  const character = setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 2, reagents: [[LINEN, 3]] }],
    levels: { 1: [160, 200, 210, 230] },
    prices: { [LINEN]: auction(10) },
    trainingCosts: { recipes: {}, ranks: {}, rankTrainers: { Tailoring: { Expert: [11052] } }, recipeTrainers: { 1: [11052] } }
  });
  state.questie = null;
  const guide = buildGuide("Tailoring", 160, 170, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].learn.map(function learnOf(row) { return [row.range, row.names, row.source?.text]; }), [["at 160", "Recipe 1", "A Tailoring trainer who teaches it"]]);
  assert.equal(stages[0].groups.flatMap(function linesOf(group) { return group.lines; }).filter(function isPattern(line) { return line.pattern !== null; }).length, 0);
  assert.deepEqual(stages[0].steps[0].recipe.lines, [{ className: "", text: "3× Linen Cloth" }]);
  assert.equal(stages[0].steps[0].recipe.subtitle, "One craft makes 2 and takes:");
});

test("recipes learned at one skill share a Learn row only when one trainer teaches them all", function learnRowsByTrainer() {
  setUp({ recipes: [], levels: {}, prices: {}, trainingCosts: { recipes: {}, ranks: {}, recipeTrainers: { 3: [7] }, everyTrainerRecipes: [1, 2] } });
  state.questie = null;
  const lessons = [1, 2, 3].map(function lessonOf(recipeId) {
    return { recipeId: recipeId, itemId: null, learnAt: 160, teachingItemId: null, cost: 0 };
  });
  const saved = savedPlan(guideOf({ profession: "Tailoring" }), { doneTasks: ["Expert:learn:160:3"] });
  const rows = learnRows(saved, SKILL_RANKS[2], lessons, []);
  assert.deepEqual(rows.map(function keysOf(row) { return [row.key, row.tickKey, row.names, row.done]; }), [["learn:160", "Expert:learn:160", "Recipe 1, Recipe 2", false], ["learn:160:3", "Expert:learn:160:3", "Recipe 3", true]]);
});

const ENCHANTING: ProfessionData = {
  recipes: [
    { id: 10, profession: "Enchanting", itemId: COPPER_ROD, quantity: 1, reagents: [[DUST, 1]] },
    { id: 11, profession: "Enchanting", itemId: SILVER_ROD, quantity: 1, reagents: [[DUST, 3]] },
    { id: 12, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 1]], tools: [373] },
    { id: 13, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 2]], tools: [374] }
  ],
  levels: { 10: [1, 1, 1, 1], 11: [1, 1, 1, 1], 12: [1, 10, 15, 20], 13: [10, 30, 35, 40] },
  prices: { [DUST]: auction(10) }
};

test("gets a rod once, the first time an enchant needs it, and lets a better rod cover the lesser ones", function getsRodOnce() {
  setUp(ENCHANTING);
  window.FOREVER_RECIPE_NAMES = { 12: "Enchant Bracer - Minor Health", 13: "Enchant Bracer - Minor Stamina" };
  const guide = buildGuide("Enchanting", 1, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to, step.tools || []]; }), [[12, 1, 16, [373]], [13, 16, 30, [374]]]);
  assert.equal(guide.steps[0].itemId, null);
  assert.equal(guide.steps[0].toolCost, 10);
  assert.equal(guide.steps[1].toolCost, 30);
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return lesson.recipeId; }), [12, 10, 13, 11]);
});

test("skipping the pattern of a rod leaves out the enchants that need it, and the skip note counts that", function skipsRodPattern() {
  const recipes = ENCHANTING.recipes.map(function rodFromPattern(recipe) {
    if (recipe.id === 11) {
      return Object.assign({}, recipe, { teachingItemId: PATTERN });
    }
    return recipe;
  }).concat([{ id: 14, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[WOOL, 1]] }]);
  setUp(Object.assign({}, ENCHANTING, { recipes: recipes, levels: Object.assign({ 14: [1, 30, 35, 40] }, ENCHANTING.levels), prices: { [DUST]: auction(10), [WOOL]: auction(100), [PATTERN]: auction(200) } }));
  function planned(skippedRecipeIds: number[]): Guide {
    return buildGuideCheckingPatterns("Enchanting", 10, 30, { knownRecipeIds: [12, 13], canCraft: ANYONE, ownedTools: [373], skippedRecipeIds: skippedRecipeIds }, currentSupply());
  }
  function recipesOf(guide: Guide): number[] {
    return guide.steps.map(function idOf(step) { return step.recipeId; });
  }
  const guide = planned([]);
  assert.deepEqual(recipesOf(guide), [12, 13]);
  assert.deepEqual(guide.lessons.map(function costOf(lesson) { return [lesson.recipeId, lesson.cost]; }), [[11, 200]]);
  const skipped = planned([11]);
  assert.equal(recipesOf(skipped).indexOf(13), -1);
  assert.equal(skipped.lessons.some(function isRod(lesson) { return lesson.recipeId === 11; }), false);
  assert.deepEqual(guide.skipCosts, [{ recipeId: 11, extra: skipped.total - guide.total, stuckAt: null }]);
  assert.ok(skipped.total > guide.total);
});

test("a rod whose recipe is skipped is bought at what it sells for, never taught for free", function buysRodWithSkippedRecipe() {
  setUp(Object.assign({}, ENCHANTING, { prices: { [DUST]: auction(10), [SILVER_ROD]: auction(500) }, trainingCosts: { recipes: { 11: 100 }, ranks: {} } }));
  window.FOREVER_CRAFTING_ITEMS[SILVER_ROD].bindOnPickup = false;
  function rodOf(skippedRecipeIds: number[]): unknown[] {
    const guide = buildGuide("Enchanting", 20, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [373], skippedRecipeIds: skippedRecipeIds }, currentSupply());
    return [guide.steps[0].toolCost, guide.lessons.map(function costOf(lesson) { return [lesson.recipeId, lesson.cost]; })];
  }
  assert.deepEqual(rodOf([]), [30, [[13, 0], [11, 100]]]);
  assert.deepEqual(rodOf([11]), [500, [[13, 0]]]);
});

test("a trainer recipe whose fee isn't earned back before the plan ends is left out, with no skip cost shown", function leavesOutPaidRecipe() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(50) },
    trainingCosts: { recipes: { 2: 1000 }, ranks: {} }
  });
  const options = { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] };
  assert.equal(buildGuide("Tailoring", 1, 5, options, currentSupply()).total, 1000 + 4 * 50);
  const guide = buildGuideCheckingPatterns("Tailoring", 1, 5, options, currentSupply());
  assert.equal(guide.total, 4 * 100);
  assert.deepEqual(guide.leftOutRecipeIds, [2]);
  assert.deepEqual(guide.skipCosts, []);
});

function cheapPattern(id: number, patternItemId: number): Recipe {
  return { id: id, profession: "Tailoring", itemId: 100 + id, quantity: 1, reagents: [[DUST, 1]], teachingItemId: patternItemId };
}

test("patterns that cost more than a trainer fee don't keep the fee from being tried", function triesTrainerFeesOnly() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] },
      cheapPattern(3, 901),
      cheapPattern(4, 902),
      cheapPattern(5, 903)
    ],
    levels: { 1: [1, 100, 120, 140], 2: [71, 170, 190, 210], 3: [1, 25, 25, 25], 4: [25, 50, 50, 50], 5: [50, 71, 71, 71] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(50), [DUST]: auction(1), 901: auction(1100), 902: auction(1100), 903: auction(1100) },
    trainingCosts: { recipes: { 2: 1000 }, ranks: {} }
  });
  const guide = buildGuideCheckingPatterns("Tailoring", 1, 75, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.lessons.map(function recipeOf(lesson) { return lesson.recipeId; }), [3, 4, 5, 1]);
  assert.equal(guide.total, 70 * 1 + 4 * 100 + 3 * 1100);
});

test("a pattern that no longer pays once a trainer fee is left out is left out too", function checksPatternsAfterFees() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] },
      cheapPattern(3, 901)
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140], 3: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(200), [WOOL]: auction(50), [DUST]: auction(62), 901: auction(600) },
    trainingCosts: { recipes: { 2: 650 }, ranks: {} }
  });
  const guide = buildGuideCheckingPatterns("Tailoring", 1, 3, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.total, 2 * 200);
  assert.deepEqual(guide.leftOutRecipeIds, [2, 3]);
  assert.deepEqual(guide.skipCosts, []);
});

function comparedWithFreshPlans(from: number, to: number, leftOut: number): { reused: number; variants: number } {
  const options = { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] };
  const withoutIt = Object.assign({ leftOutRecipeIds: [leftOut] }, options);
  function withoutLeftOut(guide: Guide): Guide {
    return Object.assign({}, guide, { leftOutRecipeIds: [] });
  }
  const earlier: PlannedGuide[] = [];
  const first = guideVariants("Tailoring", from, to, options, currentSupply(), earlier);
  const next = guideVariants("Tailoring", from, to, withoutIt, currentSupply(), earlier);
  assert.deepEqual(next.map(withoutLeftOut), guideVariants("Tailoring", from, to, withoutIt, currentSupply()).map(withoutLeftOut));
  return { reused: next.filter(function isEarlier(guide) { return first.includes(guide); }).length, variants: next.length };
}

test("plans tried without a pattern that never came up are taken from the plans already made", function reusesPlans() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [1, 30, 40, 50] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(30), [PATTERN]: auction(50) }
  });
  const compared = comparedWithFreshPlans(1, 20, 2);
  assert.equal(compared.reused, compared.variants);
});

test("a pattern the plan learns, a part of another craft or one that only kept it from switching is planned again without it", function plansAgain() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [1, 30, 40, 50] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(10), [PATTERN]: auction(50) }
  });
  assert.equal(comparedWithFreshPlans(1, 20, 2).reused, 0);
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 2, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN },
      { id: 3, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [1, 2, 3, 4], 3: [1, 30, 40, 50] },
    prices: { [BOLT]: auction(100), [WOOL]: auction(90), [LINEN]: auction(10), [PATTERN]: auction(5000) }
  });
  assert.equal(comparedWithFreshPlans(1, 20, 2).reused, 0);
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], teachingItemId: PATTERN },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[DUST, 1]] }
    ],
    levels: { 1: [1, 300, 320, 340], 2: [12, 300, 320, 340], 3: [12, 12, 22, 32] },
    prices: { [LINEN]: auction(100), [WOOL]: auction(92), [DUST]: auction(84), [PATTERN]: auction(10) }
  });
  const options = { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] };
  assert.deepEqual(buildGuide("Tailoring", 5, 20, options, currentSupply()).lessons.map(function idOf(lesson) { return lesson.recipeId; }), [1], "the pattern is never learned");
  assert.equal(comparedWithFreshPlans(5, 20, 2).reused, 0);
});

test("doesn't get a rod the character already has a better one of", function skipsOwnedRod() {
  setUp(ENCHANTING);
  const guide = buildGuide("Enchanting", 1, 10, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [374] }, currentSupply());
  assert.equal(guide.steps[0].tools, undefined);
  assert.equal(guide.steps[0].toolCost, undefined);
});

test("a rod counts as owned only where the crafter can get it: its own, or an alt's that can be mailed and isn't left out", async function ownsRodByStockRules() {
  const character = setUp(ENCHANTING);
  state.snapshots[character.slug].professions = [{ name: "Enchanting", skillPoints: 1, recipeIds: [] }];
  guideForm.profession = "Enchanting";
  guideForm.from = 1;
  guideForm.to = 10;
  async function rodBought(holder: string): Promise<boolean> {
    state.inventory = inventoryOf([inventoryCharacter(holder, { bags: { [COPPER_ROD]: 1 } })]);
    await makeGuide(planAsked(), "easy");
    const saved = savedGuide(character, "Enchanting", "easy");
    assert.ok(saved);
    return saved.guide.steps[0].tools !== undefined;
  }
  assert.equal(await rodBought("Test Hero"), false);
  assert.equal(await rodBought("Alt"), true);
  window.FOREVER_CRAFTING_ITEMS[COPPER_ROD].bindOnPickup = false;
  assert.equal(await rodBought("Alt"), false);
  const saved = savedGuide(character, "Enchanting", "easy");
  assert.ok(saved);
  toggleIgnoredCharacter(saved, "Alt");
  assert.equal(await rodBought("Alt"), true);
});

test("plans the rod with the step's materials and names the enchant", function plansRod() {
  const character = setUp(ENCHANTING);
  window.FOREVER_RECIPE_NAMES = { 12: "Enchant Bracer - Minor Health" };
  const guide = buildGuide("Enchanting", 1, 10, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide), null, character);
  const step = stages[0].steps[0];
  assert.deepEqual(firstCraftsOf(step), [["First craft", "1×", COPPER_ROD]]);
  assert.deepEqual(stages[0].requirements.map(function requirementOf(row) { return [row.text, row.met]; }).slice(-1), [["Runed Copper Rod, made or bought below", false]]);
  assert.equal(step.recipe.title, "Enchant Bracer - Minor Health");
  assert.equal(step.recipe.subtitle, "One enchant takes:");
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[DUST, "10×"]]);
});

const ROD_OF_ITS_OWN_MOTES: ProfessionData = {
  recipes: [
    { id: 10, profession: "Enchanting", itemId: COPPER_ROD, quantity: 1, reagents: [[MOTE, 1]] },
    { id: 11, profession: "Enchanting", itemId: MOTE, quantity: 1, reagents: [[DUST, 1]], tools: [373] },
    { id: 12, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[MOTE, 1]], tools: [373] }
  ],
  levels: { 10: [1, 1, 1, 1], 11: [1, 1, 1, 1], 12: [1, 10, 15, 20] },
  prices: { [DUST]: auction(10), [MOTE]: auction(25) }
};

test("a rod's part that takes the rod itself to make is bought for the rod, and crafted for the enchants after it", function buysPartThatNeedsItsRod() {
  const character = setUp(ROD_OF_ITS_OWN_MOTES);
  const guide = buildGuide("Enchanting", 1, 10, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(firstCraftsOf(stage.steps[0]), [["First craft", "1×", COPPER_ROD], ["First craft", "9×", MOTE]]);
  assert.deepEqual(buysOf(stage), [[DUST, "9×", 90], [MOTE, "1×", 25]]);
});

test("a part bought for the rod goes into the rod after a /reload, not into the enchants that come after it", function usesBoughtPartForItsRod() {
  const character = setUp(ROD_OF_ITS_OWN_MOTES);
  const guide = buildGuide("Enchanting", 1, 10, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  state.inventory = heroHolding({ [DUST]: 9, [MOTE]: 1 }, 1000);
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(firstCraftsOf(stage.steps[0]), [["First craft", "1×", COPPER_ROD], ["First craft", "9×", MOTE]]);
  assert.deepEqual(stage.toBuy, []);
  assert.deepEqual(stage.steps[0].materialTree.map(function itemOf(row) { return row.itemId; }), [MOTE, COPPER_ROD]);
});

test("compares every primary crafting profession for any character, with the ones it can plan clickable", function comparesProfessions() {
  const character = setUp(LINEN_FROM_70_TO_80);
  state.tsm = auctionHouse(LINEN_FROM_70_TO_80.prices, { scope: "PvP Horde" });
  state.snapshots[character.slug].professions = [{ name: "Leatherworking", skillPoints: 50 }, { name: "Skinning", skillPoints: 50 }];
  compareProfessions();
  const rows = comparisonRows(character);
  assert.deepEqual(rows.map(function nameOf(row) { return row.name; }).sort(), ["Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Leatherworking", "Tailoring"]);
  assert.deepEqual(rows.filter(function isChoosable(row) { return row.choosable; }).map(function nameOf(row) { return row.name; }), ["Leatherworking"]);
  state.tsm = auctionHouse(LINEN_FROM_70_TO_80.prices, { scope: "Normal Alliance" });
  assert.deepEqual(comparisonRows(character), []);
});

test("Compare professions lists a profession that earns gold before the ones that cost gold, and one without a price last", function sortsBySignedCost() {
  function row(name: string, copper: number, hasCost: boolean): ComparisonRow {
    return { key: name, name: name, cells: [{ key: 300, copper: copper, hasCost: hasCost }], choosable: false };
  }
  const rows = [row("Costs little", 500, true), row("No price", 0, false), row("Earns a lot", -9000, true), row("Earns little", -100, true)];
  assert.deepEqual(rows.sort(compareRowsByCost).map(function nameOf(entry) { return entry.name; }), ["Earns a lot", "Earns little", "Costs little", "No price"]);
});

test("Compare professions counts no Bartering and no disenchanting, so its numbers are the same for any player", function comparesWithoutPerks() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { levels: { 1: [1, 200, 250, 300] } }));
  window.FOREVER_CRAFTING_ITEMS[LINEN].vendorPrice = 100;
  state.questie = questieDetails({ items: { [LINEN]: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  function tailoringCells(): ComparisonRow["cells"] {
    compareProfessions();
    const row = comparisonRows(character).find(function isTailoring(entry) { return entry.name === "Tailoring"; });
    assert.ok(row);
    return row.cells;
  }
  const plain = tailoringCells();
  assert.equal(plain[0].copper, 149 * 100);
  state.snapshots[character.slug].perks = { Bartering: 2 };
  state.settings.characters.push({ slug: "alt-enchanter", displayName: "Alt Enchanter", hiddenItemIds: [] });
  state.snapshots["alt-enchanter"] = { level: 30, className: "Mage", factionType: "HORDE", faction: "Horde", ruleset: "Normal", equipment: {}, professions: [{ name: "Enchanting", skillPoints: 100 }], reputations: {} };
  assert.equal(planSupply({}).barteringRank, 2);
  assert.equal(planSupply({}).hasEnchanter, true);
  assert.deepEqual(tailoringCells(), plain);
});

test("Compare professions counts everyone as Neutral, whatever your own standings", function comparesAsNeutral() {
  const character = setUpTimbermawPattern({});
  function tailoringTo150(): number | undefined {
    compareProfessions();
    return comparisonRows(character).find(function isTailoring(row) { return row.name === "Tailoring"; })?.cells[0].copper;
  }
  assert.equal(tailoringTo150(), 149 * 100);
  state.snapshots[character.slug].reputations = { [TIMBERMAW_HOLD]: HONORED };
  assert.deepEqual(lessonsTo11(), [[50, 50]]);
  assert.equal(tailoringTo150(), 149 * 100);
});

const SHIRTS_FROM_OWN_BOLTS: ProfessionData = {
  recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
    { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
  ],
  levels: { 1: [1, 100, 120, 140], 5: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(10) }
};

test("a saved plan crafts a part of its own profession only when the crafter knows it or the plan has taught it by then", function buysPartsNobodyTeaches() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { prices: { [LINEN]: auction(10), [BOLT]: auction(100) } }));
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 11, crafts: 10, reagents: [[BOLT, 1]] });
  function boltsOf(fields: Partial<Guide>): number[] {
    const bolts = planSteps(savedPlan(guideOf(Object.assign({ from: 1, to: 11, steps: [step] }, fields))), crafterContext(character, "Tailoring", 1, []), planSupply({})).steps[0].plans[0].root;
    return [bolts.buyQuantity, bolts.craftCount];
  }
  assert.deepEqual(boltsOf({}), [10, 0]);
  assert.deepEqual(boltsOf({ lessons: [{ recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: null, cost: 0 }] }), [0, 10]);
  assert.deepEqual(boltsOf({ lessons: [{ recipeId: 5, itemId: BOLT, learnAt: 11, teachingItemId: null, cost: 0 }] }), [10, 0]);
  state.snapshots[character.slug].professions = [{ name: "Tailoring", skillPoints: 1, recipeIds: [5] }];
  assert.deepEqual(boltsOf({}), [0, 10]);
  assert.deepEqual(boltsOf({ skippedRecipeIds: [5] }), [10, 0]);
});

test("a saved plan crafts no part whose recipe is taught only partway through the step", function buysPartsTaughtMidStep() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { levels: { 1: [1, 100, 120, 140], 5: [6, 100, 120, 140] }, prices: { [LINEN]: auction(10), [BOLT]: auction(100) } }));
  const step = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 11, crafts: 10, reagents: [[BOLT, 1]] });
  const saved = savedPlan(guideOf({ from: 1, to: 11, steps: [step], lessons: [{ recipeId: 5, itemId: BOLT, learnAt: 6, teachingItemId: null, cost: 0 }] }));
  assert.equal(planSteps(saved, crafterContext(character, "Tailoring", 1, []), planSupply({})).steps[0].plans[0].root.craftCount, 0);
});

test("a point left over at a trainer rank's cap never goes to a recipe that can only be learned from there", function leftoverPointWaitsForLesson() {
  setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, {
    recipes: SHIRTS_FROM_OWN_BOLTS.recipes.concat([{ id: 3, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }]),
    levels: { 1: [1, 100, 120, 140], 3: [75, 100, 120, 140], 5: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(1) }
  }));
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 70, 75, 2], [3, 75, 80, 5]]);
  assert.deepEqual(guide.steps[0].extraCrafts, [[BOLT, 1]]);
  assert.deepEqual(guide.lessons.map(function learned(lesson) { return [lesson.recipeId, lesson.learnAt]; }), [[3, 75]]);
});

test("a point left over never goes to a recipe whose tool the crafter lacks", function leftoverPointNeedsNoNewTool() {
  setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, {
    recipes: SHIRTS_FROM_OWN_BOLTS.recipes.concat([{ id: 3, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]], tools: [373] }]),
    levels: { 1: [1, 100, 120, 140], 3: [1, 100, 120, 140], 5: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(1) }
  }));
  const guide = buildGuide("Tailoring", 70, 75, { knownRecipeIds: [1, 3, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 70, 75, 2]]);
  assert.deepEqual(guide.steps[0].extraCrafts, [[BOLT, 1]]);
});

test("a recipe that rarely gives a point still counts while the parts it is made from give points", function countsPartsPointsForRareRecipe() {
  setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { levels: { 1: [1, 60, 80, 100], 5: [1, 150, 170, 190] } }));
  const guide = buildGuide("Tailoring", 97, 99, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.equal(guide.stuckAt, null);
  assert.ok(guide.steps.some(function makesShirts(step) { return step.recipeId === 1; }));
});

function stepsOf(guide: Guide): number[][] {
  return guide.steps.map(function summary(step) { return [step.recipeId, step.from, step.to, step.crafts]; });
}

test("counts the skill from crafting a recipe's own components", function countsComponentSkill() {
  const character = setUp(SHIRTS_FROM_OWN_BOLTS);
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 11, 5]]);
  assert.equal(guide.total, 5 * 20);
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return lesson.recipeId; }), [1, 5]);
  const stages = stageRows(savedPlan(guide), null, character);
  const row = stages[0].steps[0];
  assert.deepEqual(row.prep.map(function prepOf(prep) { return [prep.range, prep.crafts, prep.itemId, prep.reagents, prep.keep]; }), [["1 → 6", "5×", BOLT, "10× Linen Cloth", "Keep them for the Recipe 1"]]);
  assert.deepEqual(describeTree(row.prep[0].materialTree).map(function itemOf(entry) { return [entry.item, entry.count]; }), [[LINEN, "0 / 10 ×"]]);
  assert.deepEqual(describeTree(row.materialTree).map(function itemOf(entry) { return [entry.item, entry.count, entry.fixed, entry.children.length]; }), [[BOLT, "5 / 5 ×", "Made in the step above", 0]]);
  assert.equal(row.prep[0].bar.title, "orange 1–6");
  assert.equal(row.bar.title, "orange 6–11");
  assert.equal(row.craftsText, "5×");
  assert.equal(row.from, 6);
  assert.deepEqual(row.firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "10×"]]);
});

test("a component crafted for skill can be ticked on its own, and then counts as made for its step", function ticksComponent() {
  const character = setUp(SHIRTS_FROM_OWN_BOLTS);
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  const before = stageRows(saved, null, character)[0].steps[0];
  assert.equal(before.prep[0].done, false);
  togglePreps(saved, [before.prep[0].tick]);
  assert.deepEqual(saved.donePrep?.map(function withoutTime(tick) { return [tick.step, tick.itemId, tick.recipeId, tick.count, typeof tick.at]; }), [[0, BOLT, 5, 5, "number"]]);
  const stages = stageRows(saved, null, character);
  const row = stages[0].steps[0];
  assert.deepEqual(row.prep.map(function prepOf(prep) { return [prep.range, prep.crafts, prep.itemId, prep.done]; }), [["1 → 6", "5×", BOLT, true]]);
  assert.equal(row.from, 6);
  assert.equal(row.done, false);
  assert.deepEqual(row.firstCrafts, []);
  assert.equal(row.uses, "");
  assert.deepEqual(describeTree(row.materialTree).map(function itemOf(entry) { return [entry.item, entry.count, entry.fixed]; }), [[BOLT, "5 / 5 ×", "Made in the step above"]]);
  assert.deepEqual(stages[0].materials, []);
  togglePreps(saved, [row.prep[0].tick]);
  assert.deepEqual(saved.donePrep, []);
  assert.deepEqual(stageRows(saved, null, character)[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "10×"]]);
});

function heroHolding(bags: Record<string, number>, savedAt: number): Inventory {
  return inventoryOf([inventoryCharacter("Test Hero", { bags: bags, writtenAt: savedAt })]);
}

function boltRows(row: StepRow): string[][] {
  return describeTree(row.materialTree).filter(function isBolt(entry) { return entry.item === BOLT; }).map(function shown(entry) { return [entry.count, entry.fixed]; });
}

test("a component ticked after the last inventory read is used first for its step, before the same item in your bags", function usesTickedComponentFirst() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: heroHolding({ [BOLT]: 3 }, 1000) }));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5, at: 2000 }] });
  const row = stageRows(saved, null, character)[0].steps[0];
  assert.deepEqual(boltRows(row), [["5 / 5 ×", "Made in the step above"]]);
});

test("a component ticked before the last inventory read is in your bags by then, so it isn't counted twice", function doesNotCountComponentTwice() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: heroHolding({ [BOLT]: 5 }, 1000) }));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5, at: 500 }] });
  const stages = stageRows(saved, null, character);
  assert.deepEqual(boltRows(stages[0].steps[0]), [["5 / 5 ×", "Owned"]]);
  assert.deepEqual(stages[0].materials, []);
});

test("a tick counts against when the crafter's own save was written, not another character's newer save or an earlier read in game", function ticksAgainstCraftersSave() {
  function boltsShown(heroWrittenAt: number): string[][] {
    const inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { [BOLT]: 5 }, writtenAt: heroWrittenAt }), inventoryCharacter("Alt", { writtenAt: 9000 })]);
    const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: inventory }));
    const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
    const saved = savedPlan(guide, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5, at: 2000 }] });
    return boltRows(stageRows(saved, null, character)[0].steps[0]);
  }
  assert.deepEqual(boltsShown(3000), [["5 / 5 ×", "Owned"]]);
  assert.deepEqual(boltsShown(1500)[0], ["5 / 5 ×", "Made in the step above"]);
});

const BOLTS_THEN_SHIRTS: Guide = {
  profession: "Tailoring", from: 1, to: 15, lessons: [], total: 280, stuckAt: null,
  steps: [
    { recipeId: 5, itemId: BOLT, from: 1, to: 10, crafts: 9, unitCost: 20, cost: 180, color: "orange", reagents: [[LINEN, 2]], makes: 1 },
    { recipeId: 1, itemId: 100, from: 10, to: 15, crafts: 5, unitCost: 20, cost: 100, color: "orange", reagents: [[BOLT, 1]], makes: 1 }
  ]
};

test("a step ticked after the last inventory read still hands its products to the steps after it", function handsOnTickedProducts() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: heroHolding({}, 1000) }));
  function linenToBuy(doneAt: number): (number | string)[][] {
    const saved = savedPlan(BOLTS_THEN_SHIRTS, { doneSteps: [0], doneStepsAt: { 0: doneAt } });
    return stageRows(saved, null, character)[0].materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity]; });
  }
  assert.deepEqual(linenToBuy(2000), []);
  assert.deepEqual(linenToBuy(500), [[LINEN, "10×"]]);
});

function buysOf(stage: { materials: { itemId: number; quantity: string; cost: number }[] }): (number | string)[][] {
  return stage.materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity, entry.cost]; });
}

test("a step's price is what its material tree buys: a component ticked after the save costs nothing more", function pricesTickedComponentAsMade() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: heroHolding({}, 1000) }));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5, at: 2000 }] });
  const stage = stageRows(saved, null, character)[0];
  assert.deepEqual(boltRows(stage.steps[0]), [["5 / 5 ×", "Made in the step above"]]);
  assert.deepEqual(buysOf(stage), []);
  assert.deepEqual([stage.steps[0].step.cost, stage.cost], [0, 0]);
});

const BOLTS_THEN_SHIRTS_WITH_LINEN: ProfessionData = {
  recipes: [
    { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
    { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 1], [LINEN, 1]] }
  ],
  levels: { 5: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
  prices: { [LINEN]: auction(10) }
};

const BOLTS_THEN_LINEN_SHIRTS: Guide = guideOf({ from: 1, to: 15, steps: [
  guideStep({ recipeId: 5, itemId: BOLT, from: 1, to: 10, crafts: 9, cost: 180, makes: 1, reagents: [[LINEN, 2]] }),
  guideStep({ recipeId: 2, itemId: 101, from: 10, to: 15, crafts: 5, cost: 50, makes: 1, reagents: [[BOLT, 1], [LINEN, 1]] })
] });

test("a step's price is what its material tree buys: a step ticked after the save has used what it took from your bags", function pricesAfterTickedStep() {
  const character = setUp(Object.assign({}, BOLTS_THEN_SHIRTS_WITH_LINEN, { inventory: heroHolding({ [LINEN]: 18 }, 1000) }));
  state.tsm = auctionHouse({ [LINEN]: auction(10) }, { saleRates: { [LINEN]: 1 }, soldPerDay: { [LINEN]: 100 } });
  const saved = savedPlan(BOLTS_THEN_LINEN_SHIRTS, { doneSteps: [0], doneStepsAt: { 0: 2000 } });
  const stage = stageRows(saved, null, character)[0];
  assert.deepEqual(boltRows(stage.steps[1]), [["5 / 5 ×", "Owned"]]);
  assert.deepEqual(buysOf(stage), [[LINEN, "5×", 50]]);
  assert.equal(stage.steps[1].step.cost, 50);
});

test("a step ticked after a save made part-way through it takes from your bags only what was left at that save", function ticksRestOfStep() {
  const character = setUp(Object.assign({}, BOLTS_THEN_SHIRTS_WITH_LINEN, { inventory: heroHolding({ [LINEN]: 13, [BOLT]: 5 }, 1000) }));
  const saved = savedPlan(BOLTS_THEN_LINEN_SHIRTS, { doneSteps: [0], doneStepsAt: { 0: 2000 } });
  assert.deepEqual(buysOf(stageRows(saved, 6, character)[0]), []);
  assert.deepEqual(buysOf(stageRows(saved, 1, character)[0]), [[LINEN, "5×", 50]]);
});

test("a step's price is what its material tree buys: a finished step's parts count as made only while your bags still hold them", function pricesFinishedPartsByBags() {
  function shirtStep(bolts: number): (number | string | (number | string)[][])[] {
    const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { inventory: heroHolding({ [BOLT]: bolts }, 1000) }));
    const saved = savedPlan(BOLTS_THEN_SHIRTS, { doneSteps: [0], doneStepsAt: { 0: 500 } });
    const stage = stageRows(saved, null, character)[0];
    return [stage.steps[1].step.cost, buysOf(stage)];
  }
  assert.deepEqual(shirtStep(0), [100, [[LINEN, "10×", 100]]]);
  assert.deepEqual(shirtStep(5), [0, []]);
});

test("ticking a step keeps when, so it counts as made until the inventory is read again", function keepsTickTime() {
  setUp(SHIRTS_FROM_OWN_BOLTS);
  const saved = savedPlan(BOLTS_THEN_SHIRTS);
  toggleSteps(saved, [0]);
  assert.deepEqual([saved.doneSteps, typeof saved.doneStepsAt?.[0]], [[0], "number"]);
  toggleSteps(saved, [0]);
  assert.deepEqual([saved.doneSteps, saved.doneStepsAt], [[], {}]);
});

test("a component made in the step above and the same item for the rest of a merged step show as one row", function joinsMadeAndOwnedRows() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { prices: { [LINEN]: auction(10), [BOLT]: auction(15) }, inventory: heroHolding({ [BOLT]: 3 }, 1000) }));
  const shirtsWithBolts: GuideStep = { recipeId: 1, itemId: 100, from: 1, to: 6, crafts: 5, unitCost: 40, cost: 200, color: "orange", reagents: [[BOLT, 1]], makes: 1, craftedForPoints: [BOLT] };
  const guide: Guide = { profession: "Tailoring", from: 1, to: 11, lessons: [], total: 300, stuckAt: null, steps: [shirtsWithBolts, Object.assign({}, shirtsWithBolts, { from: 6, to: 11, cost: 100, craftedForPoints: [] })] };
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0];
  assert.deepEqual(boltRows(row), [["8 / 10 ×", "5 made in the step above"]]);
});

test("a part made in the step above counts the items its crafts make, not the number of crafts", function countsItemsMadeAbove() {
  const recipes = [SHIRTS_FROM_OWN_BOLTS.recipes[0], Object.assign({}, SHIRTS_FROM_OWN_BOLTS.recipes[1], { quantity: 3 })];
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { recipes: recipes }));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0];
  assert.deepEqual(row.prep.map(function prepOf(prep) { return prep.itemId; }), [BOLT]);
  assert.deepEqual(boltRows(row), [["7 / 7 ×", "Made in the step above"]]);
});

test("a step's skill bar shows how much of it is each colour, with a sharp change between them", function colorsSkillBar() {
  const character = setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 50, 53, 70] },
    prices: { [LINEN]: auction(10) }
  });
  const guide = buildGuide("Tailoring", 50, 60, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0];
  assert.equal(row.bar.title, "yellow 50–53, green 53–60");
  assert.equal(row.craftsText, "about " + row.step.crafts + "×");
  assert.match(row.craftsHint, /craft until you reach 60/);
  assert.equal(row.bar.background, "linear-gradient(90deg, var(--bar-yellow) 0.0%, var(--bar-yellow) 30.0%, var(--bar-green) 33.0%, var(--bar-green) 100.0%)");
});

test("hovering a step's skill bar shows where its recipe turns each colour and how long every craft is a point", function explainsSkillBar() {
  const character = setUp({
    recipes: [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }],
    levels: { 1: [1, 50, 53, 70] },
    prices: { [LINEN]: auction(10) }
  });
  function barOf(rank: number): SkillBar {
    const guide = buildGuide("Tailoring", 50, 60, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [], workingOvertimeRank: rank }, currentSupply());
    return stageRows(savedPlan(guide), null, character)[0].steps[0].bar;
  }
  const plain = barOf(0);
  assert.equal(plain.name, "Recipe 1");
  assert.deepEqual(plain.ranges.map(function rangeOf(range) { return [range.name, range.range, range.classes.includes("tooltip-irrelevant")]; }), [["Orange", "1 – 49", true], ["Yellow", "50 – 52", false], ["Green", "53 – 69", false], ["Grey", "from 70", true]]);
  assert.equal(plain.sureText, "Every craft gives a point from 1 to 50");
  assert.equal(barOf(5).sureText, "Every craft gives a point from 1 to 53 (with Working Overtime)");
});

test("an odd point after crafting a recipe with its own component takes one more of the cheapest orange craft, not another pair", function takesCheapestLeftoverCraft() {
  const character = setUp(SHIRTS_FROM_OWN_BOLTS);
  const guide = buildGuide("Tailoring", 1, 12, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 12, 5]]);
  assert.deepEqual(guide.steps[0].extraCrafts, [[BOLT, 1]]);
  assert.equal(guide.total, 6 * 20);
  const stages = stageRows(savedPlan(guide), null, character);
  const row = stages[0].steps[0];
  assert.deepEqual(row.prep.map(function prepOf(prep) { return [prep.range, prep.crafts, prep.itemId]; }), [["1 → 7", "6×", BOLT]]);
  assert.deepEqual([row.from, row.step.crafts], [7, 5]);
  assert.deepEqual(describeTree(row.materialTree).map(function itemOf(entry) { return [entry.item, entry.count, entry.fixed]; }), [[BOLT, "5 / 5 ×", "Made in the step above"]]);
  assert.deepEqual(describeTree(row.prep[0].materialTree).map(function itemOf(entry) { return [entry.item, entry.count]; }), [[LINEN, "0 / 12 ×"]]);
  assert.deepEqual(stages[0].materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "12×"]]);
});

const SHIRTS_FROM_BOLTS_TURNING_YELLOW: ProfessionData = Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { levels: { 1: [1, 30, 45, 60], 5: [1, 20, 30, 40] } });

test("components that are sure points when made first are counted that way, though they turn yellow later in the step", function countsComponentsMadeFirst() {
  const character = setUp(SHIRTS_FROM_BOLTS_TURNING_YELLOW);
  const guide = buildGuide("Tailoring", 1, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 30, 14]]);
  assert.deepEqual(guide.steps[0].extraCrafts, [[BOLT, 1]]);
  assert.equal(guide.total, 15 * 20);
  const stages = stageRows(savedPlan(guide), null, character);
  const row = stages[0].steps[0];
  assert.deepEqual(row.prep.map(function prepOf(prep) { return [prep.range, prep.crafts, prep.itemId]; }), [["1 → 16", "15×", BOLT]]);
  assert.deepEqual([row.from, row.craftsText, row.craftsHint], [16, "14×", "Every craft gives a point"]);
  assert.deepEqual(stages[0].materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "30×"]]);
});

function shirtsOfBoltsAndWool(levels: ProfessionData["levels"]): ProfessionData {
  return { recipes: [
    { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1], [WOOL, 1]] },
    { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
    { id: 6, profession: "Tailoring", itemId: WOOL, quantity: 1, reagents: [[DUST, 1]] }
  ], levels: levels, prices: { [LINEN]: auction(10), [WOOL]: auction(10) } };
}

test("a step whose parts may give points counts its crafts from where making the parts first leaves you on average", function countsUnsurePartsFirst() {
  setUp(shirtsOfBoltsAndWool({ 1: [1, 1, 21, 41], 5: [1, 1, 11, 21] }));
  const guide = buildGuide("Tailoring", 1, 21, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 21, 15]]);
  assert.equal(guide.total, 15 * 30);
});

test("a step's parts are counted first too when its other materials come from your bags", function countsPartsFirstWithHeldMaterials() {
  setUp(shirtsOfBoltsAndWool({ 1: [1, 30, 45, 60], 5: [1, 20, 30, 40] }));
  const guide = buildGuide("Tailoring", 1, 30, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [], held: new Map([[WOOL, 100]]) }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 30, 14]]);
  assert.deepEqual(guide.steps[0].extraCrafts, [[BOLT, 1]]);
});

test("a step counts no points from a part that the parts made before it leave grey", function countsPartsInPageOrder() {
  setUp(Object.assign(shirtsOfBoltsAndWool({ 1: [1, 30, 45, 60], 5: [1, 30, 45, 60], 6: [1, 1, 5, 14] }), { prices: { [LINEN]: auction(10), [BOLT]: auction(19), [WOOL]: auction(10), [DUST]: auction(8) } }));
  const guide = buildGuide("Tailoring", 10, 25, { knownRecipeIds: [1, 5, 6], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 10, 25, 8]]);
});

test("a step counted with its parts first counts only the items it makes as made", function countsMadeItemsOfPartsFirst() {
  setUp(SHIRTS_FROM_BOLTS_TURNING_YELLOW);
  window.FOREVER_CRAFT_PRODUCTS = { 100: [10, 1, 10, ""] };
  try {
    const guide = buildGuide("Tailoring", 1, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
    assert.deepEqual(stepsOf(guide), [[1, 1, 30, 14]]);
    assert.equal(guide.moneyBack, 14 * 10);
  } finally {
    window.FOREVER_CRAFT_PRODUCTS = undefined;
  }
});

test("parts already in your bags count for a step with an extra part craft, as for any step whose parts give points", function usesHeldPartsWithExtraCraft() {
  setUp(SHIRTS_FROM_BOLTS_TURNING_YELLOW);
  const guide = buildGuide("Tailoring", 1, 30, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const character = setUp(Object.assign({}, SHIRTS_FROM_BOLTS_TURNING_YELLOW, { inventory: heroHolding({ [BOLT]: 8 }, 1000) }));
  const stage = stageRows(savedPlan(guide), null, character)[0];
  assert.deepEqual(stage.materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "14×"]]);
});

function boltsForSureShirts(boltsPerCraft: number): ProfessionData {
  return {
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: boltsPerCraft, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 20, 30, 40], 5: [1, 1, 1, 20] },
    prices: { [LINEN]: auction(10) }
  };
}

test("a component that may not give a point is a first craft, and the step it is for keeps the whole range", function keepsRangeForUnsureComponent() {
  const character = setUp(boltsForSureShirts(3));
  const guide = buildGuide("Tailoring", 10, 13, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 10, 13, 3]]);
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0];
  assert.deepEqual(row.prep, []);
  assert.deepEqual(row.firstCrafts.map(function lineOf(craft) { return [craft.line.items[0].quantity, craft.line.items[0].itemId, craft.line.note]; }), [["1×", BOLT, "makes 3, 3 per craft, may give a point"]]);
  assert.deepEqual([row.from, row.craftsText, row.craftsHint], [10, "3×", "Every craft gives a point"]);
});

test("a ticked first craft counts as made, every item its crafts make, and stays on the page to untick", function ticksFirstCraft() {
  const character = setUp(boltsForSureShirts(3));
  const guide = buildGuide("Tailoring", 10, 13, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  togglePreps(saved, stageRows(saved, null, character)[0].steps[0].firstCrafts[0].ticks);
  const ticked = stageRows(saved, null, character)[0];
  assert.deepEqual(ticked.steps[0].firstCrafts.map(function lineOf(craft) { return [craft.line.items[0].quantity, craft.line.done]; }), [["1×", true]]);
  assert.deepEqual(describeTree(ticked.steps[0].materialTree).map(function itemOf(entry) { return [entry.item, entry.count, entry.fixed]; }), [[BOLT, "3 / 3 ×", "Made in the step above"]]);
  assert.deepEqual(ticked.materials, []);
  togglePreps(saved, ticked.steps[0].firstCrafts[0].ticks);
  const unticked = stageRows(saved, null, character)[0];
  assert.deepEqual(unticked.steps[0].firstCrafts.map(function lineOf(craft) { return craft.line.done; }), [false]);
  assert.deepEqual(unticked.materials.map(function rowOf(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "1×"]]);
});

test("a ticked first craft of another profession's recipe stays ticked and gives no skill", function ticksOtherProfessionCraft() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 7, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 20, 30, 40] },
    prices: { [LINEN]: auction(10) }
  });
  const guide = buildGuide("Tailoring", 10, 13, { knownRecipeIds: [1], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  const before = stageRows(saved, null, character)[0].steps[0];
  assert.deepEqual(before.firstCrafts.map(function lineOf(craft) { return [craft.line.items[0].quantity, craft.line.note, craft.line.done]; }), [["3×", "no skill", false]]);
  togglePreps(saved, before.firstCrafts[0].ticks);
  const after = stageRows(saved, null, character)[0];
  assert.deepEqual(after.steps[0].firstCrafts.map(function lineOf(craft) { return [craft.line.note, craft.line.done]; }), [["no skill", true]]);
  assert.deepEqual([after.steps[0].from, after.steps[0].prep], [10, []]);
  assert.deepEqual(after.materials, []);
});

test("parts that give no skill are made in one go at the first step of the stage that needs them", function smeltsInOneGo() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 2]] },
      { id: 7, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] }
    ],
    levels: { 1: [1, 20, 30, 40], 2: [1, 20, 30, 40] },
    prices: { [LINEN]: auction(10) }
  });
  const saved = savedPlan(guideOf({ from: 10, to: 16, steps: [
    guideStep({ recipeId: 1, itemId: 100, from: 10, to: 13, crafts: 3, makes: 1, reagents: [[BOLT, 1]] }),
    guideStep({ recipeId: 2, itemId: 101, from: 13, to: 16, crafts: 3, makes: 1, reagents: [[BOLT, 2]] })
  ] }));
  const steps = stageRows(saved, null, character)[0].steps;
  function firstCrafts(index: number): [string, string, boolean][] {
    return steps[index].firstCrafts.map(function lineOf(craft) { return [craft.line.items[0].quantity, craft.line.note, craft.line.done]; });
  }
  assert.deepEqual([firstCrafts(0), firstCrafts(1)], [[["9×", "no skill", false]], []]);
  togglePreps(saved, steps[0].firstCrafts[0].ticks);
  assert.equal(saved.donePrep?.length, 2, "one tick covers both steps' parts");
  assert.deepEqual(stageRows(saved, null, character)[0].steps[0].firstCrafts.map(function doneOf(craft) { return craft.line.done; }), [true]);
  togglePreps(saved, stageRows(saved, null, character)[0].steps[0].firstCrafts[0].ticks);
  assert.deepEqual(saved.donePrep, []);
  togglePreps(saved, [steps[0].firstCrafts[0].ticks[0]]);
  const madeFirst = stageRows(saved, null, character)[0].steps;
  assert.deepEqual(madeFirst.map(function linesOf(row) { return row.firstCrafts.map(function lineOf(craft) { return [craft.line.items[0].quantity, craft.line.done]; }); }), [[["3×", true]], [["6×", false]]], "parts already made keep their own line");
});

test("a part that gives no skill is never listed before the parts it is made from", function smeltsPartsFirst() {
  const ingot = 3575;
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[ingot, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 2]] },
      { id: 7, profession: "Mining", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] },
      { id: 8, profession: "Mining", itemId: ingot, quantity: 1, reagents: [[BOLT, 1]] }
    ],
    levels: { 1: [1, 30, 40, 50], 2: [1, 30, 40, 50] },
    prices: { [LINEN]: auction(10) },
    inventory: heroHolding({ [BOLT]: 3 }, 0)
  });
  window.FOREVER_CRAFTING_ITEMS[ingot] = { name: "Linen Ingot", quality: "COMMON", icon: 8, vendorPrice: 0 };
  const ingots = guideStep({ recipeId: 1, itemId: 100, from: 10, to: 13, crafts: 3, makes: 1, reagents: [[ingot, 1]] });
  const bolts = guideStep({ recipeId: 2, itemId: 101, from: 13, to: 16, crafts: 3, makes: 1, reagents: [[BOLT, 2]] });
  function firstCrafts(steps: GuideStep[]): string[][] {
    return stageRows(savedPlan(guideOf({ from: 10, to: 19, steps: steps })), null, character)[0].steps.map(function linesOf(row) {
      return row.firstCrafts.map(function lineOf(craft) { return craft.line.items[0].quantity + " " + craft.itemId; });
    });
  }
  const later = Object.assign({}, ingots, { from: 16, to: 19 });
  assert.deepEqual(firstCrafts([ingots, bolts, later]), [["3× " + ingot], ["9× " + BOLT], ["3× " + ingot]], "the bolts of the last step are made at the second");
  assert.deepEqual(firstCrafts([ingots, later, Object.assign({}, later, { from: 19, to: 22 })]), [["3× " + ingot], ["6× " + BOLT, "6× " + ingot], []], "later steps join the line that comes after its parts");
  const both = Object.assign({}, ingots, { reagents: [[ingot, 1], [BOLT, 1]] });
  assert.deepEqual(firstCrafts([both, Object.assign({}, both, { from: 13, to: 16 })]), [["3× " + ingot, "9× " + BOLT], ["3× " + ingot]], "the held bolts make the first ingots, the rest need the bolts of the line below");
});

test("a step whose sure crafts are fewer than its points, because its components may add some, is about that many", function countsUnsureComponentPoints() {
  const character = setUp(boltsForSureShirts(1));
  const guide = buildGuide("Tailoring", 10, 14, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 10, 14, 3]]);
  const row = stageRows(savedPlan(guide), null, character)[0].steps[0];
  assert.deepEqual(row.firstCrafts.map(function noteOf(craft) { return craft.line.note; }), ["may give points"]);
  assert.deepEqual([row.from, row.craftsText, row.craftsHint], [10, "about 3×", "Every craft gives a point and the parts above may give more: this is the average, craft until you reach 14"]);
});

test("makes a component while it still gives points when a later step needs more of it", function makesComponentsEarly() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 3]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
    ],
    levels: { 1: [1, 1, 10, 60], 2: [20, 30, 35, 40], 5: [10, 10, 15, 20] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(50) }
  });
  const guide = buildGuide("Tailoring", 10, 30, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to]; }), [[5, 10, 20], [2, 20, 30]]);
});

test("components made early are kept for the step that needs them, not used up by another recipe on the way", function keepsEarlyComponents() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[WOOL, 1]] },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[BOLT, 3]] },
      { id: 3, profession: "Tailoring", itemId: 102, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }
    ],
    levels: { 1: [1, 30, 30, 30], 2: [30, 50, 55, 60], 3: [20, 30, 30, 30], 5: [10, 10, 15, 20] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(15) }
  });
  const guide = buildGuide("Tailoring", 10, 40, { knownRecipeIds: [1, 2, 3, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(guide.steps.map(function span(step) { return [step.recipeId, step.from, step.to]; }), [[5, 10, 20], [1, 20, 30], [2, 30, 40]]);
});

test("crafts a component it could buy cheaper when the extra skill makes up for it", function craftsComponentForSkill() {
  const character = setUp(Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { prices: { [LINEN]: auction(10), [BOLT]: auction(15) } }));
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 11, 5]]);
  assert.deepEqual(guide.steps[0].craftedForPoints, [BOLT]);
  const saved = savedPlan(guide);
  togglePreps(saved, [stageRows(saved, null, character)[0].steps[0].prep[0].tick]);
  const stages = stageRows(saved, null, character);
  assert.deepEqual(stages[0].steps[0].prep.map(function prepOf(prep) { return [prep.itemId, prep.done]; }), [[BOLT, true]]);
  assert.deepEqual(stages[0].materials, []);
});

test("buys a component whose recipe is learned later than the recipe that needs it", function buysLaterComponent() {
  const character = setUp({
    recipes: SHIRTS_FROM_OWN_BOLTS.recipes,
    levels: { 1: [1, 100, 120, 140], 5: [50, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [BOLT]: auction(100) }
  });
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 1, 5, 4]]);
  assert.equal(guide.total, 400);
  assert.deepEqual(guide.lessons.map(function lessonOf(lesson) { return lesson.recipeId; }), [1]);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.deepEqual(stages[0].steps[0].firstCrafts, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[BOLT, "4×"]]);
});

test("keeps the spare parts of a batch for the next step that needs them, and says what to keep", function keepsSpareParts() {
  const character = setUp({
    recipes: [
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 3, reagents: [[LINEN, 2]] },
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1], [WOOL, 1]] }
    ],
    levels: { 5: [1, 2, 3, 4], 1: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(5) }
  });
  const guide = buildGuide("Tailoring", 71, 79, { knownRecipeIds: [1, 5], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[1, 71, 75, 4], [1, 75, 79, 4]]);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].steps[0].keep, "Keep 2 Bolt of Linen Cloth for Recipe 1 (75 → 79)");
  assert.equal(stages[1].steps[0].uses, "Uses 2× Bolt of Linen Cloth you made earlier");
  assert.deepEqual(stages[1].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "2×"], [WOOL, "4×"]]);
});

test("uses what an earlier step made, and says on that step to keep it", function usesEarlierProducts() {
  const character = setUp({
    recipes: [
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 2], [WOOL, 1]] }
    ],
    levels: { 5: [1, 100, 120, 140], 1: [5, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(5) }
  });
  const guide = buildGuide("Tailoring", 1, 7, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[5, 1, 5, 4], [1, 5, 7, 2]]);
  assert.equal(guide.total, 4 * 20 + 2 * 5);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].steps[0].keep, "Keep 4 for Recipe 1 (5 → 7)");
  assert.equal(stages[0].steps[1].uses, "Uses 4× Bolt of Linen Cloth you made earlier");
  assert.deepEqual(stages[0].taking, []);
  assert.deepEqual(stages[0].materials.map(function row(entry) { return [entry.itemId, entry.quantity]; }), [[LINEN, "8×"], [WOOL, "2×"]]);
});

test("uses what an earlier step made before an alt's stock of the same item", function usesEarlierProductsBeforeAltStock() {
  const character = setUp({
    recipes: [
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 2], [WOOL, 1]] }
    ],
    levels: { 5: [1, 100, 120, 140], 1: [5, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(5) }
  });
  const guide = buildGuide("Tailoring", 1, 7, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[5, 1, 5, 4], [1, 5, 7, 2]]);
  state.inventory = alt({ [BOLT]: 4 });
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].steps[0].keep, "Keep 4 for Recipe 1 (5 → 7)");
  assert.equal(stages[0].steps[1].uses, "Uses 4× Bolt of Linen Cloth you made earlier");
  assert.deepEqual(stages[0].taking, []);
});

test("what to keep for one recipe split over steps in a row is said once, for the whole range", function keepsForOneRange() {
  const character = setUp({
    recipes: [
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] },
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 2], [WOOL, 1]] }
    ],
    levels: { 5: [1, 100, 120, 140], 1: [5, 100, 120, 140] },
    prices: { [LINEN]: auction(10), [WOOL]: auction(5) }
  });
  const guide = buildGuide("Tailoring", 1, 7, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const whole = guide.steps[1];
  guide.steps = [guide.steps[0], Object.assign({}, whole, { to: 6, crafts: 1, cost: whole.cost / 2 }), Object.assign({}, whole, { from: 6, crafts: 1, cost: whole.cost / 2 })];
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].steps[0].keep, "Keep 4 for Recipe 1 (5 → 7)");
});

test("leaves out recipes with a cooldown", function leavesOutCooldowns() {
  setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], cooldown: 3600 },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(1), [WOOL]: auction(50) }
  });
  const guide = buildGuide("Tailoring", 1, 4, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  assert.deepEqual(stepsOf(guide), [[2, 1, 4, 3]]);
});

test("uses recipes with a cooldown when asked to, and says how long the step takes", function usesCooldownsWhenAsked() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]], cooldown: 3600 },
      { id: 2, profession: "Tailoring", itemId: 101, quantity: 1, reagents: [[WOOL, 1]] }
    ],
    levels: { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140] },
    prices: { [LINEN]: auction(1), [WOOL]: auction(50) }
  });
  const guide = buildGuide("Tailoring", 1, 4, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, planSupply({ usesCooldowns: true }));
  assert.deepEqual(stepsOf(guide), [[1, 1, 4, 3]]);
  const stages = stageRows(savedPlan(guide), null, character);
  assert.equal(stages[0].steps[0].cooldown, "Cooldowns: 3 crafts here have one, about 2 hours of waiting in all");
  const single = Object.assign({}, guide, { to: 2, steps: [Object.assign({}, guide.steps[0], { to: 2, crafts: 1 })] });
  assert.equal(stageRows(savedPlan(single), null, character)[0].steps[0].cooldown, "", "one craft never waits for a cooldown");
});

test("a rank's buy list can be copied for TSM, Auctionator or as text, without what's ticked", function exportsBuyList() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 80, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const stages = stageRows(savedPlan(guide, { boughtMaterials: ["Apprentice:" + LINEN] }), null, character);
  assert.equal(stages[0].hasToBuy, false);
  assert.equal(stages[1].exportName, "Tailoring Journeyman");
  assert.deepEqual(stages[1].toBuy, [{ itemId: LINEN, quantity: 5, fromVendor: false }]);
  const lines = stages[1].toBuy.concat([{ itemId: WOOL, quantity: 2, fromVendor: false }, { itemId: BOLT, quantity: 1, fromVendor: true }]);
  assert.equal(exportText("tsm", "Tailoring Journeyman", lines), "i:2589/x5;i:2592/x2");
  assert.equal(exportText("auctionator", "Tailoring Journeyman", lines), "Tailoring Journeyman^\"Linen Cloth\";;;;;;;;;;;#;;5^\"Wool Cloth\";;;;;;;;;;;#;;2");
  assert.equal(exportText("text", "Tailoring Journeyman", lines), "5x Linen Cloth\n2x Wool Cloth\n1x Bolt of Linen Cloth");
});

function nobodyElse(): string | null {
  return null;
}

function heroContext(): CrafterContext {
  return { name: "Test Hero", skill: null, trainedTo: 0, knownRecipeIds: [], canCraft: ANYONE, crafterElsewhere: nobodyElse, ignoredCharacters: [] };
}

function prepOf(part: PrepPart): (number | boolean)[] {
  return [part.itemId, part.count, part.from, part.to, part.ticked];
}

function materialOf(material: MaterialNode): (number | boolean)[] {
  return [material.node.itemId, material.node.quantity, material.madeAbove];
}

test("plans the steps left: a component crafted for skill gets its own skill range before its step", function plansComponentRange() {
  setUp(SHIRTS_FROM_OWN_BOLTS);
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const steps = planSteps(savedPlan(guide), heroContext(), currentSupply()).steps;
  assert.deepEqual(steps.map(function stepOf(planned) { return [planned.index, planned.from, planned.done, planned.prep.map(prepOf)]; }), [[0, 6, false, [[BOLT, 5, 1, 6, false]]]]);
  assert.deepEqual(stepMaterials(steps[0]).map(materialOf), [[BOLT, 5, true]]);
  assert.deepEqual(prepMaterials(steps[0], BOLT).map(materialOf), [[LINEN, 10, false]]);
});

test("a ticked component is stock for its own step, so it is neither crafted nor bought again", function usesTickedComponentAsStock() {
  setUp(SHIRTS_FROM_OWN_BOLTS);
  const guide = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5 }] });
  const steps = planSteps(saved, heroContext(), currentSupply()).steps;
  assert.deepEqual(steps[0].prep.map(prepOf), [[BOLT, 5, 1, 6, true]]);
  const bolt = stepMaterials(steps[0])[0];
  assert.deepEqual(materialOf(bolt), [BOLT, 5, true]);
  assert.equal(bolt.node.craftCount, 0);
  assert.equal(madeAboveCount(bolt.node), 5);
  assert.deepEqual(prepMaterials(steps[0], BOLT), []);
});

test("steps of one recipe in a row merge into one, keeping each step's notes apart and its materials together", function mergesSameRecipeSteps() {
  setUp(LINEN_FROM_70_TO_80);
  const guide = buildGuide("Tailoring", 70, 75, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const whole = guide.steps[0];
  guide.steps = [Object.assign({}, whole, { to: 72, crafts: 2, cost: 20 }), Object.assign({}, whole, { from: 72, crafts: 3, cost: 30 })];
  const merged = mergeSameCraftSteps(planSteps(savedPlan(guide), heroContext(), currentSupply()).steps);
  assert.deepEqual(merged.map(function stepOf(planned) { return [planned.indexes, planned.step.from, planned.step.to, planned.step.crafts, planned.parts.length, planned.plans.length]; }), [[[0, 1], 70, 75, 5, 2, 2]]);
  assert.deepEqual(stepMaterials(merged[0]).map(materialOf), [[LINEN, 5, false]]);
});

function linenFrom100To115(levels: RecipeLevels, crafts: number): SavedGuide {
  window.FOREVER_RECIPE_LEVELS = { 1: levels };
  const step = guideStep({ recipeId: 1, itemId: 100, from: 100, to: 115, crafts: crafts, cost: crafts * 10, color: "yellow", reagents: [[LINEN, 1]], makes: 1 });
  return savedPlan(guideOf({ from: 100, to: 115, steps: [step] }));
}

function heroAt(skill: number): CrafterContext {
  return Object.assign(heroContext(), { skill: skill });
}

function partOf(planned: PlannedStep): (number | boolean)[] {
  return [planned.from, planned.step.from, planned.step.to, planned.step.crafts, planned.done];
}

test("a step you're part-way through plans only the crafts left from your skill, by the chance at each point left", function plansRestOfStep() {
  setUp(LINEN_FROM_70_TO_80);
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  const partway = planSteps(saved, heroAt(108), currentSupply()).steps[0];
  assert.deepEqual(partOf(partway), [108, 108, 115, 10, false]);
  assert.deepEqual(stepMaterials(partway).map(materialOf), [[LINEN, 10, false]]);
  assert.deepEqual(partOf(planSteps(saved, heroAt(100), currentSupply()).steps[0]), [100, 100, 115, 19, false]);
  assert.equal(saved.guide.steps[0].crafts, 19);
});

test("an orange step part-way through has one craft left for each point left", function plansRestOfOrangeStep() {
  setUp(LINEN_FROM_70_TO_80);
  const saved = linenFrom100To115([1, 200, 220, 240], 15);
  assert.deepEqual(partOf(planSteps(saved, heroAt(108), currentSupply()).steps[0]), [108, 108, 115, 7, false]);
});

test("a step part-way through buys only what's left but keeps its whole cost in the totals, as a finished step does", function keepsWholeStepCost() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  assert.deepEqual(stageRows(saved, 108, character)[0].toBuy, [{ itemId: LINEN, quantity: 10, fromVendor: false }]);
  assert.equal(planTotals(saved, 100, character).total, 19 * 10);
  assert.equal(planTotals(saved, 108, character).total, 19 * 10);
});

function costlyLinenFrom100To115(): SavedGuide {
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  saved.guide.steps[0].unitCost = 20000;
  return saved;
}

function linenBought(plans: PlannedStep["plans"]): number {
  let bought = 0;
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (node.itemId === LINEN) {
        bought += node.buyQuantity;
      }
    }
  }
  return bought;
}

test("a costly step not started yet buys for the crafts you'd need 3 times in 4 first, and the rest after a /reload", function buysCostlyStepInBatches() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const saved = costlyLinenFrom100To115();
  const planned = planSteps(saved, heroAt(100), currentSupply()).steps[0];
  assert.deepEqual([planned.step.crafts, planned.firstBatch, linenBought(planned.plans), linenBought(planned.laterPlans)], [19, 17, 17, 2]);
  assert.deepEqual(stepMaterials(planned).map(materialOf), [[LINEN, 17, false]]);
  const stage = stageRows(saved, 100, character)[0];
  assert.deepEqual(stage.toBuy, [{ itemId: LINEN, quantity: 17, fromVendor: false }]);
  assert.equal(stage.materials[0].moreLater, true);
  assert.equal(stage.steps[0].firstBatch, "17 first");
  assert.equal(stage.stillToBuy, 19 * 10);
  assert.equal(planTotals(saved, 100, character).total, 19 * 10);
});

test("the first batch's hover says how many crafts to buy for, also when it is one", function saysFirstBatch() {
  const character = setUp(LINEN_FROM_70_TO_80);
  assert.equal(stageRows(costlyLinenFrom100To115(), 100, character)[0].steps[0].firstBatchHint, "Buy for 17 crafts first. When they're used up, /reload: the plan then shows what's left to buy");
  const onePoint = guideStep({ recipeId: 1, itemId: 100, from: 108, to: 109, crafts: 2, unitCost: 50000, cost: 100000, color: "yellow", reagents: [[LINEN, 1]], makes: 1 });
  const step = stageRows(savedPlan(guideOf({ from: 108, to: 109, steps: [onePoint] })), 108, character)[0].steps[0];
  assert.deepEqual([step.firstBatch, step.firstBatchHint], ["1 first", "Buy for 1 craft first. When it's used up, /reload: the plan then shows what's left to buy"]);
});

test("a pattern only the later batch's crafts need still counts in what's still to buy", function countsLaterBatchPattern() {
  const character = setUp({
    recipes: [
      { id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[BOLT, 1]] },
      { id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]], teachingItemId: PATTERN }
    ],
    levels: {},
    prices: { [LINEN]: auction(10), [BOLT]: auction(100), [PATTERN]: auction(500) },
    inventory: heroHolding({ [BOLT]: 17 }, 1000)
  });
  const saved = costlyLinenFrom100To115();
  window.FOREVER_RECIPE_LEVELS = { 1: [1, 100, 120, 140], 5: [1, 10, 20, 30] };
  saved.guide.steps[0].reagents = [[BOLT, 1]];
  saved.guide.lessons = [{ recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: PATTERN, cost: 500 }];
  const planned = planSteps(saved, heroAt(100), planSupply(saved.guide)).steps[0];
  assert.deepEqual([planned.firstBatch, linenBought(planned.plans), linenBought(planned.laterPlans)], [17, 0, 2]);
  assert.equal(costStillToBuy(stageRows(saved, 100, character)), 2 * 10 + 500);
});

test("a costly step your characters hold the materials for is planned whole: only buying comes in batches", function heldStockNeedsNoBatch() {
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { inventory: heroHolding({ [LINEN]: 25 }, 1000) }));
  const whole = planSteps(costlyLinenFrom100To115(), heroAt(100), planSupply({})).steps[0];
  assert.deepEqual([whole.firstBatch, linenBought(whole.plans), whole.laterPlans.length], [null, 0, 0]);
  assert.deepEqual(stepMaterials(whole).map(materialOf), [[LINEN, 19, false]]);
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { inventory: heroHolding({ [LINEN]: 18 }, 1000) }));
  const partly = planSteps(costlyLinenFrom100To115(), heroAt(100), planSupply({})).steps[0];
  assert.deepEqual([partly.firstBatch, linenBought(partly.plans), linenBought(partly.laterPlans)], [17, 0, 1]);
});

function twoCostlySteps(first: Partial<GuideStep>, second: Partial<GuideStep>): SavedGuide {
  window.FOREVER_RECIPE_LEVELS = { 1: [1, 100, 120, 140], 2: [1, 100, 120, 140], 5: [1, 10, 20, 30] };
  const steps = [
    guideStep(Object.assign({ recipeId: 1, itemId: 100, from: 100, to: 115, crafts: 19, unitCost: 20000, cost: 190, color: "yellow", reagents: [[LINEN, 1]], makes: 1 }, first)),
    guideStep(Object.assign({ recipeId: 2, itemId: 101, from: 115, to: 125, crafts: 20, unitCost: 20000, cost: 200, color: "yellow", reagents: [[LINEN, 1]], makes: 1 }, second))
  ];
  return savedPlan(guideOf({ from: 100, to: 125, steps: steps }));
}

test("once a list with several steps bought in two batches is bought, a /reload asks for nothing more", function buysEveryFirstBatchOnce() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const saved = twoCostlySteps({}, {});
  const first = stageRows(saved, 100, character)[0];
  assert.deepEqual(first.steps.map(function batchOf(row) { return row.firstBatch; }), ["17 first", "17 first"]);
  assert.deepEqual(first.toBuy, [{ itemId: LINEN, quantity: 34, fromVendor: false }]);
  state.inventory = heroHolding({ [LINEN]: 34 }, 1000);
  const bought = stageRows(saved, 100, character)[0];
  assert.deepEqual(bought.steps.map(function batchOf(row) { return row.firstBatch; }), ["17 first", "17 first"]);
  assert.deepEqual([bought.toBuy, bought.stillToBuy], [[], 5 * 10]);
});

test("a step uses what both batches of an earlier step make", function usesBothBatchesOfEarlierStep() {
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { prices: { [LINEN]: auction(10), 100: auction(50) } }));
  const steps = planSteps(twoCostlySteps({}, { crafts: 19, unitCost: 0, reagents: [[100, 1]] }), heroAt(100), planSupply({})).steps;
  assert.deepEqual([steps[0].firstBatch, steps[0].parts[0].kept.map(function countOf(entry) { return entry.count; }), steps[1].parts[0].used], [17, [19], [{ itemId: 100, count: 19 }]]);
});

test("a step's later batch never counts on what a later step makes", function laterBatchBuysBeforeLaterStep() {
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { prices: { [LINEN]: auction(10), [BOLT]: auction(15) } }));
  const steps = planSteps(twoCostlySteps({ reagents: [[BOLT, 1]] }, { recipeId: 5, itemId: BOLT, unitCost: 0 }), heroAt(100), planSupply({})).steps;
  assert.deepEqual([steps[0].firstBatch, steps[0].laterPlans[0].root.buyQuantity, steps[0].parts[0].used, steps[1].parts[0].kept], [17, 2, [], []]);
});

test("first crafts ticked for a whole step cover its later batch too", function tickedPartsCoverLaterBatch() {
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { recipes: LINEN_FROM_70_TO_80.recipes.concat([{ id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 1]] }]) }));
  const saved = twoCostlySteps({ reagents: [[BOLT, 1]] }, {});
  saved.donePrep = [{ step: 0, itemId: BOLT, recipeId: 5, count: 19, at: 2000 }];
  const context = Object.assign(heroAt(100), { inventoryAt: 1000 });
  const step = planSteps(saved, context, planSupply({})).steps[0];
  assert.deepEqual([step.firstBatch, linenBought(step.plans), step.laterPlans], [null, 0, []]);
  saved.donePrep[0].count = 18;
  const short = planSteps(saved, context, planSupply({})).steps[0];
  assert.deepEqual([short.firstBatch, linenBought(short.plans), linenBought(short.laterPlans)], [17, 0, 1], "the later batch only gets what the first one leaves");
});

test("a costly step part-way through buys all it still needs at once", function buysRestAtOnce() {
  const character = setUp(LINEN_FROM_70_TO_80);
  const saved = costlyLinenFrom100To115();
  const planned = planSteps(saved, heroAt(108), currentSupply()).steps[0];
  assert.deepEqual([planned.firstBatch, linenBought(planned.plans), planned.laterPlans.length], [null, 10, 0]);
  const stage = stageRows(saved, 108, character)[0];
  assert.deepEqual(stage.toBuy, [{ itemId: LINEN, quantity: 10, fromVendor: false }]);
  assert.deepEqual([stage.materials[0].moreLater, stage.steps[0].firstBatch], [false, ""]);
});

function heroSavedWithMail(writtenAt: number, mailReadAt: number): Inventory {
  return inventoryOf([inventoryCharacter("Test Hero", { writtenAt: writtenAt, mailReadAt: mailReadAt })]);
}

test("an auction house buy ticked before a save that also read the mailbox no longer counts, so the rest to buy after a /reload shows unticked", function endsOldBuyTicks() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { inventory: heroSavedWithMail(1000, 2000) }));
  const saved = costlyLinenFrom100To115();
  saved.boughtMaterials = ["Journeyman:" + LINEN];
  saved.boughtAt = { ["Journeyman:" + LINEN]: 500 };
  assert.equal(stageRows(saved, 108, character)[0].materials[0].bought, false);
  saved.boughtAt = { ["Journeyman:" + LINEN]: 2000 };
  assert.equal(stageRows(saved, 108, character)[0].materials[0].bought, true);
});

test("an auction house buy stays ticked after a /reload until the mailbox it arrives in is opened", function keepsTickUntilMailRead() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { inventory: heroSavedWithMail(3000, 1000) }));
  const saved = costlyLinenFrom100To115();
  saved.boughtMaterials = ["Journeyman:" + LINEN];
  saved.boughtAt = { ["Journeyman:" + LINEN]: 2000 };
  assert.equal(stageRows(saved, 108, character)[0].materials[0].bought, true);
});

test("a cheap step not started yet buys all it needs at once", function buysCheapStepAtOnce() {
  setUp(LINEN_FROM_70_TO_80);
  const planned = planSteps(linenFrom100To115([1, 100, 120, 140], 19), heroAt(100), currentSupply()).steps[0];
  assert.deepEqual([planned.firstBatch, linenBought(planned.plans)], [null, 19]);
});

const BOLTS_CHEAPER_TO_BUY: ProfessionData = Object.assign({}, SHIRTS_FROM_OWN_BOLTS, { prices: { [LINEN]: auction(10), [BOLT]: auction(15) } });

function shirtsLeftAt(skill: number, bolts: number, fields?: Partial<SavedGuide>): unknown[] {
  const character = setUp(BOLTS_CHEAPER_TO_BUY);
  const saved = savedPlan(buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()), fields);
  assert.deepEqual(stepsOf(saved.guide), [[1, 1, 11, 5]]);
  assert.deepEqual(saved.guide.steps[0].craftedForPoints, [BOLT]);
  state.inventory = heroHolding({ [BOLT]: bolts }, 1000);
  const planned = planSteps(saved, heroAt(skill), planSupply({})).steps[0];
  return [planned.step.from, planned.step.crafts, planned.prep.map(prepOf), stageRows(saved, skill, character)[0].toBuy];
}

test("a step whose parts give points takes the parts already made from your bags after a /reload, and asks for nothing twice", function usesPartsMadeForPoints() {
  assert.deepEqual(shirtsLeftAt(6, 5), [6, 5, [], []]);
});

test("a step whose parts give points asks only for the crafts its own recipe still needs once those have begun", function plansRestOfPartsStep() {
  assert.deepEqual(shirtsLeftAt(8, 3), [8, 3, [], []]);
});

test("a step whose parts give points still crafts the parts you haven't made yet, though buying them is cheaper", function craftsRestOfParts() {
  assert.deepEqual(shirtsLeftAt(3, 2), [3, 5, [[BOLT, 3, 3, 6, false]], [{ itemId: LINEN, quantity: 6, fromVendor: false }]]);
});

test("a step whose parts give points leaves the same part bought for a later step in your bags, and crafts its own whatever you picked for the item", function leavesPartsBoughtForLater() {
  const character = setUp(BOLTS_CHEAPER_TO_BUY);
  const shirts = guideStep({ recipeId: 1, itemId: 100, from: 1, to: 11, crafts: 5, reagents: [[BOLT, 1]], craftedForPoints: [BOLT] });
  const lessons = [{ recipeId: 5, itemId: BOLT, learnAt: 1, teachingItemId: null, cost: 0 }];
  const saved = savedPlan(guideOf({ from: 1, to: 16, lessons: lessons, steps: [shirts, Object.assign({}, shirts, { from: 11, to: 16, craftedForPoints: [] })] }));
  state.inventory = heroHolding({ [BOLT]: 2 + 5 }, 1000);
  function toBuy(): number[][] {
    return stageRows(saved, 3, character)[0].toBuy.map(function lineOf(line) { return [line.itemId, line.quantity]; });
  }
  assert.deepEqual(toBuy(), [[LINEN, 3 * 2]]);
  saved.materialChoices = { [BOLT]: "ah" };
  assert.deepEqual(toBuy(), [[LINEN, 3 * 2]]);
});

test("a step whose parts give points takes parts ticked before the save from your bags, however few points they gave", function takesTickedPartsFromBags() {
  const [, , , toBuy] = shirtsLeftAt(3, 5, { donePrep: [{ step: 0, itemId: BOLT, recipeId: 5, count: 5, at: 500 }] });
  assert.deepEqual(toBuy, []);
});

test("the rest of a step whose parts give points never costs more than the whole step, though its own recipe alone would take more crafts", function capsPartsStepCost() {
  setUp(BOLTS_CHEAPER_TO_BUY);
  const step = buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()).steps[0];
  assert.deepEqual([partLeft(step, 3, 0, currentSupply()).cost, partLeft(step, 6, 0, currentSupply()).cost], [step.cost, step.cost]);
  assert.equal(partLeft(step, 8, 0, currentSupply()).cost, step.cost * 3 / 5);
});

test("the crafts done of a step whose parts give points keep the price of crafting those parts", function pricesPartsMadeForPoints() {
  const character = setUp(BOLTS_CHEAPER_TO_BUY);
  const saved = savedPlan(buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  state.inventory = heroHolding({ [BOLT]: 3 }, 1000);
  assert.equal(planTotals(saved, 8, character).total, 2 * 20 + 3 * heldValueOf(BOLT, planSupply({})));
});

test("a step part-way through shows components ticked before the save as made, without points: your skill already has them", function keepsOldPrepTicksWithoutPoints() {
  setUp(Object.assign({}, LINEN_FROM_70_TO_80, { recipes: LINEN_FROM_70_TO_80.recipes.concat([{ id: 5, profession: "Tailoring", itemId: BOLT, quantity: 1, reagents: [[LINEN, 2]] }]) }));
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  window.FOREVER_RECIPE_LEVELS[5] = [1, 200, 220, 240];
  saved.donePrep = [{ step: 0, itemId: BOLT, recipeId: 5, count: 2, at: 500 }, { step: 0, itemId: BOLT, recipeId: 5, count: 1, at: 2000 }];
  const step = planSteps(saved, Object.assign(heroAt(108), { inventoryAt: 1000 }), currentSupply()).steps[0];
  assert.deepEqual(step.prep.map(prepOf), [[BOLT, 1, 108, 109, true]]);
  assert.deepEqual(step.firstCrafts.map(function craftOf(craft) { return [craft.crafts, craft.mayGivePoints, craft.ticked]; }), [[2, false, true]]);
  assert.equal(step.from, 109);
});

test("a step part-way through with a material nobody prices still shows the whole step's saved cost", function fallsBackToWholeCost() {
  const character = setUp(Object.assign({}, LINEN_FROM_70_TO_80, { prices: {} }));
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  assert.equal(stageRows(saved, 108, character)[0].steps[0].step.cost, 19 * 10);
  assert.equal(planTotals(saved, 108, character).total, 19 * 10);
});

test("a step part-way through says to keep what later steps need, counting what it made before the save", function keepsMadeBeforeSave() {
  setUp(Object.assign({}, BOLTS_THEN_SHIRTS_WITH_LINEN, { inventory: heroHolding({ [LINEN]: 20, [BOLT]: 5 }, 1000) }));
  const steps = planSteps(savedPlan(BOLTS_THEN_LINEN_SHIRTS), heroAt(6), planSupply({})).steps;
  assert.deepEqual([steps[0].step.crafts, steps[0].parts[0].kept.map(function countOf(entry) { return entry.count; })], [4, [5]]);
});

test("the new-plan hint counts a step part-way through by the same crafts left", function hintCountsRestOfStep() {
  setUp(LINEN_FROM_70_TO_80);
  const saved = linenFrom100To115([1, 100, 120, 140], 19);
  assert.equal(remainingNetCost(saved, heroAt(108), currentSupply(), 108), 10 * 10);
});

test("a pattern whose steps are all behind you counts neither in Still to buy nor in the new-plan hint", function passedPatternCostsNothing() {
  const character = setUp(WOOL_FROM_PATTERN);
  const saved = savedPlan(buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  assert.equal(stageRows(saved, 1, character)[0].stillToBuy, 10 * 10 + 500);
  assert.equal(remainingNetCost(saved, heroAt(1), currentSupply(), 1), 10 * 10 + 500);
  assert.equal(stageRows(saved, 11, character)[0].stillToBuy, 0);
  assert.equal(remainingNetCost(saved, heroAt(11), currentSupply(), 11), 0);
});

test("the new-plan hint counts a step whose parts give points by the same crafts left, the parts in your bags first", function hintCountsRestOfPartsStep() {
  setUp(SHIRTS_FROM_OWN_BOLTS);
  const saved = savedPlan(buildGuide("Tailoring", 1, 11, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply()));
  assert.equal(remainingNetCost(saved, heroAt(8), planSupply({}), 8), 3 * 2 * 10);
  state.inventory = heroHolding({ [BOLT]: 2 }, 1000);
  assert.equal(remainingNetCost(saved, heroAt(8), planSupply({}), 8), 2 * 10);
});

test("a step ticked after a save made part-way through it says to keep what it made before that save too", function keepsMadeBeforeSaveWhenTicked() {
  setUp(Object.assign({}, BOLTS_THEN_SHIRTS_WITH_LINEN, { inventory: heroHolding({ [LINEN]: 20, [BOLT]: 5 }, 1000) }));
  const saved = savedPlan(BOLTS_THEN_LINEN_SHIRTS, { doneSteps: [0], doneStepsAt: { 0: 2000 } });
  const steps = planSteps(saved, Object.assign(heroAt(6), { inventoryAt: 1000 }), planSupply(saved.guide)).steps;
  assert.deepEqual(steps[0].parts[0].kept.map(function countOf(entry) { return entry.count; }), [5]);
});

test("a row made of several steps says once how many to keep for each later step, uses and cooldowns added up", function combinesStepParts() {
  const mystic = guideStep({ recipeId: 9, itemId: 900, from: 196, to: 219 });
  const later = guideStep({ recipeId: 10, itemId: 901, from: 219, to: 225 });
  const parts: StepPart[] = [
    { kept: [{ step: mystic, count: 1, spareItemId: null }], used: [{ itemId: 5, count: 2 }], cooldowns: { crafts: 1, waiting: 10, longest: 10 } },
    { kept: [{ step: mystic, count: 18, spareItemId: null }, { step: later, count: 2, spareItemId: null }, { step: mystic, count: 1, spareItemId: 7 }], used: [{ itemId: 5, count: 3 }], cooldowns: { crafts: 2, waiting: 20, longest: 10 } }
  ];
  const combined = combinedPart(parts);
  assert.deepEqual(combined.kept.map(function keptOf(entry) { return [entry.step.recipeId, entry.count, entry.spareItemId]; }), [[9, 19, null], [10, 2, null], [9, 1, 7]]);
  assert.deepEqual(combined.used, [{ itemId: 5, count: 5 }]);
  assert.deepEqual(combined.cooldowns, { crafts: 3, waiting: 30, longest: 10 });
  assert.equal(parts[0].kept[0].count, 1);
});

test("postage is 30 copper a stack, a mail holds 12 stacks, and unpaid postage counts as still to buy", function countsPostage() {
  const character = setUp(SHIRTS_FROM_BOLTS);
  addMiner("Horde");
  const guide = buildGuide("Tailoring", 1, 5, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
  const saved = savedPlan(guide);
  const stage = stageRows(saved, null, character)[0];
  const mail = stage.groups[0].lines[2];
  assert.deepEqual([mail.label, mail.cost, mail.postage], ["Mail to Test Hero (your crafter)", 30, 30]);
  assert.equal(stage.stillToBuy, 8 * 10 + 30);
  assert.equal(groupSummary(stage.groups[0]).cost, 8 * 10 + 30);
  toggleTask(saved, mail.key, false);
  assert.equal(stageRows(saved, null, character)[0].stillToBuy, 8 * 10);
  assert.deepEqual(mailPostage(new Map([[String(LINEN), { count: 250, parts: {} }]])), { stacks: 13, mails: 2, cost: 390 });
});
