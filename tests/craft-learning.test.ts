import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { sourceCost } from "../web/src/source-costs.ts";
import { hasKnownSource, obtainableSources } from "../web/src/sources.ts";
import { state } from "../web/src/state.ts";
import { reachProblem } from "../web/src/upgrades.ts";
import { describeSource, patternReputationText, reachNote, rowPrices } from "../web/src/ui/upgrade-card.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";
import type { Character, CraftSource, Item, ItemSource, QuestieQuest, Snapshot } from "../web/src/types.ts";

const PATTERN = 9001;
const RECIPE = 3002;

function patternRecipe(): Recipe {
  return { id: RECIPE, profession: "Leatherworking", itemId: null, quantity: 1, reagents: [], teachingItemId: PATTERN };
}

function leatherCraft(): CraftSource {
  return { type: "craft", profession: "Leatherworking", recipeId: RECIPE, reagents: [] };
}

function tradeBoots(binding: string): Item {
  return sampleItem({ id: 700, name: "Trade Boots", slot: "FEET", binding: binding, sources: [leatherCraft()] });
}

function setUpPattern(boots: Item): { character: Character; snapshot: Snapshot } {
  const { character, snapshot } = resetPlanner([boots]);
  useRecipes([patternRecipe()]);
  window.FOREVER_CRAFTING_ITEMS = { [PATTERN]: { name: "Pattern: Trade Boots", quality: "UNCOMMON", icon: null, vendorPrice: 2000 } };
  window.FOREVER_FAVOR_ITEMS = {};
  window.FOREVER_REPUTATIONS = { "Durotar Supply and Logistics": { id: 2587, side: "HORDE" } };
  snapshot.faction = "Horde";
  state.tsm = tsmPrices({});
  return { character: character, snapshot: snapshot };
}

function isCraft(source: ItemSource): boolean {
  return source.type === "craft";
}

function craftOf(boots: Item, snapshot: Snapshot, character: Character): CraftSource | null {
  const craft = obtainableSources(boots, snapshot, character, state).find(isCraft);
  if (craft === undefined) {
    return null;
  }
  return craft as CraftSource;
}

function patternQuest(fields: Partial<QuestieQuest>): QuestieQuest {
  return Object.assign({ id: 2860, name: "Master of the Wild Leather", questLevel: 55, requiredLevel: 45, zone: "Feralas", faction: "HORDE", classes: 0, races: 0, exclusiveTo: [], requiredSkill: { profession: "Leatherworking", level: 225 }, requiredReputation: null }, fields);
}

function wayOf(craft: CraftSource | null): string | null {
  if (craft === null || craft.learning === undefined) {
    return null;
  }
  return craft.learning.way;
}

function withLeatherworking(snapshot: Snapshot, recipeIds: number[]): void {
  snapshot.professions = [{ name: "Leatherworking", skillPoints: 150, recipeIds: recipeIds }];
  forgetAllEntries();
}

test("a craft counts only when its pattern can be had, so a tradable item whose pattern is a rare drop needs a listing to be suggested", function unlearnableCraft() {
  const boots = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(boots);
  assert.equal(craftOf(boots, snapshot, character), null);
  assert.equal(hasKnownSource(boots, snapshot, character, state), false);
  state.tsm = tsmPrices({ prices: { [PATTERN]: auction(5000) } });
  assert.equal(craftOf(boots, snapshot, character), null, "a pattern with a market value but no listing can't be bought now");
  state.tsm = tsmPrices({ prices: { [PATTERN]: listed(5000) } });
  const craft = craftOf(boots, snapshot, character);
  assert.equal(wayOf(craft), "auction");
  assert.equal(sourceCost(craft as CraftSource, snapshot, state), 5000, "the pattern's price is part of what the craft costs");
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking, pattern on the auction house");
});

test("a pattern a vendor sells for gold makes its craft count, priced with the pattern, but a trade-camp vendor's doesn't", function vendorPattern() {
  const boots = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(boots);
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 248201, npc: "Pawani", friendlyTo: "H" }]) } });
  assert.equal(craftOf(boots, snapshot, character), null);
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 5, npc: "Supplier", friendlyTo: "AH" }]) } });
  const craft = craftOf(boots, snapshot, character);
  assert.equal(wayOf(craft), "vendor");
  assert.equal(sourceCost(craft as CraftSource, snapshot, state), 2000);
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking, pattern from a vendor");
  assert.deepEqual(rowPrices(boots, craft, snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: 2000, note: "", title: "What its materials cost, plus learning the recipe" }]);
});

