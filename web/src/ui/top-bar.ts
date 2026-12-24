import "../legacy.ts";
import { addonCharacterFor } from "../addon.ts";
import { shortDateTime } from "../dates.ts";
import { isFolderBeingRead } from "../folder-data.ts";
import { dropFinishedZones } from "../route.ts";
import { lastHidden, pruneNotInterested } from "./not-interested.ts";
import { pruneGearPlan } from "./gear-plan.ts";
import { routeEditor, saveSettings, selectedPlayer, setStatus, state } from "../state.ts";
import type { Character, Snapshot } from "../types.ts";
import { characterOptions } from "./character-choice.ts";
import type { CharacterOption } from "./character-choice.ts";
import { dropPricesOfAnotherScope, useFolderPage } from "./folder-actions.ts";
import { redrawPage } from "./page-redraw.ts";
import { isSetupShown } from "./setup-steps.ts";

interface TopBarControlsView {
  options: CharacterOption[];
  selectedSlug: string | null;
  hasNoCharacters: boolean;
  needsFolder: boolean;
}

export function topBarControlsView(): TopBarControlsView {
  const options = characterOptions();
  const hasNoCharacters = options.length === 0;
  return {
    options: options,
    selectedSlug: state.settings.selectedCharacterSlug,
    hasNoCharacters: hasNoCharacters,
    needsFolder: hasNoCharacters && !state.wowFolderConnected
  };
}

export function selectCharacter(slug: string): void {
  setStatus("", "info");
  state.settings.selectedCharacterSlug = slug;
  routeEditor.pendingGap = null;
  saveSettings();
  dropPricesOfAnotherScope();
  showPrunedCharacter();
}

function listText(names: string[]): string {
  return Array.from(new Set(names)).join(", ");
}

function skippedDungeonsText(dungeons: string[]): string {
  let pronoun = "it's";
  if (dungeons.length > 1) {
    pronoun = "they're";
  }
  return "No upgrades left in " + listText(dungeons) + ", so " + pronoun + " no longer skipped.";
}

function pruneMessages(character: Character, snapshot: Snapshot): string[] {
  const messages: string[] = [];
  const finishedZones = dropFinishedZones(character, snapshot);
  if (finishedZones.length > 0) {
    messages.push("Removed the zones you've finished from your path: " + listText(finishedZones) + ".");
  }
  const removedNames = pruneGearPlan(character, snapshot);
  if (removedNames.length > 0) {
    messages.push("Removed from your gear plan because you equipped or outgrew them: " + listText(removedNames) + ".");
  }
  const noLongerHidden = pruneNotInterested(character, snapshot);
  if (noLongerHidden.items.length > 0) {
    messages.push("No longer upgrades, so dropped from your not-interested list: " + listText(noLongerHidden.items) + ".");
  }
  if (noLongerHidden.dungeons.length > 0) {
    messages.push(skippedDungeonsText(noLongerHidden.dungeons));
  }
  return messages;
}

function prunedText(): string {
  const player = selectedPlayer();
  if (player === null || !state.wowFolderConnected || isFolderBeingRead()) {
    return "";
  }
  return pruneMessages(player.character, player.snapshot).join(" ");
}

function showPrunedCharacter(): void {
  const text = prunedText();
  if (text !== "") {
    setStatus(text, "success");
  }
  redrawPage();
}

function refreshedText(pruned: string): string {
  const fromAddon = addonCharacterFor(state.settings.selectedCharacterSlug || "");
  if (!state.wowFolderConnected || fromAddon === null) {
    return "";
  }
  if (pruned !== "") {
    return "Updated. " + pruned;
  }
  return "Updated from the Upgradinator addon (saved " + shortDateTime(fromAddon.savedAt) + ").";
}

function showRefreshedCharacter(): void {
  lastHidden.value = null;
  setStatus(refreshedText(prunedText()), "success");
  redrawPage();
}

export function useGearFolderPage(): void {
  useFolderPage({ afterRefresh: showRefreshedCharacter, afterQuietRead: showPrunedCharacter, showsSetup: isSetupShown });
}
