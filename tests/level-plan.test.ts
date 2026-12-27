import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { bestStart, PLAN_END, planTo, spansStartingWith, stretchesAtAnyLevel, stretchesOf, worthOfStart } from "../web/src/level-plan.ts";
import type { Choice } from "../web/src/level-plan.ts";

interface Named extends Choice {
  name: string;
}

function choice(name: string, wornFrom: number, value: number, fields?: Partial<Choice>): Named {
  return Object.assign({ name: name, wornFrom: wornFrom, wornUntil: PLAN_END, value: value, price: 0, shortestWear: 0 }, fields);
}

function planOf(level: number, choices: Named[]): string[] {
  const plan = planTo(PLAN_END, level, stretchesOf(choices));
  return spansStartingWith(plan, plan.spans[level]).map(function textOf(span) {
    return span.choice.name + " " + span.from + " to " + span.until;
  });
}

test("a plan wears the best choice at each level", function wearsTheBest() {
  assert.deepEqual(planOf(20, [choice("cap", 20, 5), choice("hood", 25, 8), choice("crown", 40, 9)]), ["cap 20 to 25", "hood 25 to 40", "crown 40 to 61"]);
});

test("a choice is worn only when it adds more over its levels than its price", function weighsPrices() {
  function planAt(price: number): string[] {
    return planOf(20, [choice("bare", 20, 0), choice("cap", 20, 5, { price: price }), choice("hood", 25, 8)]);
  }
  assert.deepEqual(planAt(24.9), ["cap 20 to 25", "hood 25 to 61"]);
  assert.deepEqual(planAt(25.1), ["bare 20 to 25", "hood 25 to 61"]);
});

test("level 60 counts as ten levels, since nothing replaces gear there", function countsTheLastLevel() {
  assert.deepEqual(planOf(60, [choice("bare", 60, 0), choice("cap", 50, 5, { wornFrom: 60, price: 49.9 })]), ["cap 60 to 61"]);
  assert.deepEqual(planOf(60, [choice("bare", 60, 0), choice("cap", 50, 5, { wornFrom: 60, price: 50.1 })]), ["bare 60 to 61"]);
});

test("a choice with a shortest wear is left out when something better comes sooner, instead of making that wait", function keepsShortestWear() {
  function planWith(level: number): string[] {
    return planOf(20, [choice("bare", 20, 0), choice("cap", 20, 100, { shortestWear: 3 }), choice("hood", level, 200)]);
  }
  assert.deepEqual(planWith(22), ["bare 20 to 22", "hood 22 to 61"]);
  assert.deepEqual(planWith(23), ["cap 20 to 23", "hood 23 to 61"]);
  assert.deepEqual(planOf(59, [choice("bare", 59, 0), choice("cap", 59, 100, { shortestWear: 3 })]), ["cap 59 to 61"], "up to 60 it always lasts long enough");
});

test("when a choice ends, one that could be worn before takes over", function fallsBack() {
  assert.deepEqual(planOf(20, [choice("cap", 20, 5), choice("hood", 21, 8, { wornUntil: 30 }), choice("scarf", 23, 6)]), ["cap 20 to 21", "hood 21 to 30", "scarf 30 to 61"]);
});

test("of equal plans the one that changes last is taken", function keepsWhatItHas() {
  assert.deepEqual(planOf(20, [choice("cap", 20, 5), choice("hood", 30, 5)]), ["cap 20 to 61"]);
});

test("a plan up to a level can start later with something that could be worn before", function startsLate() {
  const choices = [choice("cap", 20, 5), choice("hood", 28, 8)];
  const plan = planTo(30, 20, stretchesOf(choices));
  const start = bestStart(plan, 25, stretchesAtAnyLevel(choices));
  assert.deepEqual(spansStartingWith(plan, start).map(function textOf(span) { return [span.choice.name, span.from, span.until]; }), [["cap", 25, 28], ["hood", 28, 30]]);
  assert.equal(worthOfStart(plan, start), 31);
  assert.equal(worthOfStart(plan, bestStart(plan, 25, stretchesOf(choices))), -Infinity, "nothing new at 25");
});
