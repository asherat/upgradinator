import { markRaw } from "vue";
import "./legacy.ts";
import { addonSnapshot, inventoryOf, lastWrittenAt } from "./addon-save.ts";
import type { AddonCharacter } from "./addon-save.ts";
import type { Inventory } from "./crafting-plan.ts";
import { STORAGE_KEYS, findCharacter, forgetStorage, readStorage, saveSettings, state, writeStorage } from "./state.ts";
import type { Snapshot } from "./types.ts";

export const ADDON_FOLDER = "Upgradinator";
export const ADDON_SAVED_VARIABLES_FILE = "Upgradinator.lua";
export const NEWEST_ADDON_VERSION = "1.0.0";

function versionParts(version: string): number[] {
  return version.split(".").map(function partOf(part) {
    return Number(part) || 0;
  });
}

export function isOlderVersion(version: string, than: string): boolean {
  const mine = versionParts(version);
  const other = versionParts(than);
  for (let index = 0; index < Math.max(mine.length, other.length); index += 1) {
    const difference = (mine[index] || 0) - (other[index] || 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }
  return false;
}

export function installedAddonVersion(characters: AddonCharacter[]): string | null {
  let latest: AddonCharacter | null = null;
  for (const character of characters) {
    if (latest === null || lastWrittenAt(character) > lastWrittenAt(latest)) {
      latest = character;
    }
  }
  if (latest === null) {
    return null;
  }
  return latest.addonVersion;
}

export function withEarlierCharacters(read: AddonCharacter[], earlier: AddonCharacter[]): AddonCharacter[] {
  const readSlugs = new Set(read.map(function slugOf(character) {
    return character.slug;
  }));
  return read.concat(earlier.filter(function isMissing(character) {
    return !readSlugs.has(character.slug);
  }));
}

export function addonCharacterFor(slug: string): AddonCharacter | null {
  for (const character of state.addonCharacters || []) {
    if (character.slug === slug) {
      return character;
    }
  }
  return null;
}

function addMissingAddonCharacters(): void {
  let added = false;
  for (const character of state.addonCharacters as AddonCharacter[]) {
    if (findCharacter(character.slug) === null) {
      state.settings.characters.push({ slug: character.slug, displayName: character.displayName, hiddenItemIds: [] });
      added = true;
    }
  }
  if (state.settings.selectedCharacterSlug === null && state.settings.characters.length > 0) {
    state.settings.selectedCharacterSlug = state.settings.characters[0].slug;
    added = true;
  }
  if (added) {
    saveSettings();
  }
}

function selectListedCharacter(snapshots: Record<string, Snapshot>): void {
  const selected = state.settings.selectedCharacterSlug;
  if (selected !== null && snapshots[selected]) {
    return;
  }
  for (const character of state.settings.characters) {
    if (snapshots[character.slug]) {
      state.settings.selectedCharacterSlug = character.slug;
      saveSettings();
      return;
    }
  }
}

function isShownSave(character: AddonCharacter): boolean {
  return !findCharacter(character.slug)?.isHidden;
}

export function addonInventory(characters: AddonCharacter[] | null): Inventory | null {
  return inventoryOf(characters || [], isShownSave);
}

export function shownAddonCharacters(): AddonCharacter[] {
  return (state.addonCharacters || []).filter(isShownSave);
}

export function applyAddonCharacters(): void {
  const active: Record<string, Snapshot> = {};
  if (state.addonCharacters !== null) {
    addMissingAddonCharacters();
  }
  for (const character of shownAddonCharacters()) {
    active[character.slug] = markRaw(addonSnapshot(character));
  }
  state.snapshots = active;
  selectListedCharacter(active);
}

export function rememberAddonCharacters(characters: AddonCharacter[] | null): void {
  state.addonCharacters = characters;
  if (characters === null) {
    forgetStorage(STORAGE_KEYS.addonCharacters);
  } else {
    writeStorage(STORAGE_KEYS.addonCharacters, characters);
  }
  applyAddonCharacters();
}

export function restoreAddonCharacters(): void {
  const stored = readStorage<AddonCharacter[] | null>(STORAGE_KEYS.addonCharacters, null);
  if (Array.isArray(stored) && stored.length > 0) {
    state.addonCharacters = stored;
  }
  applyAddonCharacters();
}
