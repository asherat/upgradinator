import test from "node:test";
import assert from "node:assert/strict";
import { hasTooManyMismatches, recipeData } from "../tools/build-recipe-levels.ts";
import type { GameRecipeFiles, WowheadRecipes } from "../tools/build-recipe-levels.ts";
import type { WagoRow } from "../tools/wago.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";

const ENGINEERING = "202";

function ability(id: number, spell: number, yellow: number, grey: number, acquireMethod?: string): WagoRow {
  return { ID: String(id), Spell: String(spell), SkillLine: ENGINEERING, TrivialSkillLineRankLow: String(yellow), TrivialSkillLineRankHigh: String(grey), AcquireMethod: acquireMethod || "0" };
}

function recipe(id: number, itemId: number, teachingItemId?: number): Recipe {
  return { id: id, profession: "Engineering", itemId: itemId, quantity: 1, reagents: [], teachingItemId: teachingItemId };
}

const FILES: GameRecipeFiles = {
  abilities: [
    ability(100, 1000, 40, 60),
    ability(101, 1001, 245, 265),
    ability(102, 1002, 30, 50, "1"),
    ability(103, 1003, 150, 170),
    ability(104, 1004, 200, 220),
    { ID: "105", Spell: "1005", SkillLine: "333", TrivialSkillLineRankLow: "0", TrivialSkillLineRankHigh: "0", AcquireMethod: "0" }
  ],
  items: [{ ID: "7192", RequiredSkillRank: "130" }],
  spellNames: [{ ID: "1004", Name_lang: "Goblin Mining Charge" }]
};

const RECIPES: Recipe[] = [recipe(100, 5000), recipe(101, 7189, 7192), recipe(102, 5002), recipe(103, 5003), recipe(104, 5004)];

const CRAFTING_ITEMS: Window["FOREVER_CRAFTING_ITEMS"] = { 5000: { name: "Bolt", quality: "COMMON", icon: null }, 7189: { name: "Goblin Rocket Boots", quality: "RARE", icon: null }, 5002: { name: "Copper Tube", quality: "COMMON", icon: null }, 5003: { name: "Flare", quality: "COMMON", icon: null }, 16072: { name: "Expert Cookbook", quality: "COMMON", icon: null, teachesRank: [185, 3] }, 16083: { name: "Expert Fishing - The Bass and You", quality: "COMMON", icon: null, teachesRank: [356, 3] } };

const WOWHEAD: WowheadRecipes = {
  ranks: { Engineering: { Apprentice: 10 } },
  rankTrainers: { Engineering: { Journeyman: [5174, 11017], Expert: [11017] } },
  recipeTrainers: { 1000: [11017, 5174], 1003: [11017], 2000: [5174] },
  recipes: {
    1000: { colors: [20, 40, 50, 60], learnedAt: 20, trainingCost: 100, source: [6] },
    1001: { colors: [225, 245, 255, 265], learnedAt: 225, trainingCost: 0, source: [2] },
    1003: { colors: [0, 150, 160, 170], learnedAt: 150, trainingCost: 0, source: [2] }
  }
};

test("a trainer recipe starts at Wowhead's orange and costs Wowhead's fee; yellow and grey come from the game files", function aTrainerRecipeStartsAtOrange() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.levels["100"], [20, 40, 50, 60]);
  assert.equal(data.recipeCosts["100"], 100);
});

test("a recipe keeps the trainers Wowhead says teach it, and one every trainer of its profession teaches is listed as such", function recipeTrainers() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.recipeTrainers, { 103: [11017] });
  assert.deepEqual(data.everyTrainerRecipes, [100]);
});

test("a recipe Wowhead names no trainer for is in neither list, so its trainers count as unknown", function unknownTrainers() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, Object.assign({}, WOWHEAD, { recipeTrainers: { 1003: [11017] } }));
  assert.deepEqual(data.recipeTrainers, { 103: [11017] });
  assert.deepEqual(data.everyTrainerRecipes, []);
});

test("a recipe with a pattern is learned at the pattern's required skill and is never left out as untaught", function aPatternRecipeIsLearnedAtItsSkill() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.levels["101"], [130, 245, 255, 265]);
  assert.equal(data.notFromTrainers.includes(101), false);
});

test("a recipe that comes with the profession starts at 1, and one Wowhead doesn't list starts at yellow", function aProfessionRecipeStartsAtOne() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.levels["102"], [1, 30, 40, 50]);
  assert.deepEqual(data.levels["104"], [200, 200, 210, 220]);
  assert.equal(data.levels["105"], undefined);
});

test("a recipe without a pattern or fee that Wowhead says comes from elsewhere is one no trainer teaches", function aRecipeNoTrainerTeaches() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.notFromTrainers, [102, 103, 104]);
});

test("a recipe Wowhead gives no source for is one no trainer teaches, unless a trainer is known", function aRecipeWithoutSource() {
  const noSource = { colors: [0, 200, 210, 220], learnedAt: 200, trainingCost: 0, source: [] };
  const recipes = Object.assign({}, WOWHEAD.recipes, { 1004: noSource, 10841: noSource });
  const files = Object.assign({}, FILES, { abilities: FILES.abilities.concat([ability(106, 10841, 240, 300)]) });
  const data = recipeData(RECIPES.concat([recipe(106, 5006)]), CRAFTING_ITEMS, files, Object.assign({}, WOWHEAD, { recipes: recipes }));
  assert.deepEqual(data.notFromTrainers, [102, 103, 104]);
  assert.deepEqual(data.recipeTrainers["106"], [12920, 12939]);
});

test("a recipe whose product isn't a known item is named after its spell", function aRecipeNamedAfterItsSpell() {
  assert.deepEqual(recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD).names, { 104: "Goblin Mining Charge" });
});

test("a crafting item that teaches a planned profession's rank is that rank's book", function rankBooks() {
  assert.deepEqual(recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD).rankBooks, { Cooking: { Expert: 16072 } });
});

test("too many recipes that disagree with the game files on yellow or grey mean Wowhead's data is out of date", function tooManyMismatches() {
  const data = recipeData(RECIPES, CRAFTING_ITEMS, FILES, WOWHEAD);
  assert.deepEqual(data.check, { compared: 3, mismatched: 0, withoutLearnLevel: 2 });
  assert.equal(hasTooManyMismatches(data.check), false);
  assert.equal(hasTooManyMismatches({ compared: 100, mismatched: 6, withoutLearnLevel: 0 }), true);
  assert.equal(hasTooManyMismatches({ compared: 0, mismatched: 0, withoutLearnLevel: 9 }), true);
});
