import "./legacy.ts";
import { ADDON_FOLDER, ADDON_SAVED_VARIABLES_FILE, addonInventory, applyAddonCharacters, installedAddonVersion, rememberAddonCharacters, shownAddonCharacters, withEarlierCharacters } from "./addon.ts";
import { readAddonSaves } from "./addon-save.ts";
import { buildQuestieDetails, parseDungeonEntrances, QUESTIE_FILES, withDungeonAreas } from "./questie.ts";
import { state } from "./state.ts";
import type { AddonFiles, AuctionPrices, PriceSource } from "./price-source.ts";
import type { FolderSource } from "./state.ts";
import { TSM_PRICE_SOURCE } from "./tsm.ts";
import { WOW_FOLDER } from "./wow-folder.ts";
import type { PriceScope } from "./types.ts";
import type { AccountSaveTime } from "./wow-folder.ts";

interface FolderPlaces {
  root: FileSystemDirectoryHandle;
  addons: Promise<FileSystemDirectoryHandle | null>;
}

type FolderReader = (places: FolderPlaces) => Promise<void>;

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

let priceSource: PriceSource = TSM_PRICE_SOURCE;

export function usePriceSource(source: PriceSource): void {
  priceSource = source;
}

export function folderPriceScope(): { ruleset: string; faction: string } {
  return pageScope.currentPriceScope();
}

const folderReads = { running: new Set<Promise<void>>(), addonSaves: new Map<string, number>(), retriedSaves: "" };

function saveTimesByAccount(saves: AccountSaveTime[]): Map<string, number> {
  const times = new Map<string, number>();
  for (const saved of saves) {
    times.set(saved.account, saved.modifiedAt);
  }
  return times;
}

function hasNewOrNewerSave(saves: AccountSaveTime[]): boolean {
  return saves.some(function isNewOrNewer(saved) {
    const lastRead = folderReads.addonSaves.get(saved.account);
    return lastRead === undefined || saved.modifiedAt > lastRead;
  });
}

function saveKey(saves: AccountSaveTime[]): string {
  return saves.map(function keyOf(saved) {
    return saved.account + "@" + saved.modifiedAt;
  }).sort().join("|");
}

function isAsRead(file: File | null, data: { modifiedAt?: number } | null): boolean {
  return file !== null && data !== null && data.modifiedAt === file.lastModified;
}

async function addonFileText(addons: FileSystemDirectoryHandle | null, addonName: string, fileName: string): Promise<string> {
  const file = await WOW_FOLDER.readAddonFile(addons, addonName, fileName);
  if (file === null) {
    return "";
  }
  return file.text;
}

async function readQuestieFile(places: FolderPlaces): Promise<void> {
  const addons = await places.addons;
  const file = await WOW_FOLDER.openAddonFile(addons, QUESTIE_FILES.addonName, QUESTIE_FILES.fileName);
  if (isAsRead(file, state.questie)) {
    return;
  }
  const questieFile = await WOW_FOLDER.contentsOf(file);
  if (questieFile === null) {
    state.questie = null;
    return;
  }
  const dungeonText = await addonFileText(addons, QUESTIE_FILES.addonName, QUESTIE_FILES.dungeonFile);
  const zones = withDungeonAreas(window.FOREVER_ZONES, dungeonText);
  const details = buildQuestieDetails(questieFile.text, pageScope.questieItemIds(), zones, pageScope.questieQuestIds(), window.FOREVER_NPC_ZONES, window.FOREVER_BOSS_DROPS, window.FOREVER_NPC_NAMES);
  details.modifiedAt = questieFile.modifiedAt;
  details.dungeonEntrances = parseDungeonEntrances(dungeonText, window.FOREVER_ZONES);
  state.questie = details;
}

