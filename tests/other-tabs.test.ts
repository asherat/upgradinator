import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { STORAGE_KEYS, state } from "../web/src/state.ts";
import { takeChangeFromOtherTab } from "../web/src/ui/other-tabs.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { addonInventory, charactersFromSaves, rememberAddonCharacters } from "../web/src/addon.ts";

test("settings another tab saved are taken over and the page redraws, keeping this tab's character", function takesOtherTabSettings() {
  resetPlanner();
  let redraws = 0;
  function countRedraw(): void {
    redraws += 1;
  }
  usePageRedraw(countRedraw);
  const snapshots = state.snapshots;
  const saved = Object.assign({}, state.settings, { lookaheadLevels: 7, selectedCharacterSlug: "other-hero" });
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.equal(state.snapshots, snapshots);
  assert.equal(state.settings.lookaheadLevels, 7);
  assert.equal(state.settings.selectedCharacterSlug, "test-hero");
  assert.equal(redraws, 1);
  crafting.list.scope = "Normal|Horde";
  const entries = crafting.list.entries;
  localStorage.setItem(STORAGE_KEYS.crafting, JSON.stringify({ useInventory: false, scope: "Normal|Alliance" }));
  takeChangeFromOtherTab(STORAGE_KEYS.crafting);
  assert.equal(crafting.list.useInventory, false);
  assert.equal(crafting.list.scope, "Normal|Horde");
  assert.equal(crafting.list.entries, entries);
  assert.equal(redraws, 2);
  takeChangeFromOtherTab("something else");
  assert.equal(redraws, 2);
  localStorage.clear();
});

function heroSave(name: string): string {
  return [
    "UpgradinatorDB = {",
    "[\"characters\"] = {",
    "[\"" + name + "-Hero\"] = {",
    "[\"savedAt\"] = 1790000000,",
    "[\"character\"] = {",
    "[\"name\"] = \"" + name + "\",",
    "[\"surname\"] = \"Hero\",",
    "[\"className\"] = \"Druid\",",
    "},",
    "[\"bags\"] = {",
    "[2589] = 5,",
    "},",
    "},",
    "},",
    "[\"addonVersion\"] = \"0.6.0\",",
    "}"
  ].join("\r\n");
}

test("a character another tab removed leaves this tab's pages and stock at once", function takesOtherTabRemoval() {
  resetPlanner();
  usePageRedraw(function noRedraw() {
    return;
  });
  rememberAddonCharacters(charactersFromSaves([heroSave("Test"), heroSave("Other")]));
  state.wowFolderConnected = true;
  state.folderErrors = {};
  state.inventory = addonInventory(state.addonCharacters);
  const saved = Object.assign({}, state.settings, { removedCharacters: { "other-hero": Date.now() } });
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.deepEqual(Object.keys(state.snapshots), ["test-hero"]);
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero"]);
  localStorage.clear();
});

test("another tab's save that names a split instance is taken over with its parts' names", function renamesOtherTabInstances() {
  resetPlanner();
  usePageRedraw(function noRedraw() {
    return;
  });
  const character = Object.assign({}, state.settings.characters[0], { skippedDungeons: ["Scarlet Monastery"], route: { startLevel: 30, legs: [{ zone: "Scarlet Monastery", toLevel: 40 }] } });
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(Object.assign({}, state.settings, { characters: [character] })));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.deepEqual(state.settings.characters[0].skippedDungeons, ["Scarlet Graveyard", "Scarlet Library", "Scarlet Armory", "Scarlet Cathedral"]);
  assert.equal(state.settings.characters[0].route?.legs[0].zone, "Scarlet Graveyard");
  localStorage.clear();
});
