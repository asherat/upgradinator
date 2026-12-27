import test from "node:test";
import assert from "node:assert/strict";
import { gameDataProblems, gameDataSummary, otherData } from "../tools/check-game-data.ts";
import type { GameData } from "../tools/check-game-data.ts";
import { sampleItem } from "./helpers/fixtures.ts";

function gameData(itemCount: number, reagents: [number, number][]): GameData {
  const items = [];
  for (let id = 1; id <= itemCount; id += 1) {
    items.push(sampleItem({ id: id }));
  }
  return {
    items: items,
    recipes: [{ id: 7, profession: "Tailoring", itemId: 100, quantity: 1, reagents: reagents }],
    craftingItems: { 100: { name: "Shirt", quality: "COMMON", icon: 1 }, 2589: { name: "Linen Cloth", quality: "COMMON", icon: 2 } },
    others: {}
  };
}

test("rebuilt game data that holds together passes, with a short summary of what changed", function passesSoundData() {
  const before = gameData(100, [[2589, 2]]);
  const now = gameData(97, [[2589, 2]]);
  assert.deepEqual(gameDataProblems(now, before), []);
  assert.equal(gameDataSummary(now, before), "Items 97 (-3), Recipes 1 (0), Crafting items 2 (0), Items with a source 0 (0), Items with stats 0 (0), Items with armor 0 (0), Quest rewards 0 (0), Crafted items 0 (0), Reagents crafting-items.js lacks 0 (0)");
  assert.deepEqual(gameDataProblems(now, null), []);
});

test("a reagent of no quantity, a reagent nobody lists, a recipe that makes nothing and a repeated item are problems", function findsBrokenRecords() {
  const now = gameData(3, [[2589, 0], [4306, 1]]);
  now.recipes[0].quantity = 0;
  now.items.push(sampleItem({ id: 2 }));
  assert.deepEqual(gameDataProblems(now, null), [
    "Recipe 7 needs 0 of item 2589.",
    "Recipe 7 needs item 4306, which crafting-items.js doesn't list.",
    "Recipe 7 makes 0 items.",
    "Item 2 is listed more than once."
  ]);
});

test("a reagent crafting-items.js already lacked before is reported once, not as a new problem", function knownGapsStay() {
  const before = gameData(3, [[2589, 1], [4306, 1]]);
  assert.deepEqual(gameDataProblems(gameData(3, [[2589, 1], [4306, 1]]), before), []);
  assert.equal(gameDataSummary(gameData(3, [[2589, 1], [4306, 1]]), before), "Items 3 (0), Recipes 1 (0), Crafting items 2 (0), Items with a source 0 (0), Items with stats 0 (0), Items with armor 0 (0), Quest rewards 0 (0), Crafted items 0 (0), Reagents crafting-items.js lacks 1 (0)");
  assert.deepEqual(gameDataProblems(gameData(3, [[2589, 1], [4306, 1], [4307, 1]]), before), ["Recipe 7 needs item 4307, which crafting-items.js doesn't list."]);
});

test("losing more than 5% of the items, recipes or crafting items since the last data is a problem", function findsLargeDrops() {
  const before = gameData(100, [[2589, 2]]);
  assert.deepEqual(gameDataProblems(gameData(94, [[2589, 2]]), before), ["Items fell from 100 to 94."]);
  const noRecipes = gameData(100, [[2589, 2]]);
  noRecipes.recipes = [];
  assert.deepEqual(gameDataProblems(noRecipes, before), ["Recipes fell from 1 to 0."]);
  assert.deepEqual(gameDataProblems(gameData(0, [[2589, 2]]), null), ["items.js has no items."]);
});

test("losing more than 5% of the quest rewards, or of another data file's records, is a problem though the items stay", function findsThinnedData() {
  function withQuestRewards(count: number, eliteQuests: number): GameData {
    const data = gameData(100, [[2589, 2]]);
    for (let index = 0; index < count; index += 1) {
      data.items[index].sources = [{ type: "quest", questId: index + 1, quest: "A Quest", zone: "Elwynn Forest" }];
    }
    data.others = { "Elite quests": eliteQuests };
    return data;
  }
  const before = withQuestRewards(40, 100);
  assert.deepEqual(gameDataProblems(withQuestRewards(39, 96), before), []);
  assert.deepEqual(gameDataProblems(withQuestRewards(30, 100), before), ["Items with a source fell from 40 to 30.", "Quest rewards fell from 40 to 30."]);
  assert.deepEqual(gameDataProblems(withQuestRewards(40, 90), before), ["Elite quests fell from 100 to 90."]);
  const noFile = withQuestRewards(40, 100);
  noFile.others = {};
  assert.deepEqual(gameDataProblems(noFile, before), ["Elite quests fell from 100 to 0."]);
});

test("enchants count three times: all of them, those with a value, and the recipes and kits that give one", function countsEnchants() {
  const enchants = {
    effects: { 247: { text: "Agility +3", stats: { AGILITY: 3 } }, 911: { text: "Minor Speed Increase" }, 8484: { text: "Stamina +3, Armor +24", stats: { STAMINA: 3 }, armor: 24 } },
    recipes: { 4364: [247, 0], 7669: [911, 1] },
    items: { 4265: { enchant: 8484, fits: 2, requiredLevel: 20 } },
    fits: [[{ slots: ["WRIST"] }], [{ slots: ["FEET"] }], [{ slots: ["CHEST"] }]]
  };
  function onlyEnchants(fileName: string): string | null {
    if (fileName !== "enchants.js") {
      return null;
    }
    return "window.FOREVER_ENCHANTS = " + JSON.stringify(enchants) + ";";
  }
  assert.deepEqual(otherData(onlyEnchants), { "Enchants": 3, "Enchants with a value": 2, "Enchanting recipes and kits": 3 });
});

test("items that lost their stats or armor are a problem though the items stay", function findsEmptiedItems() {
  const before = gameData(100, [[2589, 2]]);
  for (const item of before.items) {
    item.stats = { STAMINA: 5 };
    item.armor = 40;
  }
  assert.deepEqual(gameDataProblems(gameData(100, [[2589, 2]]), before), ["Items with stats fell from 100 to 0.", "Items with armor fell from 100 to 0."]);
});
