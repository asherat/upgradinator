import { reactive } from "vue";
import "../legacy.ts";
import { characterSpecs, specLabel } from "../scoring.ts";
import { validatedSettings } from "../settings.ts";
import { sourceStatus } from "../folder-data.ts";
import type { DataSource, SourceStatus } from "../folder-data.ts";
import { keptAddonCharacters } from "../addon.ts";
import { adoptSettings, findCharacter, listedCharacters, saveSettings, setStatus, snapshotOf, state } from "../state.ts";
import type { FolderSource } from "../state.ts";
import type { Settings, Snapshot } from "../types.ts";
import { shortDateTime } from "../dates.ts";
import { redrawPage } from "./page-redraw.ts";
import { followCharacterChange } from "./folder-actions.ts";
import { auctionHouseName } from "./missing-data.ts";
import { FOLDER_REFUSALS } from "./folder-picker.ts";

const SETTINGS_TABS = [
  { key: "characters", label: "Characters" },
  { key: "folder", label: "WoW folder" },
  { key: "backup", label: "Backup" }
];

export const settingsForm = reactive({
  tab: "characters"
});

export const removal = reactive({ slug: "", name: "" });

const settingsLoad: { before: Settings | null } = reactive({ before: null });

export function canUndoSettingsLoad(): boolean {
  return settingsLoad.before !== null;
}

function forgetSettingsLoad(): void {
  settingsLoad.before = null;
}

const STALE_AFTER_MILLISECONDS = 30 * 24 * 60 * 60 * 1000;

function settingsDialog(): HTMLDialogElement {
  return document.getElementById("settings-dialog") as HTMLDialogElement;
}

export function showSettingsTab(tabKey: string): void {
  settingsForm.tab = tabKey;
}

const TAB_STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

export function settingsTabId(tabKey: string): string {
  return "settings-tab-" + tabKey;
}

export function settingsTabAfterKey(openTab: string, pressedKey: string): string | null {
  const keys = SETTINGS_TABS.map(function keyOf(tab) {
    return tab.key;
  });
  if (pressedKey === "Home") {
    return keys[0];
  }
  if (pressedKey === "End") {
    return keys[keys.length - 1];
  }
  const step = TAB_STEPS[pressedKey];
  if (step === undefined) {
    return null;
  }
  return keys[(keys.indexOf(openTab) + step + keys.length) % keys.length];
}

interface SettingsTabRow {
  key: string;
  label: string;
  id: string;
  panel: string;
  selected: boolean;
  tabIndex: number;
}

function settingsTabRows(openTab: string): SettingsTabRow[] {
  return SETTINGS_TABS.map(function tabOf(tab) {
    const selected = tab.key === openTab;
    let tabIndex = -1;
    if (selected) {
      tabIndex = 0;
    }
    return { key: tab.key, label: tab.label, id: settingsTabId(tab.key), panel: "settings-panel-" + tab.key, selected: selected, tabIndex: tabIndex };
  });
}

interface HiddenSettingsPanels {
  characters: boolean;
  folder: boolean;
  backup: boolean;
}

interface SettingsDialogView {
  tabs: SettingsTabRow[];
  hidden: HiddenSettingsPanels;
}

export function settingsDialogView(openTab: string): SettingsDialogView {
  return {
    tabs: settingsTabRows(openTab),
    hidden: {
      characters: openTab !== "characters",
      folder: openTab !== "folder",
      backup: openTab !== "backup"
    }
  };
}

export function openSettings(): void {
  showSettingsTab("characters");
  settingsDialog().showModal();
}

export function closeSettings(): void {
  forgetSettingsLoad();
  saveSettings();
  redrawPage();
}

export interface CharacterRow {
  slug: string;
  name: string;
  nameClass: string;
  summary: string;
  saved: string;
  isStale: boolean;
}

function savedAtOf(slug: string): number {
  for (const character of state.addonCharacters || []) {
    if (character.slug === slug) {
      return character.savedAt;
    }
  }
  return 0;
}

export function characterRows(): CharacterRow[] {
  const now = Date.now();
  return listedCharacters().map(function rowOf(character) {
    const snapshot = snapshotOf(character) as Snapshot;
    const specNames = characterSpecs(character, snapshot).map(specLabel);
    const savedAt = savedAtOf(character.slug);
    return {
      slug: character.slug,
      name: character.displayName,
      nameClass: "class-name-" + String(snapshot.className).toLowerCase(),
      summary: "Level " + snapshot.level + " " + snapshot.className + " · " + specNames.join(" / "),
      saved: "saved " + shortDateTime(savedAt),
      isStale: now - savedAt > STALE_AFTER_MILLISECONDS
    };
  });
}

function showCharacterChange(): void {
  saveSettings();
  followCharacterChange();
  redrawPage();
}

export function removeCharacter(slug: string): void {
  const character = findCharacter(slug);
  if (character === null) {
    return;
  }
  if (!state.settings.removedCharacters) {
    state.settings.removedCharacters = {};
  }
  state.settings.removedCharacters[slug] = Date.now();
  removal.slug = slug;
  removal.name = character.displayName;
  showCharacterChange();
}

