import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { STORAGE_KEYS, state } from "../web/src/state.ts";
import { takeChangeFromOtherTab } from "../web/src/ui/other-tabs.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { dropPricesOfAnotherScope } from "../web/src/ui/folder-actions.ts";
import { useFolderScope } from "../web/src/folder-data.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import { tsmPrices } from "./helpers/fixtures.ts";
import { addonInventory, rememberAddonCharacters } from "../web/src/addon.ts";
import { charactersFromSaves } from "../web/src/addon-save.ts";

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
    "[\"level\"] = 44,",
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

test("a character another tab hid leaves this tab's pages and stock at once, and comes back when shown there", function takesOtherTabHiding() {
  resetPlanner();
  usePageRedraw(function noRedraw() {
    return;
  });
  rememberAddonCharacters(charactersFromSaves([heroSave("Test"), heroSave("Other")]));
  state.wowFolderConnected = true;
  state.folderErrors = {};
  state.inventory = addonInventory(state.addonCharacters);
  const shown = JSON.stringify(state.settings);
  const saved = JSON.parse(shown);
  saved.characters[1].isHidden = true;
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.deepEqual(Object.keys(state.snapshots), ["test-hero"]);
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero"]);
  localStorage.setItem(STORAGE_KEYS.settings, shown);
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero", "Other Hero"]);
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

test("prices read for another auction house are dropped when the page's changes without a read", function dropsOtherScopePrices() {
  resetPlanner();
  usePageRedraw(function noRedraw() {
    return;
  });
  WOW_FOLDER.loadHandle = async function noFolder() {
    return null;
  };
  const scope = { ruleset: "Normal", faction: "Horde" };
  useFolderScope({
    currentPriceScope: function pageScope() { return scope; },
    questieItemIds: function noItems() { return []; },
    questieQuestIds: function noQuests() { return []; }
  });
  const prices = tsmPrices({ scope: "Normal-Horde", readFor: { ruleset: "Normal", faction: "Horde" } });
  state.tsm = prices;
  dropPricesOfAnotherScope();
  assert.equal(state.tsm, prices);
  scope.faction = "Alliance";
  dropPricesOfAnotherScope();
  assert.equal(state.tsm, null);
  const unknown = tsmPrices({ scope: "Normal-Horde" });
  state.tsm = unknown;
  dropPricesOfAnotherScope();
  assert.equal(state.tsm, unknown);
});
