import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { sampleItem, slotOf } from "./helpers/fixtures.ts";
import { itemSets } from "../tools/build-item-sets.ts";
import { brokenSet, setBreakOf, wornSetCounts } from "../web/src/item-sets.ts";
import { characterWeights } from "../web/src/scoring.ts";
import { setBreakText } from "../web/src/ui/upgrade-card.ts";
import type { Item } from "../web/src/types.ts";

const VIPER = 162;
const RING_SET = 300;

function withSets(run: () => void): void {
  const saved = window.FOREVER_ITEM_SETS;
  window.FOREVER_ITEM_SETS = {
    items: { 10: VIPER, 11: VIPER, 12: VIPER, 30: RING_SET, 31: RING_SET },
    sets: { [VIPER]: ["Embrace of the Viper", [2, 3, 5]], [RING_SET]: ["Band of Twins", [2]] }
  };
  try {
    run();
  } finally {
    window.FOREVER_ITEM_SETS = saved;
  }
}

function piece(id: number, slot: string): Item {
  return sampleItem({ id: id, name: "Piece " + id, slot: slot, stats: { AGILITY: 5 } });
}

test("the builder keeps sets that give a bonus, each with its piece counts in order, and maps every item to its set", function buildsSets() {
  const sets = itemSets(
    [
      { ID: "162", Name_lang: "Embrace of the Viper", ItemID_0: "10412", ItemID_1: "6473", ItemID_2: "0" },
      { ID: "500", Name_lang: "No Bonus", ItemID_0: "900" }
    ],
    [
      { ItemSetID: "162", Threshold: "5" },
      { ItemSetID: "162", Threshold: "2" },
      { ItemSetID: "162", Threshold: "2" },
      { ItemSetID: "162", Threshold: "0" }
    ]
  );
  assert.deepEqual(sets, { items: { 10412: 162, 6473: 162 }, sets: { 162: ["Embrace of the Viper", [2, 5]] } });
});

test("replacing a set piece breaks the set only when a bonus you have is lost, and never for a piece of the same set", function breaksOnlyALostBonus() {
  withSets(function check() {
    const equipment = { CHEST: piece(10, "CHEST"), LEGS: piece(11, "LEGS"), HEAD: piece(12, "HEAD") };
    assert.deepEqual(Array.from(wornSetCounts(equipment).entries()), [[VIPER, 3]]);
    assert.deepEqual(brokenSet(piece(99, "CHEST"), ["CHEST"], equipment), { name: "Embrace of the Viper", worn: 3 });
    assert.equal(brokenSet(piece(12, "HEAD"), ["HEAD"], { CHEST: piece(10, "CHEST"), HEAD: piece(13, "HEAD") }), null, "a slot without a set piece breaks nothing");
    assert.equal(brokenSet(piece(99, "CHEST"), ["CHEST"], { CHEST: piece(10, "CHEST") }), null, "one piece gives no bonus to lose");
    assert.equal(brokenSet(piece(11, "CHEST"), ["CHEST"], equipment), null, "a piece of the same set keeps it");
    assert.equal(brokenSet(piece(99, "FEET"), ["FEET"], equipment), null);
  });
});

test("a two-hander replaces both hands, and a ring breaks a set only when every ring it beats is a set piece", function pairsAndTwoHanders() {
  withSets(function check() {
    const { character, snapshot } = resetPlanner([]);
    const weights = characterWeights(character, snapshot);
    const twoHander = sampleItem({ id: 98, name: "Big Staff", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", stats: { AGILITY: 40 } });
    snapshot.equipment = { MAIN_HAND: piece(10, "WEAPON"), OFF_HAND: piece(11, "HOLDABLE") };
    assert.deepEqual(setBreakOf(twoHander, slotOf("MAIN_HAND"), snapshot, weights), { name: "Embrace of the Viper", worn: 2 });
    const strongRing = sampleItem({ id: 97, name: "Strong Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 30 } });
    snapshot.equipment = { FINGER_1: sampleItem({ id: 30, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }), FINGER_2: sampleItem({ id: 31, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }) };
    assert.deepEqual(setBreakOf(strongRing, slotOf("FINGER_1"), snapshot, weights), { name: "Band of Twins", worn: 2 });
    snapshot.equipment.FINGER_2 = sampleItem({ id: 40, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } });
    assert.equal(setBreakOf(strongRing, slotOf("FINGER_1"), snapshot, weights), null, "one worn set ring gives no bonus");
    snapshot.equipment = { FINGER_1: sampleItem({ id: 30, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }), FINGER_2: sampleItem({ id: 31, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }), CHEST: piece(10, "CHEST"), LEGS: piece(11, "LEGS") };
    const weakRing = sampleItem({ id: 96, name: "Weak Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 1 } });
    assert.deepEqual(setBreakOf(weakRing, slotOf("FINGER_2"), snapshot, weights), { name: "Band of Twins", worn: 2 }, "a ring that beats neither still replaces its own slot");
    assert.equal(setBreakText(piece(99, "CHEST"), slotOf("CHEST"), snapshot, character), "Breaks Embrace of the Viper (2 worn)");
    assert.equal(setBreakText(piece(99, "FEET"), slotOf("FEET"), snapshot, character), "");
  });
});

test("a ring that could replace a ring outside the set breaks nothing", function ringReplacesTheOtherOne() {
  withSets(function check() {
    const { character, snapshot } = resetPlanner([]);
    const weights = characterWeights(character, snapshot);
    snapshot.equipment = { FINGER_1: sampleItem({ id: 30, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }), FINGER_2: sampleItem({ id: 40, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }), NECK: sampleItem({ id: 31, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } }) };
    const strongRing = sampleItem({ id: 97, name: "Strong Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 30 } });
    assert.equal(setBreakOf(strongRing, slotOf("FINGER_1"), snapshot, weights), null);
  });
});
