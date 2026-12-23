import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/realm.ts";
import { bestCandidate, bundleAt, startProgress, useBundle } from "../web/src/profession-bundles.ts";
import type { Supply } from "../web/src/crafting-plan.ts";
import type { HeldStock } from "../web/src/profession-bundles.ts";
import type { Candidate, CandidateInput } from "../web/src/profession-candidates.ts";

const LINEN = 2589;
const BOLT = 2996;
const SHIRT = 2568;
const SURE_UNTIL_20: [number, number, number, number] = [1, 20, 30, 40];

function input(itemId: number, unitCost: number): CandidateInput {
  return { itemId: itemId, quantity: 1, unitCost: unitCost, parts: [], ownCraft: null };
}

function candidate(recipeId: number, itemId: number, inputs: CandidateInput[]): Candidate {
  return {
    info: { recipe: { id: recipeId, profession: "Tailoring", itemId: itemId, quantity: 1, reagents: [] }, levels: SURE_UNTIL_20, learnCost: 0, isKnown: true, chanceBonus: 0 },
    inputs: inputs,
    moneyBack: { each: 0, fallback: 0, sellable: 0, auction: null, saleRate: 0, disenchant: null, vendor: 0 }
  };
}

function heldStock(entries: [number, number, number][]): HeldStock {
  const held: HeldStock = { counts: new Map(), values: new Map() };
  for (const entry of entries) {
    held.counts.set(entry[0], entry[1]);
    held.values.set(entry[0], entry[2]);
  }
  return held;
}

function inputIdOf(entry: CandidateInput): number {
  return entry.itemId;
}

test("a recipe priced before its part was made takes the part from stock once it is made", function followsMadeStock() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const shirts = candidate(2, SHIRT, [input(BOLT, 50)]);
  const progress = startProgress([bolts, shirts], { valuesStock: false, moneyBackShare: 0 }, [], [], heldStock([]), new Map(), 300);
  assert.equal(bundleAt(shirts, 10, progress).cost, 50);
  useBundle(bolts, bundleAt(bolts, 10, progress), 10, progress);
  const afterBolt = bundleAt(shirts, 10, progress);
  assert.deepEqual(afterBolt.fromStock.map(inputIdOf), [BOLT]);
  assert.equal(afterBolt.cost, 0);
});

test("materials you hold cost what they would sell for until they run out, and the held map passed in stays as it was", function usesHeldStock() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const held = heldStock([[LINEN, 2, 8]]);
  const progress = startProgress([bolts], { valuesStock: true, moneyBackShare: 0 }, [], [], held, new Map(), 300);
  const first = bundleAt(bolts, 10, progress);
  assert.deepEqual(first.fromStock.map(inputIdOf), [LINEN]);
  assert.equal(first.cost, 0);
  assert.equal(first.stockValue, 8);
  useBundle(bolts, first, 10, progress);
  assert.equal(progress.heldUsed, 8);
  const second = bundleAt(bolts, 10, progress);
  assert.equal(second.stockValue, 8);
  useBundle(bolts, second, 10, progress);
  assert.equal(progress.heldUsed, 16);
  assert.equal(bundleAt(bolts, 10, progress).cost, 10);
  assert.equal(held.counts.get(LINEN), 2);
});

test("a held material worth more sold than its price in the recipe is bought instead", function sellsDearHeldStock() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const progress = startProgress([bolts], { valuesStock: false, moneyBackShare: 0 }, [], [], heldStock([[LINEN, 5, 12]]), new Map(), 300);
  const bundle = bundleAt(bolts, 10, progress);
  assert.deepEqual(bundle.fromStock, []);
  assert.equal(bundle.cost, 10);
});

