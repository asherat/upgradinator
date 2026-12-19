import test from "node:test";
import assert from "node:assert/strict";
import { recipeSpellsLua } from "../tools/build-recipe-spells.ts";
import type { SpellPair } from "../tools/build-recipe-spells.ts";
import { dueText, parseRecipeSpellsLua, recipeSpellDifferences } from "../tools/check-recipe-spells-due.ts";

function groupsOf(entries: [number, SpellPair[]][]): Map<number, SpellPair[]> {
  return new Map(entries);
}

const TAILORING: [number, SpellPair[]] = [197, [[2963, 2963], [2964, 2964]]];
const COOKING: [number, SpellPair[]] = [185, [[2538, 1535]]];

test("the shipped list reads back as the builder wrote it, with Windows or plain line endings", function readsTheShippedList() {
  const groups = groupsOf([COOKING, TAILORING]);
  const lua = recipeSpellsLua(groups);
  assert.ok(lua.includes("\r\n"));
  assert.deepEqual(Array.from(parseRecipeSpellsLua(lua).entries()), Array.from(groups.entries()));
  assert.deepEqual(Array.from(parseRecipeSpellsLua(lua.split("\r\n").join("\n")).entries()), Array.from(groups.entries()));
});

test("a list that matches the game files is not due", function matchingListIsNotDue() {
  const groups = groupsOf([COOKING, TAILORING]);
  assert.deepEqual(recipeSpellDifferences(groups, parseRecipeSpellsLua(recipeSpellsLua(groups))), []);
});

test("a recipe the game files have and the list lacks is to add, under its profession", function addedRecipe() {
  const shipped = groupsOf([COOKING, TAILORING]);
  const expected = groupsOf([COOKING, [197, [[2963, 2963], [2964, 2964], [3914, 3914]]], [129, [[3275, 1838]]]]);
  const differences = recipeSpellDifferences(expected, shipped);
  assert.deepEqual(differences, [{ skillLine: 129, added: [1838], removed: [] }, { skillLine: 197, added: [3914], removed: [] }]);
  const text = dueText(differences);
  assert.ok(text.includes("- First Aid: 1 to add (recipe 1838)"));
  assert.ok(text.includes("- Tailoring: 1 to add (recipe 3914)"));
  assert.ok(text.includes("node tools/build-recipe-spells.ts"));
});

test("a recipe gone from the game files, or with a new spell, is to remove", function removedRecipe() {
  const shipped = groupsOf([COOKING, TAILORING]);
  const expected = groupsOf([[185, [[9999, 1535]]], [197, [[2963, 2963]]]]);
  const differences = recipeSpellDifferences(expected, shipped);
  assert.deepEqual(differences, [{ skillLine: 185, added: [1535], removed: [1535] }, { skillLine: 197, added: [], removed: [2964] }]);
  assert.ok(dueText(differences).includes("- Tailoring: 1 to remove (recipe 2964)"));
});

test("only the first five recipes of a change are named", function namesAFew() {
  const pairs: SpellPair[] = [];
  for (let recipeId = 1; recipeId <= 7; recipeId += 1) {
    pairs.push([recipeId, recipeId]);
  }
  const text = dueText(recipeSpellDifferences(groupsOf([[197, pairs]]), groupsOf([])));
  assert.ok(text.includes("7 to add (recipe 1, 2, 3, 4, 5, …)"));
});
