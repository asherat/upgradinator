import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { readWowFolder } from "../web/src/folder-data.ts";
import { disconnectFolder, pickFolderAndRead, refreshOnReturn } from "../web/src/ui/folder-actions.ts";
import { useGearFolderPage } from "../web/src/ui/top-bar.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";

interface FakeSave {
  kind: "file";
  lastModified: number;
  reads: number;
  locked: boolean;
}

interface FakeFolder {
  kind: "directory";
  name: string;
  permission: string;
  permissionRequests: number;
  queryPermission(): Promise<string>;
  requestPermission(): Promise<string>;
  getDirectoryHandle(childName: string): Promise<FakeFolder>;
  getFileHandle(childName: string): Promise<{ getFile(): Promise<{ lastModified: number; text(): Promise<string> }> }>;
  values(): AsyncGenerator<FakeFolder>;
}

function notFound(): Error {
  const error = new Error("not found");
  error.name = "NotFoundError";
  return error;
}

function save(lastModified: number): FakeSave {
  return { kind: "file", lastModified: lastModified, reads: 0, locked: false };
}

function folder(name: string, children: Record<string, FakeSave | FakeFolder>): FakeFolder {
  const fake: FakeFolder = {
    kind: "directory",
    name: name,
    permission: "granted",
    permissionRequests: 0,
    queryPermission: async function queryPermission() {
      return fake.permission;
    },
    requestPermission: async function requestPermission() {
      fake.permissionRequests += 1;
      return fake.permission;
    },
    getDirectoryHandle: async function getDirectoryHandle(childName: string) {
      const child = children[childName];
      if (!child || child.kind !== "directory") {
        throw notFound();
      }
      return child;
    },
    getFileHandle: async function getFileHandle(childName: string) {
      const child = children[childName];
      if (!child || child.kind !== "file") {
        throw notFound();
      }
      return {
        getFile: async function getFile() {
          return {
            lastModified: child.lastModified,
            text: async function text() {
              child.reads += 1;
              if (child.locked) {
                throw new Error("locked");
              }
              return "UpgradinatorDB = {\r\n}\r\n";
            }
          };
        }
      };
    },
    values: async function* values() {
      for (const childName of Object.keys(children)) {
        const child = children[childName];
        if (child.kind === "directory") {
          yield child;
        }
      }
    }
  };
  return fake;
}

function gameWithSaves(saves: Record<string, FakeSave>): FakeFolder {
  const accounts: Record<string, FakeFolder> = {};
  for (const account of Object.keys(saves)) {
    accounts[account] = folder(account, { SavedVariables: folder("SavedVariables", { "Upgradinator.lua": saves[account] }) });
  }
  return folder("World of Warcraft", { _forever_: folder("_forever_", { WTF: folder("WTF", { Account: folder("Account", accounts) }) }) });
}

interface FakePage {
  visibilityState: string;
  listeners: Record<string, () => void>;
}

function listeningPage(): FakePage {
  const page: FakePage = { visibilityState: "visible", listeners: {} };
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = {
    get visibilityState() {
      return page.visibilityState;
    },
    addEventListener: function listen(name: string, listener: () => void) {
      page.listeners[name] = listener;
    },
    getElementById: function statusElement() {
      return statusLine;
    }
  } as unknown as Document;
  window.addEventListener = function listenOnWindow(name: string, listener: () => void) {
    page.listeners["window " + name] = listener;
  } as typeof window.addEventListener;
  return page;
}

function forgetPage(): void {
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(window, "addEventListener");
}

function settled(): Promise<void> {
  return new Promise(function later(resolve) {
    setTimeout(resolve, 0);
  });
}

test("the newest save time comes from every account's save without reading one", async function newestSaveTime() {
  const first = save(100);
  const second = save(250);
  const root = gameWithSaves({ MAINACCOUNT: first, SECONDACCOUNT: second });
  const newest = await WOW_FOLDER.newestSaveTime(root as unknown as FileSystemDirectoryHandle, "Upgradinator.lua");
  assert.equal(newest, 250);
  assert.equal(first.reads + second.reads, 0);
});

test("coming back to the tab reads the folder again only when the addon saved since the last read", async function readsOnReturn() {
  const { state } = resetPlanner();
  const saved = save(100);
  const root = gameWithSaves({ MAINACCOUNT: saved });
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  const page = listeningPage();
  await readWowFolder(false);
  assert.equal(saved.reads, 1);
  refreshOnReturn();
  page.listeners["window focus"]();
  await settled();
  assert.equal(saved.reads, 1, "an unchanged save isn't read again");
  saved.lastModified = 200;
  page.listeners.visibilitychange();
  page.listeners["window focus"]();
  await settled();
  assert.equal(saved.reads, 2, "a newer save is read once, though both events fire");
  page.visibilityState = "hidden";
  saved.lastModified = 300;
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 2, "leaving the tab reads nothing");
  page.visibilityState = "visible";
  root.permission = "prompt";
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 2, "a folder Chrome wants permission for again isn't read");
  assert.equal(root.permissionRequests, 0, "and Chrome isn't asked");
  assert.equal(state.folderNeedsPermission, true, "the page shows its Allow notice instead");
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 2, "nor while the page says permission is needed");
  root.permission = "granted";
  await readWowFolder(true);
  assert.equal(saved.reads, 3);
  forgetPage();
});

