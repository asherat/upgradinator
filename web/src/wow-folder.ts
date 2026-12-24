export const HANDLE_DATABASE_NAME = "upgradinatorFiles";
export const HANDLE_DATABASE_VERSION = 1;
export const HANDLE_STORE_NAME = "handles";
const FOREVER_FOLDER_NAME = "_forever_";

export const WOW_FOLDER_KEY = "wowFolder";

interface PermissionHandle {
  queryPermission(options: { mode: string }): Promise<string>;
  requestPermission(options: { mode: string }): Promise<string>;
}

export interface FileContents {
  text: string;
  modifiedAt: number;
}

export interface AccountFile extends FileContents {
  account: string;
}

export interface AccountSaveTime {
  account: string;
  modifiedAt: number;
}

export const BLOCKED_STORAGE = "Your browser blocks this site's storage. Allow cookies and site data for this site, then reload.";

export function isStorageBlocked(): boolean {
  try {
    return !window.localStorage;
  } catch {
    return true;
  }
}

function openHandleDatabase(): Promise<IDBDatabase> {
  return new Promise(function executeOpen(resolve, reject) {
    const request = indexedDB.open(HANDLE_DATABASE_NAME, HANDLE_DATABASE_VERSION);
    request.onupgradeneeded = function createStore() {
      request.result.createObjectStore(HANDLE_STORE_NAME);
    };
    request.onsuccess = function openSucceeded() {
      resolve(request.result);
    };
    request.onerror = function openFailed() {
      if (isStorageBlocked()) {
        reject(new Error(BLOCKED_STORAGE));
        return;
      }
      reject(request.error);
    };
  });
}

function writeDone(database: IDBDatabase, transaction: IDBTransaction): Promise<void> {
  return new Promise(function executeWrite(resolve, reject) {
    transaction.oncomplete = function writeSucceeded() {
      database.close();
      resolve();
    };
    transaction.onerror = function writeFailed() {
      database.close();
      reject(transaction.error);
    };
    transaction.onabort = function writeAborted() {
      database.close();
      reject(transaction.error);
    };
  });
}

async function storeHandle(key: string, handle: FileSystemHandle): Promise<void> {
  const database = await openHandleDatabase();
  const transaction = database.transaction(HANDLE_STORE_NAME, "readwrite");
  transaction.objectStore(HANDLE_STORE_NAME).put(handle, key);
  return writeDone(database, transaction);
}

async function loadHandle(key: string): Promise<FileSystemDirectoryHandle | FileSystemFileHandle | null> {
  const database = await openHandleDatabase();
  return new Promise(function executeLoad(resolve, reject) {
    const request = database.transaction(HANDLE_STORE_NAME).objectStore(HANDLE_STORE_NAME).get(key);
    request.onsuccess = function loadSucceeded() {
      database.close();
      resolve(request.result || null);
    };
    request.onerror = function loadFailed() {
      database.close();
      reject(request.error);
    };
  });
}

async function forgetHandle(key: string): Promise<void> {
  const database = await openHandleDatabase();
  const transaction = database.transaction(HANDLE_STORE_NAME, "readwrite");
  transaction.objectStore(HANDLE_STORE_NAME).delete(key);
  return writeDone(database, transaction);
}

async function ensureReadPermission(handle: FileSystemHandle, askPermission: boolean): Promise<boolean> {
  const permissionHandle = handle as unknown as PermissionHandle;
  let permission = await permissionHandle.queryPermission({ mode: "read" });
  if (permission !== "granted" && askPermission) {
    permission = await permissionHandle.requestPermission({ mode: "read" });
  }
  return permission === "granted";
}

async function childDirectory(directoryHandle: FileSystemDirectoryHandle | null, name: string): Promise<FileSystemDirectoryHandle | null> {
  if (directoryHandle === null) {
    return null;
  }
  try {
    return await directoryHandle.getDirectoryHandle(name);
  } catch (error) {
    return nullIfNotThere(error);
  }
}

