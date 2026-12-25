import test from "node:test";
import assert from "node:assert/strict";

import { laterItemIds, laterItemsProblem } from "../tools/build-later-items.ts";
import { simulatorPhase } from "../tools/wowsims.ts";

test("lists our gear the simulator says can't be had yet", function listsLaterGear() {
  const database = { items: [{ id: 30, phase: 2 }, { id: 10, phase: 2 }, { id: 20, phase: 1 }, { id: 40, phase: 2 }, { id: 50 }] };
  assert.deepEqual(laterItemIds(database, new Set([10, 20, 30, 50]), 1), [10, 30]);
  assert.deepEqual(laterItemIds(database, new Set([10, 20, 30, 50]), 2), []);
});

test("a database without phases or with far too many later items is refused, so a changed format never empties the gear page", function refusesOddLists() {
  const database = { items: [{ id: 10, phase: 1 }, { id: 20 }] };
  assert.match(laterItemsProblem({ items: [{ id: 10 }, { id: 20 }] }, 0, 100) || "", /no item a phase/);
  assert.match(laterItemsProblem(database, 26, 100) || "", /26 of 100/);
  assert.equal(laterItemsProblem(database, 25, 100), null);
});

test("no later items is right once the last phase has opened", function acceptsTheLastPhase() {
  assert.equal(laterItemsProblem({ items: [{ id: 10, phase: 2 }] }, 0, 100), null);
});

test("the current phase is the one the data builder uses", function readsPhase() {
  assert.ok(Number.isInteger(simulatorPhase()) && simulatorPhase() >= 1);
});
