import { STORAGE_KEYS, reloadSettings, state } from "../state.ts";
import type { Character } from "../types.ts";
import { reloadCraftingList } from "./crafting-settings.ts";
import { redrawPage } from "./page-redraw.ts";
import { followCharacterChange } from "./folder-actions.ts";

function whoAndWhetherHidden(character: Character): [string, boolean] {
  return [character.slug, character.isHidden === true];
}

function charactersText(): string {
  return JSON.stringify(state.settings.characters.map(whoAndWhetherHidden));
}

export function takeChangeFromOtherTab(key: string | null): void {
  if (key === STORAGE_KEYS.settings) {
    const charactersBefore = charactersText();
    reloadSettings();
    if (charactersText() !== charactersBefore) {
      followCharacterChange();
    }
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
