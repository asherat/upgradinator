import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, sampleItem, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { GearCopy, InventoryCharacter, Recipe } from "../web/src/crafting-plan.ts";
import { enchantOffers } from "../web/src/enchant-options.ts";
import type { PlannedEnchant } from "../web/src/plan-enchants.ts";
import { settledPick } from "../web/src/plan-copies.ts";
import type { SettledPick } from "../web/src/plan-copies.ts";
import { pickedItem, plannedPicks } from "../web/src/plan-picks.ts";
import type { PlannedPick } from "../web/src/plan-picks.ts";
import type { PlannerState } from "../web/src/state.ts";
import { activeSpec, characterWeights } from "../web/src/scoring.ts";
import type { Character, Item, PlanPick, RandomSuffix, Snapshot } from "../web/src/types.ts";

const DUST = 10;
const SCOPE = 30;
const GLOVES = 50;
const BOUND_GLOVES = 51;
const PANTS = 52;
const EARLY_BOW = 53;
const LATE_BOW = 54;
const DAGGER = 55;
const BLADE = 56;
const AGILITY = 1;
const STRENGTH = 2;
const SCOPE_ENCHANT = 3;
const UNMADE = 4;
const POWER = 5;
const SMALL_POWER = 6;
const AGILITY_RECIPE = 101;
const DEAR_RECIPE = 102;
const CHEAP_RECIPE = 103;
const OWL = 71;
const TIGER = 72;
const SUFFIXES: RandomSuffix[] = [{ bonusId: OWL, name: "of the Owl", stats: { INTELLECT: 3 } }, { bonusId: TIGER, name: "of the Tiger", stats: { AGILITY: 3 } }];
const ALT_NAME = "Rune Alt";
const ENCHANTED_GLOVES: PlanPick = { itemId: GLOVES, enchantId: AGILITY };
const POWERFUL_GLOVES: PlanPick = { itemId: GLOVES, enchantId: POWER };
const ENCHANTED_PANTS: PlanPick = { itemId: PANTS, suffixName: "of the Tiger", enchantId: AGILITY };

interface Player {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

type HeldGear = Pick<Partial<InventoryCharacter>, "bags" | "bank" | "gearCopies" | "unboundGear">;

function gear(): Item[] {
  return [
    sampleItem({ id: GLOVES, name: "Hunting Gloves", slot: "HAND", binding: "ON_EQUIP" }),
    sampleItem({ id: BOUND_GLOVES, name: "Quest Gloves", slot: "HAND", binding: "ON_ACQUIRE" }),
    sampleItem({ id: PANTS, name: "Woven Pants", slot: "LEGS", binding: "ON_EQUIP", randomSuffixes: SUFFIXES }),
    sampleItem({ id: BLADE, name: "Woven Blade", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", binding: "ON_EQUIP", randomSuffixes: SUFFIXES }),
    sampleItem({ id: DAGGER, name: "Hunting Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", binding: "ON_EQUIP" }),
    sampleItem({ id: EARLY_BOW, name: "Short Bow", slot: "RANGED", itemClass: "Weapon", itemSubclass: "Bow", binding: "ON_EQUIP", requiredLevel: 18, usableLevel: 18 }),
    sampleItem({ id: LATE_BOW, name: "Long Bow", slot: "RANGED", itemClass: "Weapon", itemSubclass: "Bow", binding: "ON_EQUIP", requiredLevel: 20, usableLevel: 20 })
  ];
}

function useEnchants(): void {
  window.FOREVER_CRAFTING_ITEMS = { [SCOPE]: { name: "Accurate Scope", quality: "COMMON", icon: null } };
  window.FOREVER_ENCHANTS = {
    effects: { [AGILITY]: { text: "Agility +7", stats: { AGILITY: 7 } }, [STRENGTH]: { text: "Strength +7", stats: { STRENGTH: 7 } }, [SCOPE_ENCHANT]: { text: "Scope (+3 Damage)", weaponDamage: 3 }, [UNMADE]: { text: "Stamina +9" } },
    recipes: { [AGILITY_RECIPE]: [AGILITY, 0] },
    items: { [SCOPE]: { enchant: SCOPE_ENCHANT, fits: 1, requiredLevel: 20 } },
    fits: [[{ slots: ["HAND", "LEGS"] }], [{ slots: ["RANGED"] }]]
  };
  useRecipes([{ id: AGILITY_RECIPE, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, 2]] }]);
}

function setUp(held: HeldGear): Player {
  const player = resetPlanner(gear());
  useEnchants();
  player.snapshot.faction = "Horde";
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(100), [SCOPE]: listed(900) } });
  const enchanter = inventoryCharacter(ALT_NAME, { professions: [{ name: "Enchanting", recipeIds: [AGILITY_RECIPE] }] });
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", held), enchanter]);
  return player;
}

