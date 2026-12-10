import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { STORAGE_KEYS, state } from "../web/src/state.ts";
import { takeChangeFromOtherTab } from "../web/src/ui/other-tabs.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";

test("settings another tab saved are taken over and the page redraws, keeping this tab's character", function takesOtherTabSettings() {
  resetPlanner();
  let redraws = 0;
  function countRedraw(): void {
    redraws += 1;
  }
  usePageRedraw(countRedraw);
  const saved = Object.assign({}, state.settings, { lookaheadLevels: 7, selectedCharacterSlug: "other-hero" });
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(saved));
  takeChangeFromOtherTab(STORAGE_KEYS.settings);
  assert.equal(state.settings.lookaheadLevels, 7);
  assert.equal(state.settings.selectedCharacterSlug, "test-hero");
  assert.equal(redraws, 1);
  localStorage.setItem(STORAGE_KEYS.crafting, JSON.stringify({ useInventory: false }));
  takeChangeFromOtherTab(STORAGE_KEYS.crafting);
  assert.equal(crafting.list.useInventory, false);
  assert.equal(redraws, 2);
  takeChangeFromOtherTab("something else");
  assert.equal(redraws, 2);
  localStorage.clear();
});
