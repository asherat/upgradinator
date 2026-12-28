import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { sampleItem, slotOf } from "./helpers/fixtures.ts";
import { itemLimits } from "../tools/build-item-limits.ts";
import { candidateVerdict, rankEverySlot } from "../web/src/upgrades.ts";
import type { Candidate, Item, Snapshot } from "../web/src/types.ts";

const LOOKAHEAD_LEVELS = 3;
const RUNE = 714;
const ARTISANS_TIER = 708;

function withLimits(categories: Record<string, number>, unique: number[], run: () => void): void {
  const saved = window.FOREVER_ITEM_LIMITS;
  window.FOREVER_ITEM_LIMITS = { categories: categories, unique: unique };
  try {
    run();
  } finally {
    window.FOREVER_ITEM_LIMITS = saved;
  }
}

function sold(id: number, name: string, fields: Partial<Item>): Item {
  return sampleItem(Object.assign({ id: id, name: name, sources: [{ type: "vendor", npcId: 7, npc: "Trader", zone: "Tanaris", price: 100 }] }, fields));
}

function trinket(id: number, name: string, agility: number): Item {
  return sold(id, name, { slot: "TRINKET", itemSubclass: "Miscellaneous", stats: { AGILITY: agility } });
}

function dagger(id: number, name: string, damagePerSecond: number): Item {
  return sold(id, name, { slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: damagePerSecond } });
}

function asRogue(snapshot: Snapshot): void {
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
}

function picked(candidate: Candidate | undefined): string {
  if (candidate === undefined) {
    return "none";
  }
  return candidate.item.name;
}

test("the builder maps items to their category of one, from the game files first, and lists unique weapons that fit either hand", function buildsLimits() {
  const items = [
    trinket(1, "Rune of Perfection", 5),
    trinket(2, "Rune of Duty", 5),
    trinket(3, "Shipment", 5),
    dagger(4, "Unique Dagger", 40),
    dagger(5, "Unique-Equipped Dagger", 40),
    dagger(6, "Plain Dagger", 40),
    dagger(7, "Hidden Dagger", 40),
    trinket(8, "Unique Trinket", 5)
  ];
  const sparseRows = [
    { ID: "1", LimitCategory: "714", MaxCount: "0", Flags_0: "0" },
    { ID: "3", LimitCategory: "602", MaxCount: "0", Flags_0: "0" },
    { ID: "4", LimitCategory: "0", MaxCount: "1", Flags_0: "0" },
    { ID: "5", LimitCategory: "0", MaxCount: "0", Flags_0: "524288" },
    { ID: "6", LimitCategory: "0", MaxCount: "0", Flags_0: "8192" },
    { ID: "8", LimitCategory: "0", MaxCount: "1", Flags_0: "0" }
  ];
  const categoryRows = [{ ID: "714", Quantity: "1" }, { ID: "602", Quantity: "12" }];
  const simulatorItems = [{ id: 2, limitCategory: 714 }, { id: 6, unique: true }, { id: 7, unique: true }];
  assert.deepEqual(itemLimits(items, sparseRows, categoryRows, simulatorItems), { categories: { 1: RUNE, 2: RUNE }, unique: [4, 5, 7] });
});

test("two trinkets the game lets you wear only one of never fill both trinket slots", function keepsCategoryApart() {
  const items = [trinket(1, "Rune of Perfection", 20), trinket(2, "Rune of Duty", 15), trinket(3, "Plain Charm", 10)];
  const { character, snapshot, state } = resetPlanner(items);
  withLimits({ 1: RUNE, 2: RUNE }, [], function check() {
    const slots = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([picked(slots.TRINKET_1.best), picked(slots.TRINKET_2.best)], ["Rune of Perfection", "Plain Charm"]);
  });
});

test("beside a worn one of the category the other slot gets none, but the worn one can be replaced by a better one", function countsWornCategory() {
  const duty = trinket(2, "Rune of Duty", 15);
  const { character, snapshot, state } = resetPlanner([duty]);
  snapshot.equipment = { TRINKET_1: trinket(1, "Rune of Perfection", 5) };
  withLimits({ 1: RUNE, 2: RUNE }, [], function check() {
    assert.equal(candidateVerdict(slotOf("TRINKET_2"), duty, snapshot, character, LOOKAHEAD_LEVELS, state), "limit-worn");
    assert.equal(picked(rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot.TRINKET_1.best), "Rune of Duty");
  });
});

