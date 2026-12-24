import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { MAKING_PLAN_LABEL, otherTabsSaved, planning, planningLabel, whilePlanning } from "../web/src/ui/planning.ts";

if (globalThis.requestAnimationFrame === undefined) {
  globalThis.requestAnimationFrame = function nextFrame(callback: FrameRequestCallback): number {
    return Number(setTimeout(callback, 0));
  };
}

test("while a plan is made, its button says so and every plan button waits, then it's back to normal", async function labelsWhilePlanning() {
  const seen: [boolean, string, string][] = [];
  await whilePlanning("form", function makePlan() {
    seen.push([planning.busy, planningLabel("form", "Make a plan"), planningLabel("hint", "Make a new plan")]);
  });
  assert.deepEqual(seen, [[true, MAKING_PLAN_LABEL, "Make a new plan"]]);
  assert.equal(planning.busy, false);
  assert.equal(planningLabel("form", "Make a plan"), "Make a plan");
});

test("a second click while a plan is being made does nothing", async function ignoresSecondClick() {
  const made: string[] = [];
  const first = whilePlanning("form", function makeFirst() {
    made.push("first");
  });
  await whilePlanning("skip:7", function makeSecond() {
    made.push("second");
  });
  await first;
  assert.deepEqual(made, ["first"]);
});

test("the buttons wait until a plan is saved, not only worked out", async function waitsForTheSave() {
  const seen: boolean[] = [];
  await whilePlanning("form", async function makePlan() {
    await otherTabsSaved();
    seen.push(planning.busy);
  });
  assert.deepEqual([seen, planning.busy], [[true], false]);
});

test("a plan that fails still frees the buttons, also when it fails while saving, and the error goes on to the page", async function freesButtonsOnFailure() {
  await assert.rejects(whilePlanning("form", function failToPlan() {
    throw new Error("no prices");
  }), /no prices/);
  await assert.rejects(whilePlanning("form", async function failToSave() {
    await otherTabsSaved();
    throw new Error("not saved");
  }), /not saved/);
  assert.equal(planning.busy, false);
  assert.equal(planning.key, "");
});