test("a check that ends after a Disconnect or another read started reads nothing more", async function staleCheck() {
  const { state } = resetPlanner();
  const saved = save(100);
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return gameWithSaves({ MAINACCOUNT: saved }) as unknown as FileSystemDirectoryHandle;
  };
  const page = listeningPage();
  await readWowFolder(false);
  refreshOnReturn();
  saved.lastModified = 200;
  page.listeners.visibilitychange();
  state.wowFolderConnected = false;
  await settled();
  assert.equal(saved.reads, 1, "disconnected while the save time was checked");
  state.wowFolderConnected = true;
  page.listeners.visibilitychange();
  const manualRead = readWowFolder(false);
  await manualRead;
  await settled();
  assert.equal(saved.reads, 2, "only the read already running reads the save");
  forgetPage();
});

test("a save that couldn't be read is tried once more on a return, then not again until it changes", async function lockedSave() {
  resetPlanner();
  const saved = save(100);
  saved.locked = true;
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return gameWithSaves({ MAINACCOUNT: saved }) as unknown as FileSystemDirectoryHandle;
  };
  const page = listeningPage();
  await readWowFolder(false);
  refreshOnReturn();
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 2, "WoW may have finished writing it within the same file time");
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 2, "a save that stays locked isn't read on every return");
  saved.locked = false;
  saved.lastModified = 200;
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 3);
  forgetPage();
});

test("no return check runs while a folder is being picked", async function noCheckWhilePicking() {
  resetPlanner();
  const saved = save(100);
  const root = gameWithSaves({ MAINACCOUNT: saved });
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  WOW_FOLDER.storeHandle = async function stored() {
    return undefined;
  };
  const page = listeningPage();
  await readWowFolder(false);
  refreshOnReturn();
  let choose: (folder: FileSystemDirectoryHandle) => void = function notYet() {
    return undefined;
  };
  window.showDirectoryPicker = function picker() {
    return new Promise(function waitForChoice(resolve) {
      choose = resolve;
    });
  } as typeof window.showDirectoryPicker;
  const picking = pickFolderAndRead();
  saved.lastModified = 200;
  page.listeners["window focus"]();
  await settled();
  assert.equal(saved.reads, 1);
  choose(root as unknown as FileSystemDirectoryHandle);
  await picking;
  assert.equal(saved.reads, 2, "only the picked folder is read");
  forgetPage();
});

test("Disconnect waits for a return check, so it can't bring back the Allow notice", async function disconnectWaitsForCheck() {
  const { state } = resetPlanner();
  const root = gameWithSaves({ MAINACCOUNT: save(100) });
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  WOW_FOLDER.forgetHandle = async function forgotten() {
    return undefined;
  };
  const page = listeningPage();
  await readWowFolder(false);
  refreshOnReturn();
  root.permission = "prompt";
  WOW_FOLDER.loadHandle = async function slowFolder() {
    await settled();
    return root as unknown as FileSystemDirectoryHandle;
  };
  page.listeners.visibilitychange();
  await disconnectFolder();
  await settled();
  await settled();
  assert.equal(state.wowFolderConnected, false);
  assert.equal(state.folderNeedsPermission, false);
  forgetPage();
});

test("Disconnect waits for a read still running, so it can't bring the folder back", async function disconnectWaits() {
  const { state } = resetPlanner();
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return gameWithSaves({ MAINACCOUNT: save(100) }) as unknown as FileSystemDirectoryHandle;
  };
  WOW_FOLDER.forgetHandle = async function forgotten() {
    return undefined;
  };
  listeningPage();
  const reading = readWowFolder(false);
  await Promise.all([reading, disconnectFolder()]);
  assert.equal(state.wowFolderConnected, false);
  assert.equal(state.folderCheck, null);
  forgetPage();
});

test("the gear page leaves coming back to the tab to setup while setup shows", async function leavesSetupAlone() {
  const { state } = resetPlanner();
  const saved = save(100);
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return gameWithSaves({ MAINACCOUNT: saved }) as unknown as FileSystemDirectoryHandle;
  };
  const page = listeningPage();
  useGearFolderPage();
  await readWowFolder(false);
  refreshOnReturn();
  state.settings.selectedCharacterSlug = null;
  state.snapshots = {};
  saved.lastModified = 200;
  page.listeners.visibilitychange();
  await settled();
  assert.equal(saved.reads, 1);
  forgetPage();
});