test("two crafts the game lets you wear only one of never fill two slots: the slot that gains more keeps it", function keepsCategoryInOneSlot() {
  const tierLegs = sold(1, "Artisan's Legs", { slot: "LEGS", stats: { AGILITY: 30 } });
  const tierHands = sold(2, "Artisan's Gloves", { slot: "HAND", stats: { AGILITY: 20 } });
  const plainHands = sold(3, "Plain Gloves", { slot: "HAND", stats: { AGILITY: 10 } });
  const { character, snapshot, state } = resetPlanner([tierLegs, tierHands, plainHands]);
  withLimits({ 1: ARTISANS_TIER, 2: ARTISANS_TIER }, [], function check() {
    const slots = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([picked(slots.LEGS.best), picked(slots.HANDS.best)], ["Artisan's Legs", "Plain Gloves"]);
  });
});

test("a quicker pick never takes an item you can wear only one of from the slot whose best pick it is", function keepsCategoryForBestPick() {
  const lateLegs = sold(1, "Late Legs", { slot: "LEGS", requiredLevel: 45, usableLevel: 45, stats: { AGILITY: 60 } });
  const tierLegs = sold(2, "Artisan's Legs", { slot: "LEGS", stats: { AGILITY: 20 } });
  const plainLegs = sold(3, "Plain Legs", { slot: "LEGS", stats: { AGILITY: 15 } });
  const tierHands = sold(4, "Artisan's Gloves", { slot: "HAND", stats: { AGILITY: 40 } });
  const plainHands = sold(5, "Plain Gloves", { slot: "HAND", stats: { AGILITY: 10 } });
  const { character, snapshot, state } = resetPlanner([lateLegs, tierLegs, plainLegs, tierHands, plainHands]);
  withLimits({ 2: ARTISANS_TIER, 4: ARTISANS_TIER }, [], function check() {
    const slots = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([picked(slots.HANDS.best), picked(slots.LEGS.best), picked(slots.LEGS.quicker as Candidate)], ["Artisan's Gloves", "Late Legs", "Plain Legs"]);
  });
});

test("a unique weapon is suggested for one hand, any other one-hander for both", function keepsUniqueWeaponInOneHand() {
  const { character, snapshot, state } = resetPlanner([dagger(4, "Shadow Dagger", 40), dagger(6, "Plain Dagger", 30)]);
  asRogue(snapshot);
  withLimits({}, [4], function check() {
    const slots = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([picked(slots.MAIN_HAND.best), picked(slots.OFF_HAND.best)], ["Shadow Dagger", "Plain Dagger"]);
  });
  withLimits({}, [], function check() {
    const slots = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([picked(slots.MAIN_HAND.best), picked(slots.OFF_HAND.best)], ["Shadow Dagger", "Shadow Dagger"]);
  });
});

test("behind a worn two-hander a unique weapon isn't counted in both hands", function countsUniqueWeaponOnce() {
  const { character, snapshot, state } = resetPlanner([dagger(4, "Shadow Dagger", 40), dagger(6, "Plain Dagger", 30)]);
  snapshot.className = "Hunter";
  snapshot.talentSpecs = ["hunter-survival"];
  snapshot.equipment = { MAIN_HAND: sampleItem({ id: 9, name: "Worn Axe", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Axe", weapon: { damagePerSecond: 1 } }) };
  function mainHandGain(): number {
    return rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot.MAIN_HAND.best.gain;
  }
  let once = 0;
  let twice = 0;
  withLimits({}, [4], function countOnce() {
    once = mainHandGain();
  });
  withLimits({}, [], function countTwice() {
    twice = mainHandGain();
  });
  const offHandWeight = window.GAME_RULES.specPresets["hunter-survival"].weights.OFF_HAND_DPS;
  assert.ok(Math.abs(twice - once - 10 * offHandWeight) < 0.11, twice + " and " + once);
});
