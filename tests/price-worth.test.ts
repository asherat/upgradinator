import test from "node:test";
import assert from "node:assert/strict";
import { fewestPoints, kitPoints, overLevels, paidPoints } from "../web/src/price-worth.ts";

const GOLD = 10000;
const LEVEL = 20;

test("a price asks for 1.5 of the main stat, and 1.5 for every gold, over ten levels", function asksForMainStat() {
  const caster = { MAIN_STAT_POINTS: 1 };
  assert.equal(fewestPoints(caster, LEVEL), 1.5);
  assert.deepEqual([paidPoints(GOLD, caster, LEVEL), paidPoints(3 * GOLD, caster, LEVEL)], [3, 6]);
  assert.equal(overLevels(paidPoints(3 * GOLD, caster, LEVEL)), 60);
  assert.deepEqual([paidPoints(null, caster, LEVEL), paidPoints(0, caster, LEVEL)], [0, 0], "what costs nothing asks for nothing");
});

test("a kit or scope asks for half of the fixed part, and for as much for its price", function asksLessForKits() {
  const caster = { MAIN_STAT_POINTS: 1 };
  assert.equal(kitPoints(0, caster, LEVEL), 0.75);
  assert.equal(kitPoints(GOLD, caster, LEVEL), 2.25);
  assert.equal(kitPoints(3 * GOLD, caster, LEVEL) - kitPoints(GOLD, caster, LEVEL), paidPoints(3 * GOLD, caster, LEVEL) - paidPoints(GOLD, caster, LEVEL));
});

test("a spec whose main stat scores three times as much must gain three times the points", function scalesWithMainStat() {
  assert.equal(paidPoints(2 * GOLD, { MAIN_STAT_POINTS: 3 }, LEVEL), 3 * paidPoints(2 * GOLD, { MAIN_STAT_POINTS: 1 }, LEVEL));
});

test("below level 20 the fixed part is smaller, as gear gives less there; the gold asks for as much at every level", function asksLessAtLowLevels() {
  const caster = { MAIN_STAT_POINTS: 1 };
  assert.deepEqual([5, 10, 20, 60].map(function barAt(level) { return fewestPoints(caster, level); }), [0.375, 0.75, 1.5, 1.5]);
  assert.deepEqual([paidPoints(GOLD, caster, 10), kitPoints(GOLD, caster, 10)], [2.25, 1.875]);
});
