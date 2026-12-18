import "../legacy.ts";
import { crafting, saveCraftingList } from "./crafting-settings.ts";
import { availableScopes, currentPriceScope, scopeKey } from "./price-scope.ts";
import { state } from "../state.ts";
import { refreshFolderData } from "./folder-actions.ts";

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

export function chooseScope(key: string): void {
  crafting.list.scope = key;
  saveCraftingList();
  refreshFolderData();
}