function settledFor(player: Player, slotKey: string, pick: PlanPick): SettledPick {
  const { character, snapshot, state } = player;
  const plan = (character.plans || {})[activeSpec(character, snapshot)] || {};
  const picks = plannedPicks(Object.assign({}, plan, { [slotKey]: [pick] }));
  const planned = picks.find(function isInSlot(other) { return other.slotDefinition.key === slotKey; }) as PlannedPick;
  const owner = { weights: characterWeights(character, snapshot), snapshot: snapshot, character: character, folder: state, usesOtherEnchanters: true };
  return settledPick(planned, picks, enchantOffers(snapshot, character, state), owner);
}

function plannedFor(player: Player, slotKey: string, pick: PlanPick): PlannedEnchant | null {
  return settledFor(player, slotKey, pick).enchant;
}

function wayOf(planned: PlannedEnchant | null): string {
  if (planned === null) {
    return "done";
  }
  if (planned.choice === null) {
    return "no way";
  }
  const maker = planned.choice.maker;
  if (maker.kind === "alt") {
    return maker.name;
  }
  return maker.kind;
}

function wayAndCost(planned: PlannedEnchant | null): [string, number | undefined] {
  return [wayOf(planned), planned?.choice?.cost];
}

function copy(enchantId: number, bonusIds?: number[]): GearCopy {
  return { bonusIds: bonusIds || [], enchantId: enchantId };
}

function inBags(itemId: number, copies: GearCopy[], unbound: GearCopy[]): HeldGear {
  return { gearCopies: { bags: { [itemId]: copies } }, unboundGear: { bags: { [itemId]: unbound } } };
}

function wayWithCopies(pick: PlanPick, slotKey: string, held: HeldGear): string {
  return wayOf(plannedFor(setUp(held), slotKey, pick));
}

test("a pick without an enchant has none planned, and a planned one names its maker, cost and materials", function namesPlannedEnchant() {
  const player = setUp({});
  assert.equal(plannedFor(player, "HANDS", { itemId: GLOVES }), null);
  assert.deepEqual(plannedFor(player, "HANDS", ENCHANTED_GLOVES), {
    enchantId: AGILITY,
    choice: { enchantId: AGILITY, isKit: false, name: "Agility +7", maker: { kind: "alt", name: ALT_NAME }, cost: 200, materials: [{ id: DUST, quantity: 2 }] }
  });
});

test("your alt enchants a copy that isn't bound, and a bound one takes another player", function checksBinding() {
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(0)], [copy(0)])), ALT_NAME);
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(0)], [])), "other");
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(0), copy(0)], [copy(0)])), ALT_NAME, "one of two copies isn't bound");
});

test("a bind-on-pickup pick you don't have yet will be bound, so your alt can't enchant it", function knowsItWillBind() {
  assert.equal(wayWithCopies({ itemId: BOUND_GLOVES, enchantId: AGILITY }, "HANDS", {}), "other");
});

test("the enchant is done once a copy carries it, bound or not", function knowsItIsDone() {
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(0), copy(AGILITY)], [])), "done");
});