test("what the plan made is used before what you hold, and only the made part is valued", function usesMadeBeforeHeld() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const shirts = candidate(2, SHIRT, [input(BOLT, 50)]);
  const progress = startProgress([bolts, shirts], { valuesStock: true, moneyBackShare: 0 }, [], [], heldStock([[BOLT, 1, 0]]), new Map(), 300);
  useBundle(bolts, bundleAt(bolts, 10, progress), 10, progress);
  const shirt = bundleAt(shirts, 10, progress);
  assert.equal(shirt.stockValue, 50);
  useBundle(shirts, shirt, 10, progress);
  assert.equal(progress.made.get(BOLT), 0);
  assert.equal(progress.held.get(BOLT), 1);
  const second = bundleAt(shirts, 10, progress);
  assert.equal(second.cost, 0);
  assert.equal(second.stockValue, 0);
});

test("a recipe's price at a skill is worked out once while nothing it uses changes", function reusesBundle() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const shirts = candidate(2, SHIRT, [input(BOLT, 50)]);
  const progress = startProgress([bolts, shirts], { valuesStock: false, moneyBackShare: 0 }, [], [], heldStock([]), new Map(), 300);
  const first = bundleAt(shirts, 10, progress);
  useBundle(shirts, first, 10, progress);
  assert.notEqual(bundleAt(shirts, 10, progress), first);
  const again = bundleAt(bolts, 10, progress);
  assert.equal(bundleAt(bolts, 10, progress), again);
});

test("a product later steps need costs nothing for the crafts still needed, and only those", function creditsWantedProduct() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const progress = startProgress([bolts], { valuesStock: false, moneyBackShare: 0 }, [], [], heldStock([]), new Map([[BOLT, 2.5]]), 300);
  assert.equal(bundleAt(bolts, 30, progress).madeEarly, 10);
  useBundle(bolts, bundleAt(bolts, 30, progress), 30, progress);
  assert.equal(progress.wanted.get(BOLT), 0.5);
  assert.equal(bundleAt(bolts, 30, progress).madeEarly, 2.5);
  assert.equal(bundleAt(bolts, 10, progress).madeEarly, 5);
});

test("a part made where it gives no point is noted, so the plan can make it earlier", function notesIdleParts() {
  const bolts = candidate(1, BOLT, [input(LINEN, 10)]);
  const boltPart: CandidateInput = { itemId: BOLT, quantity: 2, unitCost: 10, parts: [{ info: bolts.info, perCraft: 2 }], ownCraft: null };
  const shirts = candidate(2, SHIRT, [boltPart]);
  shirts.info.levels = [1, 60, 70, 80];
  const progress = startProgress([bolts, shirts], { valuesStock: false, moneyBackShare: 0 }, [], [], heldStock([]), new Map(), 300);
  useBundle(shirts, bundleAt(shirts, 10, progress), 10, progress);
  assert.equal(progress.idleParts.size, 0);
  useBundle(shirts, bundleAt(shirts, 45, progress), 45, progress);
  assert.deepEqual(Array.from(progress.idleParts), [[BOLT, 2]]);
});

test("the current recipe is kept unless another is a tenth better, also when a point earns gold", function keepsCurrentWhenEarning() {
  function earning(recipeId: number, itemId: number, each: number): Candidate {
    const made = candidate(recipeId, itemId, [input(LINEN, 10)]);
    made.moneyBack = Object.assign({}, made.moneyBack, { each: each, fallback: each, vendor: each });
    return made;
  }
  const shirts = earning(1, SHIRT, 30);
  const bolts = earning(2, BOLT, 31);
  const robes = earning(3, 2570, 40);
  const supply = { tsm: null, questie: null, factionLetter: "H", barteringRank: 0, stock: [], disenchant: null, hasEnchanter: false } as Supply;
  function progress() {
    return startProgress([shirts, bolts, robes], { valuesStock: false, moneyBackShare: 1 }, [], [], heldStock([]), new Map(), 300);
  }
  assert.equal(bestCandidate([shirts, bolts], 10, progress(), shirts, supply), shirts, "earning 21 a point instead of 20 isn't a tenth better");
  assert.equal(bestCandidate([shirts, robes], 10, progress(), shirts, supply), robes, "earning 30 instead of 20 is");
});
