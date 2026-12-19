import test from "node:test";
import assert from "node:assert/strict";
import { recipeSpellsLua, recipeSpellsBySkillLine } from "../tools/build-recipe-spells.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";

function recipeOf(id: number, profession: string): Recipe {
  return { id: id, profession: profession, itemId: null, quantity: 1, reagents: [] };
}

test("each recipe is listed under its profession's skill line as its spell and recipe ID, in recipe order", function listsRecipesBySkillLine() {
  const recipes = [recipeOf(2149, "Leatherworking"), recipeOf(2152, "Leatherworking"), recipeOf(1535, "Cooking"), recipeOf(900, "Leatherworking")];
  const abilities = [
    { ID: "2152", Spell: "2153", SkillLine: "165" },
    { ID: "2149", Spell: "2149", SkillLine: "165" },
    { ID: "1535", Spell: "2538", SkillLine: "185" },
    { ID: "900", Spell: "0", SkillLine: "165" }
  ];
  const groups = recipeSpellsBySkillLine(recipes, abilities);
  assert.deepEqual(Array.from(groups.entries()), [[165, [[2149, 2149], [2153, 2152]]], [185, [[2538, 1535]]]]);
});

test("a recipe of a profession without a skill line, or missing from the game files, is left out", function leavesOutUnknownRecipes() {
  const groups = recipeSpellsBySkillLine([recipeOf(5, "Jewelcrafting"), recipeOf(6, "Tailoring")], [{ ID: "5", Spell: "50", SkillLine: "755" }]);
  assert.equal(groups.size, 0);
});

test("the recipe spell list is Lua with ten pairs to a line and Windows line endings", function writesLua() {
  const pairs: [number, number][] = [];
  for (let index = 1; index <= 11; index += 1) {
    pairs.push([index * 10, index]);
  }
  const lua = recipeSpellsLua(new Map([[197, pairs]]));
  assert.equal(lua, [
    "UpgradinatorRecipeSpells = {",
    "  [197] = {",
    "    10, 1, 20, 2, 30, 3, 40, 4, 50, 5, 60, 6, 70, 7, 80, 8, 90, 9, 100, 10,",
    "    110, 11,",
    "  },",
    "}",
    ""
  ].join("\r\n"));
});