export function undoRemoval(): void {
  if (removal.slug === "" || !state.settings.removedCharacters) {
    return;
  }
  delete state.settings.removedCharacters[removal.slug];
  removal.slug = "";
  removal.name = "";
  showCharacterChange();
}

function readErrorOf(source: FolderSource): string {
  return state.folderErrors[source] || "";
}

function characterCountText(count: number): string {
  if (count === 1) {
    return "1 character";
  }
  return count + " characters";
}

function savedAddonText(): string {
  const characters = keptAddonCharacters();
  let newest = 0;
  for (const character of characters) {
    newest = Math.max(newest, character.savedAt);
  }
  return "Upgradinator addon: " + characterCountText(characters.length) + ", saved " + shortDateTime(newest) + ".";
}

function addonStatusText(status: SourceStatus): string {
  if (status === "found") {
    return savedAddonText();
  }
  if (status === "unreadable" && readErrorOf("addon") === "") {
    return "Upgradinator addon: a save couldn't be read.";
  }
  if (status === "unreadable") {
    return "Upgradinator addon: couldn't read its saves (" + readErrorOf("addon") + ").";
  }
  return "Upgradinator addon: no saves yet. Install it and play a character.";
}

function questieStatusText(status: SourceStatus): string {
  if (status === "found" && state.questie !== null) {
    return "QuestieDB " + state.questie.version + ": sources for " + Object.keys(state.questie.items).length + " items.";
  }
  if (status === "unreadable") {
    return "QuestieDB: couldn't read it (" + readErrorOf("questie") + ").";
  }
  return "QuestieDB: not found. Install it for item sources.";
}

function tsmStatusText(status: SourceStatus): string {
  if (status === "found" && state.tsm !== null) {
    return "TSM prices: " + state.tsm.scope + " auction house, from " + shortDateTime(state.tsm.downloadedAt) + ".";
  }
  if (status === "unreadable") {
    return "TSM prices: couldn't read them (" + readErrorOf("tsm") + ").";
  }
  if (status === "no-scope") {
    return "TSM prices: none for " + auctionHouseName() + " yet. Add it in the TSM desktop app and let it sync.";
  }
  return "TSM prices: not found. Install the TSM desktop app for auction prices.";
}

function inventoryStatusText(status: SourceStatus): string {
  if (status === "found" && state.inventory !== null) {
    return "Inventory: " + characterCountText(Object.keys(state.inventory.characters).length) + ", saved " + shortDateTime(state.inventory.modifiedAt) + ".";
  }
  if (status === "unreadable") {
    return "Inventory: couldn't read the addon's saves.";
  }
  return "Inventory: not saved yet. The Upgradinator addon saves bags, bank and mail as you play.";
}

interface SourceStatusRow {
  key: string;
  text: string;
  className: string;
}

type SourceStatusWording = (status: SourceStatus) => string;

function sourceStatusRow(source: DataSource, wording: SourceStatusWording): SourceStatusRow {
  const status = sourceStatus(source);
  let className = "";
  if (status === "found") {
    className = "source-found";
  }
  return { key: source + "-status", text: wording(status), className: className };
}

interface SettingsFolderView {
  status: string;
  sources: SourceStatusRow[];
}

function folderStatusText(): string {
  if (state.folderCheck !== null && !state.folderCheck.isGameFolder) {
    return FOLDER_REFUSALS["wrong-folder"];
  }
  if (state.wowFolderConnected) {
    return "Connected.";
  }
  return "Not connected.";
}

export function settingsFolderView(): SettingsFolderView {
  return {
    status: folderStatusText(),
    sources: [
      sourceStatusRow("addon", addonStatusText),
      sourceStatusRow("questie", questieStatusText),
      sourceStatusRow("tsm", tsmStatusText),
      sourceStatusRow("inventory", inventoryStatusText)
    ]
  };
}

export function exportSettings(): void {
  const blob = new Blob([JSON.stringify(state.settings, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "upgradinator-settings.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

function importedSettings(text: string): Settings | null {
  try {
    return validatedSettings(JSON.parse(text));
  } catch {
    return null;
  }
}

function showSettings(settings: Settings): void {
  adoptSettings(settings);
  followCharacterChange();
  redrawPage();
}

function applyImportedText(text: string): void {
  const imported = importedSettings(text);
  if (imported === null) {
    setStatus("That file is not a valid settings file. Nothing was changed.", "error");
    return;
  }
  const before = state.settings;
  try {
    showSettings(imported);
  } catch {
    showSettings(before);
    setStatus("That file is not a valid settings file. Nothing was changed.", "error");
    return;
  }
  saveSettings();
  settingsLoad.before = before;
  setStatus("Settings loaded.", "success");
}

export function undoSettingsLoad(): void {
  if (settingsLoad.before === null) {
    return;
  }
  showSettings(settingsLoad.before);
  saveSettings();
  forgetSettingsLoad();
  setStatus("Your settings are as they were before.", "success");
}

export async function importSettings(file: File): Promise<void> {
  applyImportedText(await file.text());
}
