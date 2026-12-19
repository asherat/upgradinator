import "./legacy.ts";
import { readWowFolder, useFolderScope } from "./folder-data.ts";
import { enableMapPopovers } from "./ui/map-popover.ts";
import { reportFolderError } from "./ui/folder-error.ts";
import { dropFinishedZones } from "./route.ts";
import { gearQuestieItemIds, gearQuestieQuestIds, itemsInGame } from "./sources.ts";
import { restoreAddonCharacters } from "./addon.ts";
import { loadState, saveSettings, selectedPlayer, selectedPlayerScope, setStatus, state } from "./state.ts";
import { rankEverySlot, suggestionUpgradeCounts } from "./upgrades.ts";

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
  const ranking = rankEverySlot(snapshot, character, lookaheadLevels, state);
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
    setStatus("Game data is missing (web/data/items.js). Pull the latest version of the planner.", "error");
    return;
  }
  render();
  readWowFolder(false).then(render).catch(reportFolderError);
}
