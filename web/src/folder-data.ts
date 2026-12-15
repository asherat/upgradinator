import "./legacy.ts";
import { ADDON_FOLDER, ADDON_SAVED_VARIABLES_FILE, addonInventory, oldestAddonVersion, readAddonSaves, rememberAddonCharacters, withEarlierCharacters } from "./addon.ts";
import { shortDateTime } from "./dates.ts";
import { QUESTIE } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { state } from "./state.ts";
import { TSM } from "./tsm.ts";
import { WOW_FOLDER } from "./wow-folder.ts";

interface FolderPlaces {
  root: FileSystemDirectoryHandle;
  addons: Promise<FileSystemDirectoryHandle | null>;
}

type FolderReader = (places: FolderPlaces) => Promise<void>;

export const UNREADABLE_SAVE = "a save couldn't be read";

export interface FolderScope {
  currentPriceScope(): { ruleset: string; faction: string };
  questieItemIds(): number[];
  questieQuestIds(): number[];
}

let pageScope: FolderScope = {
  currentPriceScope: function noScope() {
    return { ruleset: "", faction: "" };
  },
  questieItemIds: function noItems() {
    return [];
  },
  questieQuestIds: function noQuests() {
    return [];
  }
};

export function useFolderScope(scope: FolderScope): void {
  pageScope = scope;
}

async function readQuestieFile(places: FolderPlaces): Promise<void> {
  const addons = await places.addons;
  const questieFile = await WOW_FOLDER.openAddonFile(addons, QUESTIE.addonName, QUESTIE.fileName);
  if (questieFile === null) {
    state.questie = null;
    return;
  }
  if (state.questie !== null && state.questie.modifiedAt === questieFile.lastModified) {
    return;
  }
  const questieText = await WOW_FOLDER.textOf(questieFile);
  if (questieText === null) {
    state.questie = null;
    return;
  }
  const details = QUESTIE.buildDetails(questieText, pageScope.questieItemIds(), window.FOREVER_ZONES, pageScope.questieQuestIds(), window.FOREVER_NPC_ZONES, window.FOREVER_CREATURE_DROPS) as QuestieDetails;
  details.modifiedAt = questieFile.lastModified;
  details.dungeonEntrances = {};
  const dungeonFile = await WOW_FOLDER.readAddonFile(addons, QUESTIE.addonName, QUESTIE.dungeonFile);
  if (dungeonFile !== null) {
    details.dungeonEntrances = QUESTIE.parseDungeonEntrances(dungeonFile.text, window.FOREVER_ZONES);
  }
  state.questie = details;
}

async function readTsmFromFolder(places: FolderPlaces): Promise<void> {
  const tsmFile = await WOW_FOLDER.readAddonFile(await places.addons, TSM.addonName, TSM.fileName);
  if (tsmFile === null) {
    state.tsm = null;
    return;
  }
  const scope = pageScope.currentPriceScope();
  state.tsm = TSM.readPrices(tsmFile.text, scope.ruleset, scope.faction);
}

async function readDisenchantFromFolder(places: FolderPlaces): Promise<void> {
  const addons = await places.addons;
  const [disenchantFile, excludedFile] = await Promise.all([
    WOW_FOLDER.readAddonFile(addons, TSM.mainAddonName, TSM.disenchantFile),
    WOW_FOLDER.readAddonFile(addons, TSM.mainAddonName, TSM.nonDisenchantableFile)
  ]);
  if (disenchantFile === null) {
    state.disenchant = null;
    return;
  }
  let excludedText = "";
  if (excludedFile !== null) {
    excludedText = excludedFile.text;
  }
  state.disenchant = TSM.readDisenchanting(disenchantFile.text, excludedText);
}

async function readAddonFromFolder(places: FolderPlaces): Promise<void> {
  const files = await WOW_FOLDER.readSavedVariablesFiles(places.root, ADDON_SAVED_VARIABLES_FILE);
  const reading = readAddonSaves(files);
  let characters = reading.characters;
  if (reading.unreadable > 0) {
    state.folderErrors.addon = UNREADABLE_SAVE;
    characters = withEarlierCharacters(characters, state.addonCharacters || []);
  }
  state.addonVersion = oldestAddonVersion(characters);
  if (characters.length === 0) {
    rememberAddonCharacters(null);
  } else {
    rememberAddonCharacters(characters);
  }
  state.inventory = addonInventory(state.addonCharacters);
}

function hasReadAddonSaves(): boolean {
  const error = state.folderErrors.addon;
  return state.wowFolderConnected && (error === undefined || error === UNREADABLE_SAVE);
}