test("a pattern a reputation vendor sells counts only within one standing of what it needs", function reputationVendorPattern() {
  const boots = tradeBoots("ON_ACQUIRE");
  const { character, snapshot } = setUpPattern(boots);
  withLeatherworking(snapshot, []);
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "vendor", npcId: 5, npc: "Quartermaster", friendlyTo: "AH" }]) } });
  window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: {}, patterns: { [PATTERN]: [576, 5] } };
  window.FOREVER_REPUTATIONS = Object.assign({}, window.FOREVER_REPUTATIONS, { "Timbermaw Hold": { id: 576, side: null } });
  try {
    forgetAllEntries();
    assert.equal(craftOf(boots, snapshot, character), null);
    assert.deepEqual(reachProblem(boots, snapshot, character, state), { kind: "source-reputation", factionId: 576, tier: 5 });
    state.tsm = tsmPrices({ prices: { [PATTERN]: listed(3000) } });
    assert.equal(wayOf(craftOf(boots, snapshot, character)), "auction", "a pattern listed on the auction house still counts");
    state.tsm = tsmPrices({});
    snapshot.reputations = { 576: 4 };
    forgetAllEntries();
    assert.equal(wayOf(craftOf(boots, snapshot, character)), "vendor");
    assert.equal(patternReputationText(craftOf(boots, snapshot, character), snapshot), "Pattern: Requires Timbermaw Hold - Honored (you're Friendly)");
  } finally {
    window.FOREVER_VENDOR_REPUTATIONS = undefined;
    forgetAllEntries();
  }
});

test("a pattern the trade camp sells for Merchant's Favor makes its craft count, and the row says how much Favor", function favorPattern() {
  const boots = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(boots);
  assert.equal(craftOf(boots, snapshot, character), null);
  window.FOREVER_FAVOR_ITEMS = { [PATTERN]: { favor: 90 } };
  const craft = craftOf(boots, snapshot, character);
  assert.equal(wayOf(craft), "favor");
  assert.equal(sourceCost(craft as CraftSource, snapshot, state), 0, "Favor costs no gold");
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking, pattern for 90 Merchant's Favor");
  assert.deepEqual(rowPrices(boots, craft, snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: 0, note: "+ 90 Favor", title: "What its materials cost" }]);
  assert.equal(patternReputationText(craftOf(boots, snapshot, character), snapshot), "");
});

test("a Favor pattern that needs Honored counts within one standing and says so; further away, a pick of its craft says what it needs", function favorPatternStanding() {
  const boots = tradeBoots("ON_ACQUIRE");
  const { character, snapshot } = setUpPattern(boots);
  window.FOREVER_FAVOR_ITEMS = { [PATTERN]: { favor: 90, tier: 5 } };
  withLeatherworking(snapshot, []);
  assert.equal(craftOf(boots, snapshot, character), null);
  const problem = reachProblem(boots, snapshot, character, state);
  assert.deepEqual(problem, { kind: "source-reputation", factionId: 2587, tier: 5 });
  assert.equal(reachNote(problem, boots, snapshot), "Requires Durotar Supply and Logistics - Honored (you're Neutral)");
  snapshot.reputations = { 2587: 4 };
  forgetAllEntries();
  assert.equal(wayOf(craftOf(boots, snapshot, character)), "favor");
  assert.equal(patternReputationText(craftOf(boots, snapshot, character), snapshot), "Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
  snapshot.reputations = { 2587: 5 };
  forgetAllEntries();
  assert.equal(patternReputationText(craftOf(boots, snapshot, character), snapshot), "");
});

test("an Alliance character's Favor pattern needs its standing with the Alliance's trade camp", function allianceFavorPattern() {
  const boots = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(boots);
  window.FOREVER_FAVOR_ITEMS = { [PATTERN]: { favor: 90, tier: 5 } };
  snapshot.factionType = "ALLIANCE";
  snapshot.reputations = { 2587: 5 };
  forgetAllEntries();
  assert.equal(craftOf(boots, snapshot, character), null);
  snapshot.reputations = { 2586: 4 };
  forgetAllEntries();
  assert.equal(wayOf(craftOf(boots, snapshot, character)), "favor");
});

test("a recipe you or an alt already know counts whatever its pattern takes, but a bind-on-pickup craft only when you know it yourself", function knownRecipes() {
  const tradable = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(tradable);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Tanner", { professions: [{ name: "Leatherworking", level: 200, maxLevel: 225, recipeIds: [RECIPE] }] })]);
  forgetAllEntries();
  const craft = craftOf(tradable, snapshot, character);
  assert.equal(wayOf(craft), "known");
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Tanner", { ruleset: "PvP", professions: [{ name: "Leatherworking", level: 200, maxLevel: 225, recipeIds: [RECIPE] }] })]);
  forgetAllEntries();
  assert.equal(craftOf(tradable, snapshot, character), null, "an alt on another auction house can't craft for you");
  const bound = tradeBoots("ON_ACQUIRE");
  window.FOREVER_ITEMS = [bound];
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Tanner", { professions: [{ name: "Leatherworking", level: 200, maxLevel: 225, recipeIds: [RECIPE] }] })]);
  withLeatherworking(snapshot, []);
  assert.equal(craftOf(bound, snapshot, character), null);
  const problem = reachProblem(bound, snapshot, character, state);
  assert.deepEqual(problem, { kind: "pattern", itemId: PATTERN });
  assert.equal(reachNote(problem, bound, snapshot), "Needs Pattern: Trade Boots");
  withLeatherworking(snapshot, [RECIPE]);
  assert.equal(wayOf(craftOf(bound, snapshot, character)), "known");
});

test("a trainer's recipe counts with its fee in the craft's price", function trainerRecipeFee() {
  const boots = tradeBoots("ON_EQUIP");
  const { character, snapshot } = setUpPattern(boots);
  useRecipes([{ id: RECIPE, profession: "Leatherworking", itemId: null, quantity: 1, reagents: [] }]);
  window.FOREVER_TRAINING_COSTS = { recipes: { [RECIPE]: 450 }, ranks: {} };
  const craft = craftOf(boots, snapshot, character);
  assert.equal(wayOf(craft), "trainer");
  assert.equal(sourceCost(craft as CraftSource, snapshot, state), 450);
  assert.deepEqual(rowPrices(boots, craft, snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: 450, note: "", title: "What its materials cost, plus learning the recipe" }]);
});