test("a copy with another enchant isn't done, and still says whether your alt can enchant it", function readsOtherEnchants() {
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(STRENGTH)], [copy(STRENGTH)])), ALT_NAME);
  assert.equal(wayWithCopies(ENCHANTED_GLOVES, "HANDS", inBags(GLOVES, [copy(STRENGTH)], [])), "other");
});

test("another suffix of the same item is another item: its enchant doesn't count, nor that it's bound", function readsOwnSuffixOnly() {
  assert.equal(wayWithCopies(ENCHANTED_PANTS, "LEGS", inBags(PANTS, [copy(AGILITY, [TIGER])], [])), "done");
  assert.equal(wayWithCopies(ENCHANTED_PANTS, "LEGS", inBags(PANTS, [copy(AGILITY, [OWL])], [])), ALT_NAME);
  assert.equal(wayWithCopies(ENCHANTED_PANTS, "LEGS", inBags(PANTS, [copy(0, [OWL]), copy(0, [TIGER])], [copy(0, [OWL])])), "other");
});

function scopeWay(itemId: number, characterLevel: number): string {
  const player = setUp({});
  player.snapshot.level = characterLevel;
  return wayOf(plannedFor(player, "RANGED", { itemId: itemId, enchantId: SCOPE_ENCHANT }));
}

test("a scope can go on once the item is worn from its level, or the character has reached it", function waitsForScopeLevel() {
  assert.equal(scopeWay(LATE_BOW, 15), "auction");
  assert.equal(scopeWay(EARLY_BOW, 15), "no way");
  assert.equal(scopeWay(EARLY_BOW, 20), "auction");
});

test("an enchant nobody can put on stays planned without a way to get it", function keepsUnmadeEnchant() {
  assert.deepEqual(plannedFor(setUp({}), "HANDS", { itemId: GLOVES, enchantId: UNMADE }), { enchantId: UNMADE, choice: null });
});

test("an enchant you planned keeps its maker and cost when your gold runs short", function keepsUnaffordable() {
  const player = setUp({});
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: 199 }), inventoryCharacter(ALT_NAME, { professions: [{ name: "Enchanting", recipeIds: [AGILITY_RECIPE] }] })]);
  const planned = plannedFor(player, "HANDS", ENCHANTED_GLOVES);
  assert.deepEqual([wayOf(planned), planned?.choice?.cost], [ALT_NAME, 200]);
});

function enchantRecipe(recipeId: number, dustCount: number): Recipe {
  return { id: recipeId, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[DUST, dustCount]] };
}

function offerTwoRecipes(attackPower: number, dearDust: number, cheapDust: number): void {
  window.FOREVER_ENCHANTS = {
    effects: { [POWER]: { text: "Attack Power +" + attackPower, stats: { ATTACK_POWER: attackPower } }, [SMALL_POWER]: { text: "Attack Power +10", stats: { ATTACK_POWER: 10 } } },
    recipes: { [DEAR_RECIPE]: [POWER, 0], [CHEAP_RECIPE]: [POWER, 0] },
    items: {},
    fits: [[{ slots: ["HAND", "WEAPON"] }]]
  };
  useRecipes([enchantRecipe(DEAR_RECIPE, dearDust), enchantRecipe(CHEAP_RECIPE, cheapDust)]);
}

function altKnows(player: Player, recipeIds: number[], held: HeldGear): void {
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", held), inventoryCharacter(ALT_NAME, { professions: [{ name: "Enchanting", recipeIds: recipeIds }] })]);
}

function wayOfTwoRecipes(altRecipeIds: number[], ownRecipeIds: number[], altDust: number, otherDust: number): [string, number | undefined] {
  const player = setUp({});
  altKnows(player, altRecipeIds, {});
  player.snapshot.professions = [{ name: "Enchanting", skillPoints: 300, recipeIds: ownRecipeIds }];
  offerTwoRecipes(40, altDust, otherDust);
  return wayAndCost(plannedFor(player, "HANDS", POWERFUL_GLOVES));
}