export function leaveOutRemovedCharacters(): void {
  if (hasReadAddonSaves() || state.inventory !== null) {
    state.inventory = addonInventory(state.addonCharacters);
  }
}

async function readFolderSource(sourceKey: string, reader: FolderReader, places: FolderPlaces): Promise<void> {
  try {
    await reader(places);
  } catch (error) {
    state.folderErrors[sourceKey] = (error as Error).message;
    if (sourceKey === "questie") {
      state.questie = null;
    } else if (sourceKey === "tsm") {
      state.tsm = null;
    } else if (sourceKey === "disenchant") {
      state.disenchant = null;
    } else if (sourceKey === "addon") {
      state.inventory = null;
    }
  }
}

export const SETUP_ADDONS = [ADDON_FOLDER, QUESTIE.addonName];

async function checkFolder(places: FolderPlaces): Promise<void> {
  const isGameFolder = await WOW_FOLDER.isGameFolder(places.root);
  state.folderCheck = { isGameFolder: isGameFolder, addons: await WOW_FOLDER.installedAddons(await places.addons, SETUP_ADDONS) };
}

async function readAddonThenPrices(places: FolderPlaces): Promise<void> {
  await readFolderSource("addon", readAddonFromFolder, places);
  await readFolderSource("tsm", readTsmFromFolder, places);
}

export function forgetAddonCharacters(): void {
  rememberAddonCharacters(null);
  state.addonVersion = null;
}

export async function readWowFolder(askPermission: boolean): Promise<void> {
  const folder = await WOW_FOLDER.loadHandle(WOW_FOLDER.folderKey);
  if (folder === null) {
    state.wowFolderConnected = false;
    state.folderNeedsPermission = false;
    state.folderCheck = null;
    state.questie = null;
    forgetAddonCharacters();
    state.tsm = null;
    return;
  }
  if (!(await WOW_FOLDER.ensureReadPermission(folder, askPermission))) {
    state.wowFolderConnected = false;
    state.folderNeedsPermission = true;
    return;
  }
  const directory = folder as FileSystemDirectoryHandle;
  state.wowFolderConnected = true;
  state.folderNeedsPermission = false;
  state.folderErrors = {};
  const places: FolderPlaces = { root: directory, addons: WOW_FOLDER.addonsDirectory(directory) };
  await Promise.all([
    readFolderSource("folder", checkFolder, places),
    readAddonThenPrices(places),
    readFolderSource("questie", readQuestieFile, places),
    readFolderSource("disenchant", readDisenchantFromFolder, places)
  ]);
}

function folderErrorText(sourceKey: string): string {
  if (state.folderErrors && state.folderErrors[sourceKey]) {
    return " (could not read it: " + state.folderErrors[sourceKey] + ")";
  }
  return "";
}

export function questieStatusText(): string {
  if (state.questie === null) {
    return "Questie: not found. Install Questie for item sources." + folderErrorText("questie");
  }
  return "Questie " + state.questie.version + ": sources for " + Object.keys(state.questie.items).length + " items.";
}

export function inventoryStatusText(): string {
  if (state.inventory === null) {
    return "Inventory: not saved yet. The Upgradinator addon saves bags, bank and mail as you play." + folderErrorText("addon");
  }
  return "Inventory: " + Object.keys(state.inventory.characters).length + " characters, saved " + shortDateTime(state.inventory.modifiedAt) + ".";
}

export function addonStatusText(): string {
  if (state.addonCharacters === null) {
    return "Upgradinator addon: no saves yet. Install it and play a character." + folderErrorText("addon");
  }
  let newest = 0;
  for (const character of state.addonCharacters) {
    newest = Math.max(newest, character.savedAt);
  }
  let count = state.addonCharacters.length + " characters";
  if (state.addonCharacters.length === 1) {
    count = "1 character";
  }
  return "Upgradinator addon: " + count + ", saved " + shortDateTime(newest) + ".";
}

export function tsmStatusText(): string {
  if (state.tsm === null) {
    return "TSM prices: not found. Install the TSM desktop app for auction prices." + folderErrorText("tsm");
  }
  if (state.tsm.scope === null) {
    const wanted = pageScope.currentPriceScope();
    return "TSM prices: none for the " + wanted.ruleset + " " + wanted.faction + " auction house. Add it in the TSM desktop app.";
  }
  return "TSM prices: " + state.tsm.scope + " auction house, from " + shortDateTime(state.tsm.downloadedAt) + ".";
}
