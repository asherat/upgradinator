import { reactive } from "vue";
import "../legacy.ts";
import { characterSpecs, specLabel } from "../scoring.ts";
import { validatedSettings } from "../settings.ts";
import { addonStatusText, forgetAddonCharacters, inventoryStatusText, leaveOutRemovedCharacters, questieStatusText, readWowFolder, tsmStatusText } from "../folder-data.ts";
import { applyAddonCharacters } from "../addon.ts";
import { findCharacter, listedCharacters, saveSettings, setStatus, state } from "../state.ts";
import { shortDateTime } from "../dates.ts";
import { WOW_FOLDER } from "../wow-folder.ts";
import { redrawPage } from "./page-redraw.ts";
import { pickWowFolder } from "./folder-picker.ts";

const SETTINGS_TABS = [
  { key: "characters", label: "Characters" },
  { key: "folder", label: "WoW folder" },
  { key: "backup", label: "Backup" }
];

export const settingsForm = reactive({
  tab: "characters"
});

export const removal = reactive({ slug: "", name: "" });

const STALE_AFTER_MILLISECONDS = 30 * 24 * 60 * 60 * 1000;

function settingsDialog(): HTMLDialogElement {
  return document.getElementById("settings-dialog") as HTMLDialogElement;
}

export function showSettingsTab(tabKey: string): void {
  settingsForm.tab = tabKey;
}

export interface SettingsTabRow {
  key: string;
  label: string;
  id: string;
  panel: string;
  selected: boolean;
  tabIndex: number;
}

export function settingsTabRows(openTab: string): SettingsTabRow[] {
  return SETTINGS_TABS.map(function tabOf(tab) {
    const selected = tab.key === openTab;
    let tabIndex = -1;
    if (selected) {
      tabIndex = 0;
    }
    return { key: tab.key, label: tab.label, id: "settings-tab-" + tab.key, panel: "settings-panel-" + tab.key, selected: selected, tabIndex: tabIndex };
  });
}

export interface HiddenSettingsPanels {
  characters: boolean;
  folder: boolean;
  backup: boolean;
}

export function hiddenSettingsPanels(openTab: string): HiddenSettingsPanels {
  return {
    characters: openTab !== "characters",
    folder: openTab !== "folder",
    backup: openTab !== "backup"
  };
}

export function openSettings(): void {
  showSettingsTab("characters");
  settingsDialog().showModal();
}

export function closeSettings(): void {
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
    const snapshot = state.snapshots[character.slug];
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
  applyAddonCharacters();
  leaveOutRemovedCharacters();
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

export function folderStatusText(): string {
  if (state.wowFolderConnected) {
    return "Connected.";
  }
  if (state.tsm !== null) {
    return "Not connected. TSM prices still come from the AppData.lua file you picked earlier.";
  }
  return "Not connected.";
}

interface SourceStatus {
  key: string;
  text: string;
  found: boolean;
}

function sourceStatuses(): SourceStatus[] {
  return [
    { key: "addon-status", text: addonStatusText(), found: state.addonCharacters !== null },
    { key: "questie-status", text: questieStatusText(), found: state.questie !== null },
    { key: "tsm-status", text: tsmStatusText(), found: state.tsm !== null && state.tsm.scope !== null },
    { key: "inventory-status", text: inventoryStatusText(), found: state.inventory !== null }
  ];
}

export interface SourceStatusRow {
  key: string;
  text: string;
  className: string;
}

export function sourceStatusRows(): SourceStatusRow[] {
  return sourceStatuses().map(function withClass(status) {
    let className = "";
    if (status.found) {
      className = "source-found";
    }
    return { key: status.key, text: status.text, className: className };
  });
}

export async function connectWowFolder(): Promise<void> {
  try {
    if (!(await pickWowFolder())) {
      return;
    }
    setStatus("Reading your WoW folder…", "info");
    await readWowFolder(true);
    setStatus("WoW folder connected.", "success");
    redrawPage();
  } catch (error) {
    if ((error as Error).name !== "AbortError") {
      setStatus((error as Error).message, "error");
    }
  }
}

export async function disconnectWowFolder(): Promise<void> {
  await WOW_FOLDER.forgetHandle(WOW_FOLDER.folderKey);
  state.tsm = null;
  state.questie = null;
  state.inventory = null;
  state.wowFolderConnected = false;
  state.folderNeedsPermission = false;
  state.folderCheck = null;
  forgetAddonCharacters();
  setStatus("WoW folder disconnected.", "info");
  redrawPage();
}

export function exportSettings(): void {
  const blob = new Blob([JSON.stringify(state.settings, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "upgradinator-settings.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

function applyImportedText(text: string): void {
  try {
    const imported = validatedSettings(JSON.parse(text));
    if (imported === null) {
      setStatus("That file is not a valid settings file. Nothing was changed.", "error");
      return;
    }
    state.settings = imported;
    showCharacterChange();
    setStatus("Settings loaded.", "success");
  } catch {
    setStatus("That file is not a valid settings file.", "error");
  }
}

export async function importSettings(file: File): Promise<void> {
  applyImportedText(await file.text());
}
