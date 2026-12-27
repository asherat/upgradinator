import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, sampleItem, slotOf, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { GearCopy, InventoryCharacter } from "../web/src/crafting-plan.ts";
import { enchantOffers } from "../web/src/enchant-options.ts";
import { plannedEnchant } from "../web/src/plan-enchants.ts";
import type { PlannedEnchant } from "../web/src/plan-enchants.ts";
import { pickedItem } from "../web/src/plan-pruning.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { Character, Item, PlanPick, Snapshot } from "../web/src/types.ts";

const DUST = 10;
const SCOPE = 30;
const GLOVES = 50;
const BOUND_GLOVES = 51;
const PANTS = 52;
const EARLY_BOW = 53;
const LATE_BOW = 54;
const AGILITY = 1;
const STRENGTH = 2;
const SCOPE_ENCHANT = 3;
const UNMADE = 4;
const AGILITY_RECIPE = 101;
const OWL = 71;
const TIGER = 72;
const ALT_NAME = "Rune Alt";
const ENCHANTED_GLOVES: PlanPick = { itemId: GLOVES, enchantId: AGILITY };
const ENCHANTED_PANTS: PlanPick = { itemId: PANTS, suffixName: "of the Tiger", enchantId: AGILITY };

interface Player {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

type HeldGear = Pick<InventoryCharacter, "gearCopies" | "unboundGear">;

function gear(): Item[] {
  return [
    sampleItem({ id: GLOVES, name: "Hunting Gloves", slot: "HAND", binding: "ON_EQUIP" }),
    sampleItem({ id: BOUND_GLOVES, name: "Quest Gloves", slot: "HAND", binding: "ON_ACQUIRE" }),
    sampleItem({ id: PANTS, name: "Woven Pants", slot: "LEGS", binding: "ON_EQUIP", randomSuffixes: [{ bonusId: OWL, name: "of the Owl", stats: { INTELLECT: 3 } }, { bonusId: TIGER, name: "of the Tiger", stats: { AGILITY: 3 } }] }),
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

function plannedFor(player: Player, slotKey: string, pick: PlanPick): PlannedEnchant | null {
  const offers = enchantOffers(player.snapshot, player.character, player.state);
  return plannedEnchant(pick, pickedItem(pick) as Item, slotOf(slotKey), offers, player.snapshot, player.character, player.state);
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
    choice: { enchantId: AGILITY, name: "Agility +7", maker: { kind: "alt", name: ALT_NAME }, cost: 200, materials: [{ id: DUST, quantity: 2 }] }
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
