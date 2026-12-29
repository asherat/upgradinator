import assert from "node:assert/strict";
import { test } from "node:test";
import { inventoryCharacter, inventoryOf, sampleItem } from "./helpers/fixtures.ts";
import { resetPlanner } from "./helpers/realm.ts";
import type { GearCopy, InventoryCharacter } from "../web/src/crafting-plan.ts";
import { ownedCopies, ownedGearCopies } from "../web/src/owned-gear.ts";
import type { OwnedCopy } from "../web/src/owned-gear.ts";

const DAGGER = 60;
const PLAIN: GearCopy = { bonusIds: [], enchantId: 0 };
const ENCHANTED: GearCopy = { bonusIds: [], enchantId: 5 };

function inBags(count: number, copies: GearCopy[], unbound: GearCopy[]): Partial<InventoryCharacter> {
  return { bags: { [DAGGER]: count }, gearCopies: { bags: { [DAGGER]: copies } }, unboundGear: { bags: { [DAGGER]: unbound } } };
}

function heldBy(holders: InventoryCharacter[]): [number, boolean][] {
  const dagger = sampleItem({ id: DAGGER, name: "Hawk Dagger", slot: "WEAPON", binding: "ON_EQUIP" });
  const { character, snapshot, state } = resetPlanner([dagger]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf(holders);
  const copies = ownedGearCopies(dagger, snapshot, character, state);
  assert.ok(ownedCopies(dagger, snapshot, character, state) >= copies.length, "never more than the bags hold");
  return copies.map(function brief(copy: OwnedCopy): [number, boolean] { return [copy.enchantId, copy.isBound]; });
}

test("two copies that look the same are saved as one and count as two", function countsSameCopies() {
  assert.deepEqual(heldBy([inventoryCharacter("Test Hero", inBags(2, [PLAIN], [PLAIN]))]), [[0, false], [0, false]]);
  assert.deepEqual(heldBy([inventoryCharacter("Test Hero", inBags(2, [ENCHANTED], []))]), [[5, true], [5, true]]);
  assert.deepEqual(heldBy([inventoryCharacter("Test Hero", inBags(2, [ENCHANTED, PLAIN], [PLAIN]))]), [[5, true], [0, false]]);
});

test("of three copies saved as two, the extra one counts without the enchant", function repeatsPlainCopy() {
  assert.deepEqual(heldBy([inventoryCharacter("Test Hero", inBags(3, [ENCHANTED, PLAIN], [ENCHANTED, PLAIN]))]), [[5, false], [0, false], [0, false]]);
});

test("a stack of throwing weapons counts as two copies, not one for each piece", function countsStackAsTwo() {
  assert.deepEqual(heldBy([inventoryCharacter("Test Hero", inBags(200, [PLAIN], [PLAIN]))]), [[0, false], [0, false]]);
  assert.deepEqual(heldBy([inventoryCharacter("Mira", inBags(200, [PLAIN], [PLAIN]))]), [[0, false], [0, false]]);
});

test("another character's copies count twice too, unless one of them may be bound", function countsAltCopies() {
  assert.deepEqual(heldBy([inventoryCharacter("Mira", inBags(2, [PLAIN], [PLAIN]))]), [[0, false], [0, false]]);
  assert.deepEqual(heldBy([inventoryCharacter("Mira", inBags(2, [ENCHANTED, PLAIN], [PLAIN]))]), [[0, false]]);
});
