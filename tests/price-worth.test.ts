import test from "node:test";
import assert from "node:assert/strict";
import { fewestPoints, kitPoints, overLevels, paidPoints } from "../web/src/price-worth.ts";

const GOLD = 10000;

test("a price asks for 1.5 of the main stat, and 1.5 for every gold, over ten levels", function asksForMainStat() {
  const caster = { MAIN_STAT_POINTS: 1 };
  assert.equal(fewestPoints(caster), 1.5);
  assert.deepEqual([paidPoints(GOLD, caster), paidPoints(3 * GOLD, caster)], [3, 6]);
  assert.equal(overLevels(paidPoints(3 * GOLD, caster)), 60);
  assert.deepEqual([paidPoints(null, caster), paidPoints(0, caster)], [0, 0], "what costs nothing asks for nothing");
});

test("a kit or scope asks for half of the fixed part, and for as much for its price", function asksLessForKits() {
  const caster = { MAIN_STAT_POINTS: 1 };
  assert.equal(kitPoints(0, caster), 0.75);
  assert.equal(kitPoints(GOLD, caster), 2.25);
  assert.equal(kitPoints(3 * GOLD, caster) - kitPoints(GOLD, caster), paidPoints(3 * GOLD, caster) - paidPoints(GOLD, caster));
});

test("a spec whose main stat scores three times as much must gain three times the points", function scalesWithMainStat() {
  assert.equal(paidPoints(2 * GOLD, { MAIN_STAT_POINTS: 3 }), 3 * paidPoints(2 * GOLD, { MAIN_STAT_POINTS: 1 }));
});