test("a pattern a quest gives counts for a quest the character can take, and for a tradable craft any quest of your side", function questPattern() {
  const bound = tradeBoots("ON_ACQUIRE");
  const { character, snapshot } = setUpPattern(bound);
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([], { quests: [patternQuest({})] }) } });
  withLeatherworking(snapshot, []);
  assert.equal(craftOf(bound, snapshot, character), null, "the quest asks for Leatherworking 225");
  snapshot.professions = [{ name: "Leatherworking", skillPoints: 230, recipeIds: [] }];
  forgetAllEntries();
  const craft = craftOf(bound, snapshot, character);
  assert.equal(wayOf(craft), "quest");
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking, pattern from the quest Master of the Wild Leather");
  const tradable = tradeBoots("ON_EQUIP");
  window.FOREVER_ITEMS = [tradable];
  snapshot.professions = [];
  forgetAllEntries();
  assert.equal(wayOf(craftOf(tradable, snapshot, character)), "quest");
  state.questie = questieDetails({ items: { [PATTERN]: questieItem([], { quests: [patternQuest({ faction: "ALLIANCE" })] }) } });
  assert.equal(craftOf(tradable, snapshot, character), null);
});

test("a pattern you hold counts as learnable; on an alt only when it can be mailed or the alt can craft the item for you", function heldPattern() {
  const bound = tradeBoots("ON_ACQUIRE");
  const { character, snapshot } = setUpPattern(bound);
  withLeatherworking(snapshot, []);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bank: { [PATTERN]: 1 } })]);
  const craft = craftOf(bound, snapshot, character);
  assert.equal(wayOf(craft), "held");
  assert.equal(describeSource(craft as CraftSource), "Crafted: Leatherworking, you have the pattern");
  window.FOREVER_CRAFTING_ITEMS = { [PATTERN]: { name: "Pattern: Trade Boots", quality: "UNCOMMON", icon: null, vendorPrice: 2000, bindOnPickup: true } };
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Alt Tanner", { bags: { [PATTERN]: 1 } })]);
  assert.equal(craftOf(bound, snapshot, character), null, "a bind-on-pickup pattern on an alt can't reach you, and the alt can't make bound gear for you");
  const tradable = tradeBoots("ON_EQUIP");
  window.FOREVER_ITEMS = [tradable];
  forgetAllEntries();
  assert.equal(wayOf(craftOf(tradable, snapshot, character)), "held", "the alt can learn it and craft tradable gear for you");
  window.FOREVER_CRAFTING_ITEMS = { [PATTERN]: { name: "Pattern: Trade Boots", quality: "UNCOMMON", icon: null, vendorPrice: 2000 } };
  window.FOREVER_ITEMS = [bound];
  forgetAllEntries();
  assert.equal(wayOf(craftOf(bound, snapshot, character)), "held", "a pattern that doesn't bind can be mailed to you");
});
