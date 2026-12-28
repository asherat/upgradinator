import "./legacy.ts";
import { plannedBuys } from "./buy-and-enchant.ts";
import { useFolderScope } from "./folder-data.ts";
import { enableMapPopovers } from "./ui/map-popover.ts";
import { readFolderQuietly } from "./ui/folder-actions.ts";
import { showsBuys } from "./ui/gear-view.ts";
import { dropFinishedZones } from "./route.ts";
import { gearQuestieItemIds, gearQuestieQuestIds, itemsInGame } from "./item-catalog.ts";
import { restoreAddonCharacters } from "./addon.ts";
import { loadState, saveSettings, selectedPlayer, selectedPlayerScope, setStatus, state } from "./state.ts";
import type { Character, Snapshot } from "./types.ts";
import { rankEverySlot, suggestionUpgradeCounts } from "./upgrades.ts";
import type { SlotRanking } from "./upgrades.ts";

function rankingOfShownList(snapshot: Snapshot, character: Character, lookaheadLevels: number): SlotRanking {
  if (showsBuys()) {
    return plannedBuys(snapshot, character, state, state.settings.usesOtherEnchanters);
  }
  return rankEverySlot(snapshot, character, lookaheadLevels, state);
}

export function render(): void {
  const player = selectedPlayer();
  if (player === null) {
    return;
  }
  const character = player.character;
  const snapshot = player.snapshot;
  const lookaheadLevels = Number(state.settings.lookaheadLevels);
  if (dropFinishedZones(character, snapshot).length > 0) {
    saveSettings();
  }
  const ranking = rankingOfShownList(snapshot, character, lookaheadLevels);
  state.upgradesBySlot = ranking.optionsBySlot;
  state.upgradeOptions = ranking.allOptions;
  state.zoneUpgradeCounts = suggestionUpgradeCounts(snapshot, character, lookaheadLevels, state);
}

function leaveOutItemsNotInGame(): void {
  if (window.FOREVER_ITEMS) {
    window.FOREVER_ITEMS = itemsInGame(window.FOREVER_ITEMS, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS);
  }
}

export function startGearPage(): void {
  leaveOutItemsNotInGame();
  useFolderScope({ currentPriceScope: selectedPlayerScope, questieItemIds: gearQuestieItemIds, questieQuestIds: gearQuestieQuestIds });
  enableMapPopovers();
  loadState();
  restoreAddonCharacters();
  if (!window.FOREVER_ITEMS) {
    setStatus("Game data didn't load. Reload the page.", "error");
    return;
  }
  render();
  readFolderQuietly();
}
