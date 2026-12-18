import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { anyRecipeById, bySharedTrainer, recipeById, recipeTrainerIds } from "../web/src/profession-recipes.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";

function recipe(id: number, profession: string): Recipe {
  return { id: id, profession: profession, itemId: id * 10, quantity: 1, reagents: [] };
}

test("finds a recipe by its ID within its profession, only when it has levels", function findsARecipeById() {
  window.FOREVER_RECIPES = [recipe(1, "Tailoring"), recipe(2, "Tailoring"), recipe(3, "Alchemy")];
  window.FOREVER_RECIPE_LEVELS = { 1: [1, 30, 45, 60], 3: [1, 20, 30, 40] };
  assert.equal(recipeById("Tailoring", 1)?.id, 1);
  assert.equal(recipeById("Tailoring", 2), null);
  assert.equal(recipeById("Tailoring", 3), null);
  assert.equal(recipeById("Alchemy", 3)?.id, 3);
  assert.equal(recipeById("Alchemy", 4), null);
});

test("finding a recipe by ID follows new recipes and new levels", function followsNewRecipes() {
  window.FOREVER_RECIPES = [recipe(1, "Tailoring")];
  window.FOREVER_RECIPE_LEVELS = { 1: [1, 30, 45, 60] };
  assert.equal(recipeById("Tailoring", 1)?.profession, "Tailoring");
  window.FOREVER_RECIPES = [recipe(1, "Alchemy")];
  assert.equal(recipeById("Tailoring", 1), null);
  assert.equal(recipeById("Alchemy", 1)?.profession, "Alchemy");
  window.FOREVER_RECIPE_LEVELS = {};
  assert.equal(recipeById("Alchemy", 1), null);
});

test("finding any recipe by its ID follows new recipes, with or without levels", function anyRecipeFollowsNewRecipes() {
  window.FOREVER_RECIPES = [recipe(1, "Tailoring")];
  window.FOREVER_RECIPE_LEVELS = {};
  assert.equal(anyRecipeById(1)?.profession, "Tailoring");
  window.FOREVER_RECIPES = [recipe(1, "Alchemy"), recipe(2, "Alchemy")];
  assert.equal(anyRecipeById(1)?.profession, "Alchemy");
  assert.equal(anyRecipeById(2)?.id, 2);
  assert.equal(anyRecipeById(3), null);
});

test("recipes share a group while one trainer teaches them all; one every trainer teaches joins any group", function groupsBySharedTrainer() {
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, recipeTrainers: { 1: [5, 6], 2: [6], 3: [7], 5: [] }, everyTrainerRecipes: [4] };
  const groups = bySharedTrainer([{ recipeId: 1 }, { recipeId: 4 }, { recipeId: 3 }, { recipeId: 2 }, { recipeId: 5 }], recipeTrainerIds);
  assert.deepEqual(groups.map(function idsOf(group) {
    return [group.lessons.map(function idOf(lesson) { return lesson.recipeId; }), group.trainers];
  }), [[[1, 4, 2], [6]], [[3], [7]], [[5], []]]);
  assert.deepEqual(bySharedTrainer([{ recipeId: 4 }], recipeTrainerIds)[0].trainers, null);
  window.FOREVER_TRAINING_COSTS = undefined;
});

test("a recipe's trainers are its list, none to name when every trainer teaches it, and an empty list when they're unknown", function recipeTrainerLists() {
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, recipeTrainers: { 1: [5, 6] }, everyTrainerRecipes: [4] };
  assert.deepEqual(recipeTrainerIds(1), [5, 6]);
  assert.equal(recipeTrainerIds(4), null);
  assert.deepEqual(recipeTrainerIds(9), []);
  window.FOREVER_TRAINING_COSTS = undefined;
});
