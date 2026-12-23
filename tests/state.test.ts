import test from "node:test";
import assert from "node:assert/strict";
import { computed, isReactive } from "vue";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { STORAGE_KEYS, knowsRecipe, loadState, professionOf, snapshotOf, state } from "../web/src/state.ts";
import { HANDLE_DATABASE_NAME, HANDLE_DATABASE_VERSION, HANDLE_STORE_NAME, WOW_FOLDER_KEY } from "../web/src/wow-folder.ts";
import type { Candidate, UpgradeOptions } from "../web/src/types.ts";

function sampleOptions(): UpgradeOptions {
  const best: Candidate = {
    item: { id: 1, name: "Sample", quality: "UNCOMMON", slot: "HEAD", itemSubclass: "Leather", stats: {}, effects: [] },
    availableLevel: 40, routeLeg: null, gain: 1
  };
  return { slotDefinition: { key: "HEAD", label: "Head", column: "left", itemSlots: ["HEAD"] }, best: best, quicker: null, onTheWay: null, priority: 1 };
}

test("game data stays raw in the store but still updates what reads it", function keepsGameDataRaw() {
  resetPlanner();
  let runs = 0;
  const itemCount = computed(function countItems() {
    runs += 1;
    if (state.questie === null) {
      return 0;
    }
    return Object.keys(state.questie.items).length;
  });
  assert.equal(itemCount.value, 0);
  const questie = questieDetails({ items: { 1: questieItem([]), 2: questieItem([]) } });
  state.questie = questie;
  assert.equal(itemCount.value, 2);
  assert.equal(state.questie, questie);
  assert.equal(isReactive(state.questie), false);
  state.tsm = tsmPrices({});
  state.upgradeOptions = [sampleOptions()];
  assert.equal(isReactive(state.tsm), false);
  assert.equal(isReactive(state.upgradeOptions), false);
  assert.equal(runs, 2);
});

test("settings stay deeply reactive, so edits in place update what reads them", function keepsSettingsReactive() {
  const { character } = resetPlanner();
  const hiddenCount = computed(function countHidden() {
    return state.settings.characters[0].hiddenItemIds?.length;
  });
  assert.equal(hiddenCount.value, 0);
  state.settings.characters[0].hiddenItemIds?.push(7);
  assert.equal(hiddenCount.value, 1);
  assert.equal(character.slug, state.settings.characters[0].slug);
});

test("answers profession questions about a character's snapshot", function answersProfessionQuestions() {
  const { character, snapshot } = resetPlanner();
  snapshot.professions = [{ name: "Tailoring", skillPoints: 120, recipeIds: [2359] }];
  assert.deepEqual(snapshotOf(character), snapshot);
  assert.equal(snapshotOf(null), null);
  assert.equal(professionOf(snapshot, "Tailoring")?.skillPoints, 120);
  assert.equal(professionOf(snapshot, "Alchemy"), null);
  assert.equal(knowsRecipe(snapshot, "Tailoring", 2359), true);
  assert.equal(knowsRecipe(snapshot, "Tailoring", 1), false);
  assert.equal(knowsRecipe(snapshot, "Alchemy", 2359), false);
});

test("stored settings that skip or route through a split instance load with its parts' names", function renamesStoredInstances() {
  resetPlanner();
  const saved = { characters: [{ slug: "old-hero", displayName: "Old Hero", skippedDungeons: ["Blackrock Spire"], route: { startLevel: 50, legs: [{ zone: null, toLevel: 55, removedZones: ["Dire Maul"] }, { zone: "Dire Maul", toLevel: 58 }] } }], selectedCharacterSlug: "old-hero", lookaheadLevels: 3 };
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
  loadState();
  const character = state.settings.characters[0];
  assert.deepEqual(character.skippedDungeons, ["Lower Blackrock Spire", "Upper Blackrock Spire"]);
  assert.deepEqual(character.route?.legs.map(function zoneOf(leg) { return leg.zone; }), [null, "Dire Maul (East)"]);
  assert.deepEqual(character.route?.legs[0].removedZones, ["Dire Maul (East)", "Dire Maul (North)", "Dire Maul (West)"]);
  localStorage.clear();
});

test("the names players' settings and folder access are stored under never change", function storageNamesStay() {
  assert.deepEqual(STORAGE_KEYS, { settings: "upgradinator.settings", addonCharacters: "upgradinator.addonCharacters", crafting: "upgradinator.crafting" });
  assert.deepEqual([HANDLE_DATABASE_NAME, HANDLE_DATABASE_VERSION, HANDLE_STORE_NAME, WOW_FOLDER_KEY], ["upgradinatorFiles", 1, "handles", "wowFolder"]);
});
