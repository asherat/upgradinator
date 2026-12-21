import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { craftsDistribution, expectedLeftover, firstBatch, lowEnd } from "../web/src/profession-batches.ts";
import type { GuideStep } from "../web/src/profession-guide.ts";
import type { RecipeLevels } from "../web/src/profession-recipes.ts";

const COD: RecipeLevels = [175, 190, 210, 230];
const YELLOWTAIL: RecipeLevels = [225, 265, 285, 305];

function stepOf(recipeId: number, from: number, to: number, crafts: number, unitCost: number): GuideStep {
  return { recipeId: recipeId, itemId: null, from: from, to: to, crafts: crafts, unitCost: unitCost, cost: crafts * unitCost, color: "yellow", reagents: [[1, 1]] };
}

function sum(values: number[]): number {
  return values.reduce(function add(total, value) { return total + value; }, 0);
}

function average(distribution: number[]): number {
  return sum(distribution.map(function weighted(chance, crafts) { return chance * crafts; }));
}

function rounded(value: number, places: number): number {
  return Math.round(value * 10 ** places) / 10 ** places;
}

test("the crafts a step needs spread around the planned average, and the low end is a count you need 3 times in 4", function spreadsCrafts() {
  const cod = craftsDistribution(COD, 225, 230, 0);
  assert.equal(rounded(sum(cod), 4), 1);
  assert.equal(rounded(average(cod), 2), 91.33);
  assert.equal(lowEnd(cod, 0.25), 57);
  assert.equal(rounded(expectedLeftover(cod, 92), 1), 18.5);
  const yellowtail = craftsDistribution(YELLOWTAIL, 230, 300, 0);
  assert.equal(rounded(average(yellowtail), 2), 114.81);
  assert.equal(lowEnd(yellowtail, 0.25), 106);
  assert.equal(rounded(expectedLeftover(yellowtail, 115), 2), 5.26);
});

test("an orange step needs exactly one craft a point", function orangeIsExact() {
  const distribution = craftsDistribution(YELLOWTAIL, 230, 240, 0);
  assert.equal(distribution[10], 1);
  assert.equal(expectedLeftover(distribution, 10), 0);
});

test("Working Overtime makes a step need fewer crafts", function overtimeNeedsFewer() {
  assert.ok(average(craftsDistribution(COD, 225, 230, 0.2)) < average(craftsDistribution(COD, 225, 230, 0)));
});

test("a step is bought in two batches only when buying the planned count up front would leave 2g or more over on average", function batchesOnlyCostlySteps() {
  window.FOREVER_RECIPE_LEVELS = { 1: COD, 2: YELLOWTAIL };
  assert.equal(firstBatch(stepOf(1, 225, 230, 92, 460), 0), null);
  assert.equal(firstBatch(stepOf(2, 230, 300, 115, 5635), 0), 106);
  assert.equal(firstBatch(stepOf(2, 230, 300, 115, 300), 0), null);
});

test("a step whose every craft gives a point, or whose recipe has no levels, is bought at once", function sureStepsAtOnce() {
  window.FOREVER_RECIPE_LEVELS = { 2: YELLOWTAIL };
  assert.equal(firstBatch(stepOf(2, 230, 265, 35, 1000000), 0), null);
  assert.equal(firstBatch(stepOf(3, 230, 300, 115, 1000000), 0), null);
});