test("of two recipes for one enchant your own is taken unless another's costs less than two thirds", function weighsOwnRecipe() {
  assert.deepEqual(wayOfTwoRecipes([DEAR_RECIPE], [], 44, 30), [ALT_NAME, 4400]);
  assert.deepEqual(wayOfTwoRecipes([DEAR_RECIPE], [], 46, 30), ["other", 3000]);
  assert.deepEqual(wayOfTwoRecipes([], [DEAR_RECIPE], 44, 30), ["self", 4400]);
  assert.deepEqual(wayOfTwoRecipes([], [DEAR_RECIPE], 46, 30), ["other", 3000]);
  assert.deepEqual(wayOfTwoRecipes([], [], 46, 30), ["other", 3000], "none of yours knows either");
  assert.deepEqual(wayOfTwoRecipes([], [], 30, 46), ["other", 3000]);
});

test("of a bound and an unbound copy, the plan takes the one your alt can enchant", function followsMakeableCopy() {
  const held = inBags(GLOVES, [copy(SMALL_POWER), copy(0)], [copy(0)]);
  const player = setUp(held);
  altKnows(player, [CHEAP_RECIPE], held);
  offerTwoRecipes(40, 600, 30);
  assert.equal(wayOf(plannedFor(player, "HANDS", POWERFUL_GLOVES)), ALT_NAME);
});

function waysInHands(copies: GearCopy[], unbound: GearCopy[], mainHandEnchant: number | undefined, offHandEnchant: number | undefined): string[] {
  const held = inBags(DAGGER, copies, unbound);
  const player = setUp(held);
  altKnows(player, [CHEAP_RECIPE], held);
  offerTwoRecipes(40, 600, 30);
  const mainHand: PlanPick = { itemId: DAGGER, enchantId: mainHandEnchant };
  const offHand: PlanPick = { itemId: DAGGER, enchantId: offHandEnchant };
  player.character.plans = { [activeSpec(player.character, player.snapshot)]: { MAIN_HAND: [mainHand], OFF_HAND: [offHand] } };
  return [wayOf(plannedFor(player, "MAIN_HAND", mainHand)), wayOf(plannedFor(player, "OFF_HAND", offHand))];
}

test("of the same weapon in both hands, each needs a copy of its own with the enchant", function countsCopyPerHand() {
  assert.deepEqual(waysInHands([copy(POWER), copy(0)], [copy(0)], POWER, POWER), ["done", ALT_NAME]);
  assert.deepEqual(waysInHands([copy(0), copy(POWER)], [copy(0)], POWER, POWER), ["done", ALT_NAME]);
  assert.deepEqual(waysInHands([copy(POWER)], [], POWER, POWER), ["done", ALT_NAME], "the second one isn't bought yet");
  assert.deepEqual(waysInHands([copy(POWER), copy(POWER)], [], POWER, POWER), ["done", "done"]);
});

test("a copy that carries one hand's enchant is that hand's, whichever hand it is", function keepsCopyForItsHand() {
  assert.deepEqual(waysInHands([copy(POWER), copy(0)], [copy(0)], SMALL_POWER, POWER), ["no way", "done"]);
  assert.deepEqual(waysInHands([copy(SMALL_POWER), copy(0)], [copy(0)], POWER, SMALL_POWER), [ALT_NAME, "done"]);
  assert.deepEqual(waysInHands([copy(POWER), copy(0)], [copy(0)], undefined, POWER), ["done", "done"], "a pick without an enchant takes the plain one");
});