export async function addonsDirectory(rootHandle: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle | null> {
  const candidates = [rootHandle];
  const foreverFolder = await childDirectory(rootHandle, FOREVER_FOLDER_NAME);
  if (foreverFolder !== null) {
    candidates.unshift(foreverFolder);
  }
  for (const candidate of candidates) {
    const addons = await childDirectory(await childDirectory(candidate, "Interface"), "AddOns");
    if (addons !== null) {
      return addons;
    }
  }
  return null;
}

async function gameDirectory(rootHandle: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle | null> {
  const foreverFolder = await childDirectory(rootHandle, FOREVER_FOLDER_NAME);
  if (foreverFolder !== null) {
    return foreverFolder;
  }
  if ((await childDirectory(rootHandle, "WTF")) !== null) {
    return rootHandle;
  }
  return null;
}

function nullIfNotThere(error: unknown): null {
  if ((error as Error).name === "TypeMismatchError") {
    return null;
  }
  return nullIfNotFound(error);
}

function nullIfNotFound(error: unknown): null {
  if ((error as Error).name === "NotFoundError") {
    return null;
  }
  throw error;
}

async function openFile(directory: FileSystemDirectoryHandle, fileName: string): Promise<File | null> {
  try {
    const fileHandle = await directory.getFileHandle(fileName);
    return await fileHandle.getFile();
  } catch (error) {
    return nullIfNotFound(error);
  }
}

async function textOf(file: File): Promise<string | null> {
  try {
    return await file.text();
  } catch (error) {
    return nullIfNotFound(error);
  }
}

async function saveText(file: File): Promise<string> {
  try {
    return await file.text();
  } catch {
    return "";
  }
}

async function contentsOf(file: File | null): Promise<FileContents | null> {
  if (file === null) {
    return null;
  }
  const text = await textOf(file);
  if (text === null) {
    return null;
  }
  return { text: text, modifiedAt: file.lastModified };
}

interface AccountSave {
  account: string;
  handle: FileSystemFileHandle;
}

async function accountSaveHandle(account: FileSystemDirectoryHandle, fileName: string): Promise<FileSystemFileHandle | null> {
  try {
    const savedVariables = await account.getDirectoryHandle("SavedVariables");
    return await savedVariables.getFileHandle(fileName);
  } catch {
    return null;
  }
}

async function fileOf(fileHandle: FileSystemFileHandle): Promise<File | null> {
  try {
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

async function readSave(fileHandle: FileSystemFileHandle): Promise<FileContents> {
  const file = await fileOf(fileHandle);
  if (file === null) {
    return { text: "", modifiedAt: 0 };
  }
  return { text: await saveText(file), modifiedAt: file.lastModified };
}

async function accountSaves(rootHandle: FileSystemDirectoryHandle, fileName: string): Promise<AccountSave[]> {
  const game = await gameDirectory(rootHandle);
  if (game === null) {
    return [];
  }
  const accounts = await childDirectory(await childDirectory(game, "WTF"), "Account");
  if (accounts === null) {
    return [];
  }
  const saves: AccountSave[] = [];
  for await (const entry of accounts.values()) {
    if (entry.kind !== "directory") {
      continue;
    }
    const handle = await accountSaveHandle(entry as FileSystemDirectoryHandle, fileName);
    if (handle !== null) {
      saves.push({ account: entry.name, handle: handle });
    }
  }
  return saves;
}

export async function readSavedVariablesFiles(rootHandle: FileSystemDirectoryHandle, fileName: string): Promise<AccountFile[]> {
  const files: AccountFile[] = [];
  for (const saved of await accountSaves(rootHandle, fileName)) {
    const contents = await readSave(saved.handle);
    files.push({ account: saved.account, text: contents.text, modifiedAt: contents.modifiedAt });
  }
  return files;
}

async function saveTime(fileHandle: FileSystemFileHandle): Promise<number> {
  const file = await fileOf(fileHandle);
  if (file === null) {
    return 0;
  }
  return file.lastModified;
}

async function saveTimes(rootHandle: FileSystemDirectoryHandle, fileName: string): Promise<AccountSaveTime[]> {
  const times: AccountSaveTime[] = [];
  for (const saved of await accountSaves(rootHandle, fileName)) {
    times.push({ account: saved.account, modifiedAt: await saveTime(saved.handle) });
  }
  return times;
}

async function openAddonFile(addons: FileSystemDirectoryHandle | null, addonName: string, fileName: string): Promise<File | null> {
  let directory = await childDirectory(addons, addonName);
  const pathParts = fileName.split("/");
  const baseName = pathParts.pop() as string;
  for (const part of pathParts) {
    directory = await childDirectory(directory, part);
  }
  if (directory === null) {
    return null;
  }
  return openFile(directory, baseName);
}

export async function readAddonFile(addons: FileSystemDirectoryHandle | null, addonName: string, fileName: string): Promise<FileContents | null> {
  return contentsOf(await openAddonFile(addons, addonName, fileName));
}

const GAME_FOLDER_PARTS = [FOREVER_FOLDER_NAME, "Interface", "WTF"];
const GAME_VERSION_FOLDER = /^_[a-z_]+_$/;

async function isStillThere(directoryHandle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    await directoryHandle.values().next();
    return true;
  } catch (error) {
    nullIfNotFound(error);
    return false;
  }
}

async function isGameFolder(rootHandle: FileSystemDirectoryHandle): Promise<boolean> {
  if (rootHandle.name === FOREVER_FOLDER_NAME) {
    return isStillThere(rootHandle);
  }
  if (GAME_VERSION_FOLDER.test(rootHandle.name)) {
    return false;
  }
  for (const part of GAME_FOLDER_PARTS) {
    if ((await childDirectory(rootHandle, part)) !== null) {
      return true;
    }
  }
  return false;
}

async function installedAddons(addons: FileSystemDirectoryHandle | null, addonNames: string[]): Promise<string[]> {
  const found: string[] = [];
  for (const addonName of addonNames) {
    if ((await childDirectory(addons, addonName)) !== null) {
      found.push(addonName);
    }
  }
  return found;
}

export const WOW_FOLDER = {
  folderKey: WOW_FOLDER_KEY,
  storeHandle: storeHandle,
  loadHandle: loadHandle,
  forgetHandle: forgetHandle,
  ensureReadPermission: ensureReadPermission,
  addonsDirectory: addonsDirectory,
  openAddonFile: openAddonFile,
  contentsOf: contentsOf,
  readAddonFile: readAddonFile,
  readSavedVariablesFiles: readSavedVariablesFiles,
  saveTimes: saveTimes,
  isGameFolder: isGameFolder,
  installedAddons: installedAddons
};
