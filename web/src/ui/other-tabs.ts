import { applyAddonCharacters } from "../addon.ts";
import { leaveOutRemovedCharacters } from "../folder-data.ts";
import { STORAGE_KEYS, reloadSettings } from "../state.ts";
import { reloadCraftingList } from "./crafting-settings.ts";
import { redrawPage } from "./page-redraw.ts";

export function takeChangeFromOtherTab(key: string | null): void {
  if (key === STORAGE_KEYS.settings) {
    reloadSettings();
    applyAddonCharacters();
    leaveOutRemovedCharacters();
    redrawPage();
  } else if (key === STORAGE_KEYS.crafting) {
    reloadCraftingList();
    redrawPage();
  }
}

function changedInOtherTab(event: StorageEvent): void {
  takeChangeFromOtherTab(event.key);
}

export function followOtherTabs(): void {
  window.addEventListener("storage", changedInOtherTab);
}
