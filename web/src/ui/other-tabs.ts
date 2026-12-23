import { leaveOutRemovedCharacters } from "../folder-data.ts";
import { STORAGE_KEYS, reloadSettings, state } from "../state.ts";
import { reloadCraftingList } from "./crafting-settings.ts";
import { redrawPage } from "./page-redraw.ts";
import { dropPricesOfAnotherScope } from "./folder-actions.ts";

function slugOf(character: { slug: string }): string {
  return character.slug;
}

function charactersText(): string {
  return JSON.stringify([state.settings.characters.map(slugOf), state.settings.removedCharacters || {}]);
}

export function takeChangeFromOtherTab(key: string | null): void {
  if (key === STORAGE_KEYS.settings) {
    const charactersBefore = charactersText();
    reloadSettings();
    if (charactersText() !== charactersBefore) {
      leaveOutRemovedCharacters();
      dropPricesOfAnotherScope();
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