test("a pick without an enchant means your best copy, wherever the other one is", function meansBestCopy() {
  const player = setUp({ bags: { [GLOVES]: 1 }, bank: { [GLOVES]: 1 }, gearCopies: { bags: { [GLOVES]: [copy(0)] }, bank: { [GLOVES]: [copy(AGILITY)] } } });
  const pick: PlanPick = { itemId: GLOVES };
  const { copy: best, item } = settledFor(player, "HANDS", pick);
  assert.deepEqual([best?.source, best?.item.enchantId], [{ type: "owned", place: "bank" }, AGILITY]);
  assert.equal(item, best?.item);
  const without = settledFor(setUp({}), "HANDS", pick);
  assert.deepEqual([without.copy, without.item], [null, pickedItem(pick)]);
});

test("two copies whose enchants suit another hand each go to one hand, never both the same", function sharesOutEnchantedCopies() {
  const dagger = sampleItem({ id: DAGGER, name: "Hunting Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40, speed: 2 } });
  const { character, snapshot, state } = resetPlanner([dagger]);
  window.FOREVER_ENCHANTS = { effects: { [SCOPE_ENCHANT]: { text: "Weapon Damage +8", weaponDamage: 8 }, [AGILITY]: { text: "Agility +15", stats: { AGILITY: 15 } } }, recipes: {}, items: {}, fits: [] };
  snapshot.faction = "Horde";
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  const pick: PlanPick = { itemId: DAGGER };
  character.plans = { "rogue-combat": { MAIN_HAND: [pick], OFF_HAND: [pick] } };
  function enchantIn(slotKey: string): number | undefined {
    return settledFor({ character: character, snapshot: snapshot, state: state }, slotKey, pick).item.enchantId;
  }
  for (const copies of [[copy(SCOPE_ENCHANT), copy(AGILITY)], [copy(AGILITY), copy(SCOPE_ENCHANT)]]) {
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", inBags(DAGGER, copies, []))]);
    assert.deepEqual([enchantIn("MAIN_HAND"), enchantIn("OFF_HAND")], [SCOPE_ENCHANT, AGILITY]);
  }
});

test("the copy your alt can enchant goes to the hand that needs your alt", function sharesOutUnboundCopy() {
  const onePerKind = [copy(0), copy(0)];
  assert.deepEqual(waysInHands(onePerKind, [copy(0)], POWER, POWER), [ALT_NAME, "other"]);
  assert.deepEqual(waysInHands(onePerKind, [copy(0)], undefined, POWER), ["done", ALT_NAME]);
  assert.deepEqual(waysInHands(onePerKind, [copy(0)], POWER, undefined), [ALT_NAME, "done"]);
});

test("the same weapon in the other hand's plan matters only for that weapon and that spec", function ignoresOtherPicks() {
  const held = inBags(DAGGER, [copy(0), copy(POWER)], []);
  const player = setUp(held);
  const offHand: PlanPick = { itemId: DAGGER, enchantId: POWER };
  player.character.plans = { [activeSpec(player.character, player.snapshot)]: { MAIN_HAND: [{ itemId: GLOVES, enchantId: POWER }], OFF_HAND: [offHand] }, "other-spec": { MAIN_HAND: [offHand] } };
  assert.equal(wayOf(plannedFor(player, "OFF_HAND", offHand)), "done");
});

test("another suffix of the same weapon in the other hand is another weapon", function tellsSuffixesApartInHands() {
  const held = inBags(BLADE, [copy(POWER, [TIGER])], []);
  const player = setUp(held);
  altKnows(player, [CHEAP_RECIPE], held);
  offerTwoRecipes(40, 600, 30);
  const mainHand: PlanPick = { itemId: BLADE, suffixName: "of the Owl", enchantId: POWER };
  const offHand: PlanPick = { itemId: BLADE, suffixName: "of the Tiger", enchantId: POWER };
  player.character.plans = { [activeSpec(player.character, player.snapshot)]: { MAIN_HAND: [mainHand], OFF_HAND: [offHand] } };
  assert.equal(wayOf(plannedFor(player, "MAIN_HAND", mainHand)), ALT_NAME);
  assert.equal(wayOf(plannedFor(player, "OFF_HAND", offHand)), "done");
});
