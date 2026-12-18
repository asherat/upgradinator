import { ref } from "vue";
import "../legacy.ts";
import { addonCharacterFor } from "../addon.ts";
import { shortDateTime } from "../dates.ts";
import { dropFinishedZones } from "../route.ts";
import { pruneNotInterested } from "./not-interested.ts";
import { pruneGearPlan } from "./gear-plan.ts";
import { readWowFolder } from "../folder-data.ts";
import { routeEditor, saveSettings, selectedCharacter, setStatus, state } from "../state.ts";
import { render } from "../gear.ts";
import { characterOptions } from "./character-choice.ts";
import type { CharacterOption } from "./character-choice.ts";
import { reportFolderError } from "./folder-error.ts";

export const isRefreshing = ref(false);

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
  render();
  readWowFolder(false).then(render).catch(reportFolderError);
}

function refreshMessage(finishedZones: string[], removedNames: string[], outgrownNames: string[]): string | null {
  const messages: string[] = [];
  if (finishedZones.length > 0) {
    messages.push("Removed the zones you've finished from your path: " + finishedZones.join(", ") + ".");
  }
  if (removedNames.length > 0) {
    messages.push("Removed from your lists because you finished or equipped them: " + Array.from(new Set(removedNames)).join(", ") + ".");
  }
  if (outgrownNames.length > 0) {
    messages.push("No longer upgrades, so dropped from your not-interested list: " + outgrownNames.join(", ") + ".");
  }
  if (messages.length === 0) {
    return null;
  }
  return "Updated. " + messages.join(" ");
}

function noCharacterText(): string {
  if (!state.wowFolderConnected) {
    return "Connect your WoW folder first: Settings, WoW folder.";
  }
  return "No characters from the Upgradinator addon yet. Play a character with it, /reload or log out, then press Refresh.";
}

export async function refreshSelectedCharacter(): Promise<void> {
  isRefreshing.value = true;
  try {
    await readWowFolder(true);
    const character = selectedCharacter();
    const fromAddon = addonCharacterFor(state.settings.selectedCharacterSlug || "");
    if (character === null || fromAddon === null) {
      setStatus(noCharacterText(), "info");
      render();
      return;
    }
    setStatus("Updated from the Upgradinator addon (saved " + shortDateTime(fromAddon.savedAt) + ").", "success");
    const snapshot = state.snapshots[character.slug];
    const finishedZones = dropFinishedZones(character, snapshot);
    const removedNames = pruneGearPlan(character, snapshot);
    const message = refreshMessage(finishedZones, removedNames, pruneNotInterested(character, snapshot));
    if (message !== null) {
      setStatus(message, "success");
    }
    render();
  } catch (error) {
    setStatus((error as Error).message, "error");
  } finally {
    isRefreshing.value = false;
  }
}
