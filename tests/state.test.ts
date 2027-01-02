import test from "node:test";
import assert from "node:assert/strict";
import { computed, isReactive } from "vue";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { STORAGE_KEYS, knowsRecipe, loadState, professionOf, saveSettings, snapshotOf, state } from "../web/src/state.ts";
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

test("a damaged path in storage is dropped and the rest of the settings loads", function dropsDamagedPath() {
  resetPlanner();
  const damaged = [{ startLevel: 50, legs: "gone" }, { legs: [null] }, { legs: [{ zone: "Tanaris", toLevel: "55" }] }, 7, null];
  for (const route of damaged) {
    const saved = { characters: [{ slug: "old-hero", displayName: "Old Hero", skippedDungeons: ["Maraudon"], route: route }], selectedCharacterSlug: "old-hero", lookaheadLevels: 3 };
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
    loadState();
    assert.equal(state.settings.characters[0].route, undefined, JSON.stringify(route));
    assert.equal(state.settings.characters[0].displayName, "Old Hero");
  }
  localStorage.clear();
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

test("a browser that blocks the site's storage is told to allow it when a setting can't be saved, and a full one says so", function explainsFailedSave(context) {
  resetPlanner();
  const statusLine = { textContent: "", dataset: {} };
  Object.assign(globalThis, { document: { getElementById: function statusLineOf() { return statusLine; } } });
  context.after(function removeDocument() { Reflect.deleteProperty(globalThis, "document"); });
  context.mock.method(localStorage, "setItem", function full(): void { throw new Error("the quota is used up"); });
  saveSettings();
  assert.equal(statusLine.textContent, "Could not save to browser storage: the quota is used up");
  context.mock.getter(globalThis, "localStorage", function blocked(): Storage { throw new Error("Access is denied for this document."); });
  saveSettings();
  assert.equal(statusLine.textContent, "Your browser blocks this site's storage. Allow cookies and site data for this site, then reload.");
});

test("the names players' settings and folder access are stored under never change", function storageNamesStay() {
  assert.deepEqual(STORAGE_KEYS, { settings: "upgradinator.settings", addonCharacters: "upgradinator.addonCharacters", crafting: "upgradinator.crafting" });
  assert.deepEqual([HANDLE_DATABASE_NAME, HANDLE_DATABASE_VERSION, HANDLE_STORE_NAME, WOW_FOLDER_KEY], ["upgradinatorFiles", 1, "handles", "wowFolder"]);
});
