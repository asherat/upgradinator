import "../legacy.ts";
import { addonCharacterFor } from "../addon.ts";
import { shortDateTime } from "../dates.ts";
import { dropFinishedZones } from "../route.ts";
import { pruneNotInterested } from "./not-interested.ts";
import { pruneGearPlan } from "./gear-plan.ts";
import { readWowFolder } from "../folder-data.ts";
import { routeEditor, saveSettings, selectedPlayer, setStatus, state } from "../state.ts";
import type { Character, Snapshot } from "../types.ts";
import { characterOptions } from "./character-choice.ts";
import type { CharacterOption } from "./character-choice.ts";
import { reportFolderError } from "./folder-error.ts";
import { useFolderPage } from "./folder-actions.ts";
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
  state.settings.selectedCharacterSlug = slug;
  routeEditor.pendingGap = null;
  saveSettings();
  redrawPage();
  readWowFolder(false).then(redrawPage).catch(reportFolderError);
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
  const skippedBefore = (character.skippedDungeons || []).slice();
  const messages: string[] = [];
  const finishedZones = dropFinishedZones(character, snapshot);
  if (finishedZones.length > 0) {
    messages.push("Removed the zones you've finished from your path: " + listText(finishedZones) + ".");
  }
  const removedNames = pruneGearPlan(character, snapshot);
  if (removedNames.length > 0) {
    messages.push("Removed from your lists because you equipped or outgrew them: " + listText(removedNames) + ".");
  }
  const noLongerHidden = pruneNotInterested(character, snapshot);
  const dungeons = noLongerHidden.filter(function wasSkipped(name) {
    return skippedBefore.indexOf(name) !== -1;
  });
  const items = noLongerHidden.filter(function wasHidden(name) {
    return skippedBefore.indexOf(name) === -1;
  });
  if (items.length > 0) {
    messages.push("No longer upgrades, so dropped from your not-interested list: " + listText(items) + ".");
  }
  if (dungeons.length > 0) {
    messages.push(skippedDungeonsText(dungeons));
  }
  return messages;
}

function showRefreshedCharacter(): void {
  const player = selectedPlayer();
  const fromAddon = addonCharacterFor(state.settings.selectedCharacterSlug || "");
  if (!state.wowFolderConnected || player === null || fromAddon === null) {
    setStatus("", "info");
    redrawPage();
    return;
  }
  const messages = pruneMessages(player.character, player.snapshot);
  if (messages.length === 0) {
    setStatus("Updated from the Upgradinator addon (saved " + shortDateTime(fromAddon.savedAt) + ").", "success");
  } else {
    setStatus("Updated. " + messages.join(" "), "success");
  }
  redrawPage();
}

export function useGearFolderPage(): void {
  useFolderPage({ afterRefresh: showRefreshedCharacter, showsSetup: isSetupShown });
}