function addonFilesIn(addons: FileSystemDirectoryHandle | null): AddonFiles {
  return {
    modifiedAt: async function modifiedAt(addonName, fileName) {
      const file = await WOW_FOLDER.openAddonFile(addons, addonName, fileName);
      return file && file.lastModified;
    },
    read: function read(addonName, fileName) {
      return WOW_FOLDER.readAddonFile(addons, addonName, fileName);
    }
  };
}

function isCurrentScope(scope: PriceScope): boolean {
  const current = pageScope.currentPriceScope();
  return scope.ruleset === current.ruleset && scope.faction === current.faction;
}

function pricesOfCurrentScope(): AuctionPrices | null {
  if (state.tsm === null || state.tsm.readFor === undefined || !isCurrentScope(state.tsm.readFor)) {
    return null;
  }
  return state.tsm;
}

async function readPricesFromFolder(places: FolderPlaces): Promise<void> {
  const files = addonFilesIn(await places.addons);
  const scope = pageScope.currentPriceScope();
  const prices = await priceSource.readPrices(files, scope, pricesOfCurrentScope());
  if (!isCurrentScope(scope)) {
    return readPricesFromFolder(places);
  }
  state.tsm = prices && Object.assign(prices, { readFor: scope });
}

export function hasPricesOfAnotherScope(): boolean {
  return state.tsm !== null && state.tsm.readFor !== undefined && !isCurrentScope(state.tsm.readFor);
}

async function readDisenchantFromFolder(places: FolderPlaces): Promise<void> {
  state.disenchant = await priceSource.readDisenchants(addonFilesIn(await places.addons), state.disenchant);
}

async function readAddonFromFolder(places: FolderPlaces): Promise<void> {
  const files = await WOW_FOLDER.readSavedVariablesFiles(places.root, ADDON_SAVED_VARIABLES_FILE);
  folderReads.addonSaves = saveTimesByAccount(files);
  const reading = readAddonSaves(files);
  let characters = reading.characters;
  state.unreadableSave = reading.unreadable > 0;
  if (state.unreadableSave) {
    characters = withEarlierCharacters(characters, state.addonCharacters || []);
  }
  if (characters.length === 0) {
    rememberAddonCharacters(null);
  } else {
    rememberAddonCharacters(characters);
  }
  state.addonVersion = installedAddonVersion(characters);
  state.inventory = addonInventory(state.addonCharacters);
}

function hasReadAddonSaves(): boolean {
  return state.wowFolderConnected && state.folderErrors.addon === undefined;
}

export function leaveOutHiddenCharacters(): void {
  applyAddonCharacters();
  if (hasReadAddonSaves() || state.inventory !== null) {
    state.inventory = addonInventory(state.addonCharacters);
  }
}

function forgetSource(source: FolderSource): void {
  if (source === "questie") {
    state.questie = null;
  } else if (source === "tsm") {
    state.tsm = null;
  } else if (source === "disenchant") {
    state.disenchant = null;
  } else if (source === "addon") {
    state.inventory = null;
  }
}

async function readFolderSource(source: FolderSource, reader: FolderReader, places: FolderPlaces): Promise<void> {
  try {
    await reader(places);
    delete state.folderErrors[source];
  } catch (error) {
    state.folderErrors[source] = (error as Error).message;
    forgetSource(source);
  }
}

export type DataSource = "addon" | "inventory" | "questie" | "tsm";

export type SourceStatus = "found" | "missing" | "unreadable" | "empty" | "no-scope";

function hasData(source: DataSource): boolean {
  if (source === "addon") {
    return shownAddonCharacters().length > 0;
  }
  if (source === "inventory") {
    return state.inventory !== null;
  }
  if (source === "questie") {
    return state.questie !== null;
  }
  return state.tsm !== null;
}

function failedToRead(source: DataSource): boolean {
  if (source === "addon" || source === "inventory") {
    return state.folderErrors.addon !== undefined || state.unreadableSave;
  }
  return state.folderErrors[source] !== undefined;
}

function pricesStatus(prices: AuctionPrices): SourceStatus {
  if (prices.isEmpty) {
    return "empty";
  }
  if (prices.scope === null) {
    return "no-scope";
  }
  return "found";
}

