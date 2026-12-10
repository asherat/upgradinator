import { ref } from "vue";
import "../legacy.ts";
import { crafting } from "./crafting-settings.ts";
import { availableScopes, currentPriceScope, scopeKey } from "./price-scope.ts";
import { saveCraftingList } from "./crafting-settings.ts";
import { inventoryStatusText, questieStatusText, readWowFolder, tsmStatusText } from "../folder-data.ts";
import { setStatus, state } from "../state.ts";
import { shortDateTime } from "../dates.ts";
import { pickWowFolder } from "./folder-picker.ts";
import { redrawPage } from "./page-redraw.ts";

export const isReading = ref(false);

function dataStatusText(): string {
  if (!state.wowFolderConnected) {
    return "Connect your WoW folder for prices, vendor info and your characters' materials.";
  }
  return [tsmStatusText(), inventoryStatusText(), questieStatusText()].join(" ");
}

export interface DataStatusView {
  text: string;
  title: string;
  isProblem: boolean;
}

export function dataStatusView(): DataStatusView {
  const full = dataStatusText();
  if (!state.wowFolderConnected || state.tsm === null || state.tsm.scope === null) {
    return { text: full, title: "", isProblem: true };
  }
  return { text: "Prices from " + shortDateTime(state.tsm.downloadedAt), title: full, isProblem: false };
}

interface ScopeOption {
  key: string;
  label: string;
}

interface FolderTopControlsView {
  options: ScopeOption[];
  selected: string;
  hidesScope: boolean;
  isConnected: boolean;
}

function scopeOptions(): ScopeOption[] {
  return availableScopes().map(function optionFor(scope) {
    return { key: scopeKey(scope.ruleset, scope.faction), label: scope.ruleset + " · " + scope.faction };
  });
}

function currentScopeKey(): string {
  const current = currentPriceScope();
  return scopeKey(current.ruleset, current.faction);
}

export function folderTopControlsView(choosesScope: boolean): FolderTopControlsView {
  const options = scopeOptions();
  return {
    options: options,
    selected: currentScopeKey(),
    hidesScope: !choosesScope || options.length < 2,
    isConnected: state.wowFolderConnected
  };
}

export async function refreshFolderData(): Promise<void> {
  isReading.value = true;
  try {
    setStatus("Reading your WoW folder…", "info");
    await readWowFolder(true);
    redrawPage();
    if (state.wowFolderConnected) {
      setStatus("Prices and bags updated.", "success");
    } else {
      setStatus("", "info");
    }
  } catch (error) {
    setStatus((error as Error).message, "error");
  } finally {
    isReading.value = false;
  }
}

export async function connectFolder(): Promise<void> {
  if (state.folderNeedsPermission) {
    await refreshFolderData();
    return;
  }
  try {
    if (!(await pickWowFolder())) {
      return;
    }
    await refreshFolderData();
  } catch (error) {
    if ((error as Error).name !== "AbortError") {
      setStatus((error as Error).message, "error");
    }
  }
}

export function chooseScope(key: string): void {
  crafting.list.scope = key;
  saveCraftingList();
  refreshFolderData();
}
