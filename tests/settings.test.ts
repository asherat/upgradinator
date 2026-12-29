import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { validatedSettings } from "../web/src/settings.ts";
import { STORAGE_KEYS, loadState, saveSettings, state } from "../web/src/state.ts";
import type { Character } from "../web/src/types.ts";

const CAT = "druid-feral-cat";

test("a plan's pick keeps that it's one to buy, loses a bad value for it, and is never dropped for one", function dropsBadToBuy() {
  resetPlanner();
  const picks = [{ itemId: 1, toBuy: true }, { itemId: 2, toBuy: false }, { itemId: 3, toBuy: "true" }, { itemId: 4, toBuy: null, enchantId: 66 }, { itemId: 5, toBuy: true, enchantId: "66" }, { itemId: 6 }];
  const settings = validatedSettings({ characters: [{ slug: "a", displayName: "A", plans: { [CAT]: { FEET: picks, HEAD: { itemId: 7, toBuy: 1 } } } }] });
  assert.ok(settings);
  assert.deepEqual(settings.characters[0].plans, {
    [CAT]: {
      FEET: [{ itemId: 1, toBuy: true }, { itemId: 2 }, { itemId: 3 }, { itemId: 4, enchantId: 66 }, { itemId: 5, toBuy: true }, { itemId: 6 }],
      HEAD: [{ itemId: 7 }]
    }
  });
});

test("a character removed before hiding existed is hidden, in a backup and in this browser's settings, and can be shown for good", function hidesEarlierRemovals() {
  resetPlanner();
  function hiddenSlugs(characters: Character[]): string[] {
    return characters.filter(function isHidden(character) { return character.isHidden === true; }).map(function slugOf(character) { return character.slug; });
  }
  const earlier = { characters: [{ slug: "a", displayName: "A" }, { slug: "b", displayName: "B" }], selectedCharacterSlug: "a", removedCharacters: { b: 1795956253000, gone: 1795956253000 } };
  assert.deepEqual(hiddenSlugs(validatedSettings(structuredClone(earlier))?.characters || []), ["b"]);
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(earlier));
  loadState();
  assert.deepEqual(hiddenSlugs(state.settings.characters), ["b"]);
  state.settings.characters[1].isHidden = false;
  saveSettings();
  loadState();
  assert.deepEqual(hiddenSlugs(state.settings.characters), []);
  localStorage.clear();
});