export function sourceStatus(source: DataSource): SourceStatus {
  if (source === "tsm" && state.tsm !== null) {
    return pricesStatus(state.tsm);
  }
  if (hasData(source)) {
    return "found";
  }
  if (failedToRead(source)) {
    return "unreadable";
  }
  return "missing";
}

export const SETUP_ADDONS = [ADDON_FOLDER, QUESTIE_FILES.addonName];

async function checkFolder(places: FolderPlaces): Promise<void> {
  const isGameFolder = await WOW_FOLDER.isGameFolder(places.root);
  state.folderCheck = { isGameFolder: isGameFolder, addons: await WOW_FOLDER.installedAddons(await places.addons, SETUP_ADDONS) };
}

async function readAddonThenPrices(places: FolderPlaces): Promise<void> {
  await readFolderSource("addon", readAddonFromFolder, places);
  await readFolderSource("tsm", readPricesFromFolder, places);
}

export function forgetFolderData(): void {
  folderReads.addonSaves = new Map();
  folderReads.retriedSaves = "";
  state.wowFolderConnected = false;
  state.folderNeedsPermission = false;
  state.folderCheck = null;
  state.folderErrors = {};
  state.folderRead = false;
  state.unreadableSave = false;
  state.questie = null;
  state.tsm = null;
  state.inventory = null;
  state.disenchant = null;
  rememberAddonCharacters(null);
  state.addonVersion = null;
}

export function isFolderBeingRead(): boolean {
  return folderReads.running.size > 0;
}

export async function folderReadsDone(): Promise<void> {
  while (folderReads.running.size > 0) {
    await Promise.allSettled(Array.from(folderReads.running));
  }
}

function isChangedSave(saves: AccountSaveTime[]): boolean {
  if (hasNewOrNewerSave(saves)) {
    return true;
  }
  const key = saveKey(saves);
  if (!state.unreadableSave || folderReads.retriedSaves === key) {
    return false;
  }
  folderReads.retriedSaves = key;
  return true;
}

function noteFolderNeedsPermission(): void {
  state.wowFolderConnected = false;
  state.folderNeedsPermission = true;
}

export async function hasChangedAddonSave(): Promise<boolean> {
  const folder = await WOW_FOLDER.loadHandle(WOW_FOLDER.folderKey);
  if (folder === null) {
    return false;
  }
  if (!(await WOW_FOLDER.ensureReadPermission(folder, false))) {
    noteFolderNeedsPermission();
    return false;
  }
  return isChangedSave(await WOW_FOLDER.saveTimes(folder as FileSystemDirectoryHandle, ADDON_SAVED_VARIABLES_FILE));
}

export async function readWowFolder(askPermission: boolean): Promise<void> {
  const reading = readFolderOnce(askPermission);
  folderReads.running.add(reading);
  try {
    await reading;
  } finally {
    folderReads.running.delete(reading);
  }
}

async function readFolderOnce(askPermission: boolean): Promise<void> {
  const folder = await WOW_FOLDER.loadHandle(WOW_FOLDER.folderKey);
  if (folder === null) {
    forgetFolderData();
    return;
  }
  if (!(await WOW_FOLDER.ensureReadPermission(folder, askPermission))) {
    noteFolderNeedsPermission();
    return;
  }
  const directory = folder as FileSystemDirectoryHandle;
  state.wowFolderConnected = true;
  state.folderNeedsPermission = false;
  state.unreadableSave = false;
  const places: FolderPlaces = { root: directory, addons: WOW_FOLDER.addonsDirectory(directory) };
  await Promise.all([
    readFolderSource("folder", checkFolder, places),
    readAddonThenPrices(places),
    readFolderSource("questie", readQuestieFile, places),
    readFolderSource("disenchant", readDisenchantFromFolder, places)
  ]);
  state.folderRead = true;
}
