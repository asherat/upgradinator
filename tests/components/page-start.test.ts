import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { STORAGE_KEYS } from "../../web/src/state.ts";
import { importSettings } from "../../web/src/ui/settings.ts";

const WHOLE_PAGE_TIMEOUT = 30000;

function showPageBody(ids: string[]): void {
  document.body.replaceChildren(...ids.map(function placeOf(id) {
    const place = document.createElement("div");
    place.id = id;
    return place;
  }));
}

async function expectBackupLoads(): Promise<void> {
  const backup = { characters: [{ slug: "nella-brightwater", displayName: "Nella Brightwater", hiddenItemIds: [] }], selectedCharacterSlug: "nella-brightwater", lookaheadLevels: 3 };
  expect(document.querySelector("#settings-dialog #import-input")).not.toBe(null);
  await importSettings(new File([JSON.stringify(backup)], "upgradinator-settings.json"));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) as string)).toMatchObject(backup);
}

beforeEach(function storeBrokenSettings() {
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ characters: null }));
});

afterEach(function restore() {
  localStorage.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("a gear page that can't start still has Settings and its folder button, so a backup can be loaded", async function gearPageKeepsControls() {
  showPageBody(["status-line", "topbar-controls", "addon-notice", "gear-page", "settings-root"]);
  await expect(import("../../web/src/main.ts")).rejects.toThrow();
  expect(document.querySelector("#settings-button")).not.toBe(null);
  expect(document.querySelector("#connect-button, #refresh-button")).not.toBe(null);
  await expectBackupLoads();
}, WHOLE_PAGE_TIMEOUT);

test("a tool page that can't start still has Settings and its folder button, so a backup can be loaded", async function toolPageKeepsControls() {
  showPageBody(["status-line", "crafting-top-controls", "addon-notice", "crafting-page", "settings-root"]);
  vi.stubGlobal("FOREVER_RECIPES", []);
  await expect(import("../../web/src/crafting.ts")).rejects.toThrow();
  expect(document.querySelector("#settings-button")).not.toBe(null);
  expect(document.querySelector("#crafting-connect-button, #crafting-refresh-button")).not.toBe(null);
  await expectBackupLoads();
}, WHOLE_PAGE_TIMEOUT);
