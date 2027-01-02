import { reactive, shallowRef } from "vue";
import type { AddonCharacter } from "./addon-save.ts";
import type { Inventory } from "./crafting-plan.ts";
import type { QuestieDetails } from "./questie.ts";
import { dropBrokenRoute, renameSplitDungeons } from "./route.ts";
import type { PendingGap } from "./route.ts";
import type { AuctionPrices, DisenchantTable } from "./price-source.ts";
import type { Character, FolderCheck, PairedUpgradeOptions, PriceScope, Settings, Snapshot, UpgradeOptions } from "./types.ts";
import { BLOCKED_STORAGE, isStorageBlocked } from "./wow-folder.ts";

export const STORAGE_KEYS = {
  settings: "upgradinator.settings",
  addonCharacters: "upgradinator.addonCharacters",
  crafting: "upgradinator.crafting"
};

export type FolderSource = "folder" | "addon" | "questie" | "tsm" | "disenchant";

export const DEFAULT_LOOKAHEAD_LEVELS = 3;
export const MAX_LOOKAHEAD_LEVELS = 10;

export interface PlannerState {
  settings: Settings;
  snapshots: Record<string, Snapshot>;
  addonCharacters: AddonCharacter[] | null;
  addonVersion: string | null;
  tsm: AuctionPrices | null;
  questie: QuestieDetails | null;
  inventory: Inventory | null;
  disenchant: DisenchantTable | null;
  wowFolderConnected: boolean;
  folderNeedsPermission: boolean;
  folderCheck: FolderCheck | null;
  folderErrors: Partial<Record<FolderSource, string>>;
  folderRead: boolean;
  unreadableSave: boolean;
  upgradeOptions: (UpgradeOptions | PairedUpgradeOptions)[];
  upgradesBySlot: Record<string, UpgradeOptions>;
  zoneUpgradeCounts: Record<string, number>;
}

export function defaultSettings(): Settings {
  return {
    characters: [],
    selectedCharacterSlug: null,
    lookaheadLevels: DEFAULT_LOOKAHEAD_LEVELS,
    usesOtherEnchanters: true
  };
}

export const state: PlannerState = reactive({
  settings: defaultSettings(),
  snapshots: {},
  addonCharacters: shallowRef(null),
  addonVersion: null,
  tsm: shallowRef(null),
  questie: shallowRef(null),
  inventory: shallowRef(null),
  disenchant: shallowRef(null),
  wowFolderConnected: false,
  folderNeedsPermission: false,
  folderCheck: null,
  folderErrors: {},
  folderRead: false,
  unreadableSave: false,
  upgradeOptions: shallowRef([]),
  upgradesBySlot: shallowRef({}),
  zoneUpgradeCounts: shallowRef({})
}) as unknown as PlannerState;

export const routeEditor: { pendingGap: PendingGap | null; showAllZones: boolean } = reactive({
  pendingGap: null,
  showAllZones: false
});

export type StatusKind = "info" | "success" | "error";

export function setStatus(message: string, kind: StatusKind): void {
  const statusLine = document.getElementById("status-line") as HTMLElement;
  statusLine.textContent = message;
  statusLine.dataset.kind = kind;
}

function storedText(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readStorage<Value>(key: string, fallback: Value): Value {
  const raw = storedText(key);
  if (raw === null) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveFailure(error: Error): string {
  if (isStorageBlocked()) {
    return BLOCKED_STORAGE;
  }
  return "Could not save to browser storage: " + error.message;
}

export function writeStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    setStatus(saveFailure(error as Error), "error");
  }
}

export function forgetStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    return;
  }
}

let knownSettingsText: string | null = null;

export function saveSettings(): void {
  writeStorage(STORAGE_KEYS.settings, state.settings);
  knownSettingsText = storedText(STORAGE_KEYS.settings);
}

interface StoredSettings extends Partial<Settings> {
  removedCharacters?: Record<string, unknown>;
}

export function hideRemovedCharacters(characters: Character[], removed: Record<string, unknown>): void {
  for (const character of characters) {
    if (removed[character.slug] !== undefined) {
      character.isHidden = true;
    }
  }
}

function storedSettings(): Settings {
  knownSettingsText = storedText(STORAGE_KEYS.settings);
  const { removedCharacters, ...stored } = readStorage<StoredSettings>(STORAGE_KEYS.settings, {});
  const settings = Object.assign(defaultSettings(), stored);
  hideRemovedCharacters(settings.characters, removedCharacters || {});
  return settings;
}

export function adoptSettings(settings: Settings): void {
  settings.characters.forEach(dropBrokenRoute);
  settings.characters.forEach(renameSplitDungeons);
  state.settings = settings;
}

export function loadState(): void {
  adoptSettings(storedSettings());
  state.snapshots = {};
}

export function reloadSettings(): void {
  const selected = state.settings.selectedCharacterSlug;
  adoptSettings(storedSettings());
  state.settings.selectedCharacterSlug = selected;
}

export function takeUnseenSettings(): void {
  if (storedText(STORAGE_KEYS.settings) !== knownSettingsText) {
    reloadSettings();
  }
}

export function characterSlug(name: string, surname: string): string {
  return (name + "-" + surname).toLowerCase();
}

export function findCharacter(slug: string | null): Character | null {
  for (const character of state.settings.characters) {
    if (character.slug === slug) {
      return character;
    }
  }
  return null;
}

export function selectedCharacter(): Character | null {
  return findCharacter(state.settings.selectedCharacterSlug);
}

export interface Player {
  character: Character;
  snapshot: Snapshot;
}

export function selectedPlayer(): Player | null {
  const character = selectedCharacter();
  if (character === null || !state.snapshots[character.slug]) {
    return null;
  }
  return { character: character, snapshot: state.snapshots[character.slug] };
}

export function selectedPlayerScope(): PriceScope {
  const player = selectedPlayer();
  if (player !== null) {
    return { ruleset: player.snapshot.ruleset, faction: player.snapshot.faction as string };
  }
  return { ruleset: "", faction: "" };
}

export function listedCharacters(): Character[] {
  return state.settings.characters.filter(function hasAddonData(character) {
    return Boolean(state.snapshots[character.slug]);
  });
}

export function perkRank(snapshot: Snapshot | null | undefined, perkName: string): number {
  if (!snapshot || !snapshot.perks) {
    return 0;
  }
  return snapshot.perks[perkName] || 0;
}

function perkRankOf(character: Character | null, perkName: string): number {
  if (character === null) {
    return 0;
  }
  return perkRank(state.snapshots[character.slug], perkName);
}

export function barteringRankOf(character: Character | null): number {
  return perkRankOf(character, "Bartering");
}

export function workingOvertimeRankOf(character: Character | null): number {
  return perkRankOf(character, "Working Overtime");
}

export function classKeyOf(name: string): string {
  for (const character of state.settings.characters) {
    const snapshot = state.snapshots[character.slug];
    if (character.displayName === name && snapshot && snapshot.className) {
      return snapshot.className.toLowerCase();
    }
  }
  return "";
}

export type SnapshotProfession = Snapshot["professions"][number];

export function snapshotOf(character: Character | null): Snapshot | null {
  if (character === null) {
    return null;
  }
  return state.snapshots[character.slug] || null;
}

export function professionOf(snapshot: Snapshot | null, name: string | undefined): SnapshotProfession | null {
  if (snapshot === null) {
    return null;
  }
  for (const profession of snapshot.professions) {
    if (profession.name === name) {
      return profession;
    }
  }
  return null;
}

interface RecipeHolder {
  professions: { name: string; recipeIds?: number[] }[];
}

export function knowsRecipe(holder: RecipeHolder | null, professionName: string | undefined, recipeId: number | undefined): boolean {
  if (holder === null || recipeId === undefined) {
    return false;
  }
  return holder.professions.some(function knowsIt(profession) {
    return profession.name === professionName && (profession.recipeIds || []).indexOf(recipeId) !== -1;
  });
}
