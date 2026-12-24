import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { checkSetupAgain, connectSetupFolder, recheckSetupOnReturn, setupStepsView } from "../web/src/ui/setup-steps.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import { connectFolder, disconnectFolder, refreshFolderData } from "../web/src/ui/folder-actions.ts";
import { useGearFolderPage } from "../web/src/ui/top-bar.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { reportPageError } from "../web/src/ui/page-errors.ts";
import type { AddonCharacter } from "../web/src/addon.ts";

function stepSummary(): string[][] {
  return setupStepsView().steps.map(function summaryOf(step) {
    const buttons: string[] = [];
    if (step.showsConnect) {
      buttons.push("connect");
    }
    if (step.showsCheckAgain) {
      buttons.push("check");
    }
    return [step.classes, String(step.isDone), step.note, buttons.join(",")];
  });
}

function savedCharacter(): AddonCharacter {
  return { slug: "test-hero", displayName: "Test Hero", savedAt: 1, record: {}, perks: null, addonVersion: "0.5.0" };
}

function setUp(): ReturnType<typeof resetPlanner>["state"] {
  const { state } = resetPlanner();
  window.showDirectoryPicker = async function picker() {
    return {} as FileSystemDirectoryHandle;
  };
  state.wowFolderConnected = false;
  state.folderCheck = null;
  state.addonCharacters = null;
  return state;
}

test("before a folder is connected, connecting it is the step to do and the others wait", function beforeConnecting() {
  setUp();
  assert.equal(setupStepsView().readsFolders, true);
  assert.deepEqual(stepSummary(), [
    ["setup-step setup-step-now", "false", "Pick the World of Warcraft folder.", "connect"],
    ["setup-step setup-step-later", "false", "", ""],
    ["setup-step setup-step-later", "false", "", ""]
  ]);
});

test("a folder that isn't the game's says so and stays the step to do", function wrongFolder() {
  const state = setUp();
  state.wowFolderConnected = true;
  state.folderCheck = { isGameFolder: false, addons: [] };
  assert.deepEqual(stepSummary()[0], ["setup-step setup-step-now", "false", "That isn't the World of Warcraft folder. Pick the one that holds _forever_.", "connect"]);
});

test("with the game folder connected, the addon step says what is still missing", function addonStep() {
  const state = setUp();
  state.wowFolderConnected = true;
  state.folderCheck = { isGameFolder: true, addons: [] };
  assert.deepEqual(stepSummary().slice(0, 2), [
    ["setup-step setup-step-done", "true", "Connected", ""],
    ["setup-step setup-step-now", "false", "Not in your AddOns folder yet.", "check"]
  ]);
  state.folderCheck = { isGameFolder: true, addons: ["Upgradinator"] };
  assert.equal(stepSummary()[1][2], "Found Upgradinator, not QuestieDB yet.");
});

test("with both addons installed, the save is the step to do until a character is found", function saveStep() {
  const state = setUp();
  state.wowFolderConnected = true;
  state.folderCheck = { isGameFolder: true, addons: ["Upgradinator", "QuestieDB"] };
  assert.deepEqual(stepSummary().slice(1), [
    ["setup-step setup-step-done", "true", "Found Upgradinator and QuestieDB", ""],
    ["setup-step setup-step-now", "false", "No save yet. WoW writes it on /reload or log out.", "check"]
  ]);
  state.addonCharacters = [savedCharacter()];
  assert.deepEqual(stepSummary()[2], ["setup-step setup-step-done", "true", "Found 1 character", ""]);
});

test("a browser that can't read folders gets no steps to follow", function noFolderPicker() {
  setUp();
  Reflect.deleteProperty(window, "showDirectoryPicker");
  assert.equal(setupStepsView().readsFolders, false);
});

function settled(): Promise<void> {
  return new Promise(function later(resolve) {
    setTimeout(resolve, 0);
  });
}

test("coming back to the tab or clicking into the browser reads the folder again while setup is open, and not otherwise", async function rechecksOnReturn() {
  const state = setUp();
  const listeners: Record<string, () => void> = {};
  const page = { visibilityState: "hidden", addEventListener: function listen(name: string, listener: () => void) { listeners[name] = listener; } };
  globalThis.document = page as unknown as Document;
  window.addEventListener = function listenOnWindow(name: string, listener: () => void) {
    listeners["window " + name] = listener;
  } as typeof window.addEventListener;
  let reads = 0;
  WOW_FOLDER.loadHandle = async function countedHandle() {
    reads += 1;
    return null;
  };
  recheckSetupOnReturn();
  state.snapshots = {};
  state.wowFolderConnected = true;
  listeners.visibilitychange();
  page.visibilityState = "visible";
  listeners.visibilitychange();
  listeners["window focus"]();
  await settled();
  assert.equal(reads, 1);
  state.wowFolderConnected = true;
  listeners["window focus"]();
  await settled();
  assert.equal(reads, 2);
  state.wowFolderConnected = false;
  listeners.visibilitychange();
  await settled();
  assert.equal(reads, 2);
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(window, "addEventListener");
});

interface FakeFolder {
  kind: "directory";
  name: string;
  queryPermission(): Promise<string>;
  requestPermission?(): Promise<string>;
  getDirectoryHandle(childName: string): Promise<FakeFolder>;
  getFileHandle(): Promise<never>;
  values(): AsyncGenerator<FakeFolder>;
}

function fakeFolder(name: string, children: FakeFolder[]): FakeFolder {
  return {
    kind: "directory",
    name: name,
    queryPermission: async function granted() {
      return "granted";
    },
    getDirectoryHandle: async function child(childName: string) {
      for (const candidate of children) {
        if (candidate.name === childName) {
          return candidate;
        }
      }
      throw Object.assign(new Error("not found"), { name: "NotFoundError" });
    },
    getFileHandle: async function noFile(): Promise<never> {
      throw Object.assign(new Error("not found"), { name: "NotFoundError" });
    },
    values: async function* none() {
      yield* [];
    }
  };
}

test("the folder step uses the folder already chosen when the game is in it, and opens the picker otherwise", async function connectsStoredFolder() {
  setUp();
  let pickerOpened = 0;
  window.showDirectoryPicker = async function countedPicker(): Promise<FileSystemDirectoryHandle> {
    pickerOpened += 1;
    const cancelled = new Error("cancelled");
    cancelled.name = "AbortError";
    throw cancelled;
  };
  WOW_FOLDER.loadHandle = async function storedGameFolder() {
    return fakeFolder("World of Warcraft", [fakeFolder("WTF", [])]) as unknown as FileSystemDirectoryHandle;
  };
  await connectSetupFolder();
  assert.equal(pickerOpened, 0);
  assert.equal(setupStepsView().steps[0].isDone, true);
  WOW_FOLDER.loadHandle = async function storedOtherFolder() {
    return fakeFolder("Documents", []) as unknown as FileSystemDirectoryHandle;
  };
  await connectSetupFolder();
  assert.equal(pickerOpened, 1);
});

test("a tool page's Connect asks Chrome again for the folder it knows, instead of opening the picker", async function connectAsksAgain() {
  const state = setUp();
  let pickerOpened = 0;
  window.showDirectoryPicker = async function countedPicker(): Promise<FileSystemDirectoryHandle> {
    pickerOpened += 1;
    return {} as FileSystemDirectoryHandle;
  };
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = { getElementById: function findStatusLine() { return statusLine; } } as unknown as Document;
  const stored = fakeFolder("World of Warcraft", [fakeFolder("WTF", [])]);
  let asked = 0;
  stored.queryPermission = async function askAgain() {
    return "prompt";
  };
  stored.requestPermission = async function allowed() {
    asked += 1;
    return "granted";
  };
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return stored as unknown as FileSystemDirectoryHandle;
  };
  let answer = "denied";
  stored.requestPermission = async function answered() {
    asked += 1;
    return answer;
  };
  state.folderNeedsPermission = true;
  await connectFolder();
  assert.equal(state.folderNeedsPermission, true);
  assert.equal(statusLine.textContent, "");
  answer = "granted";
  await connectFolder();
  assert.equal(pickerOpened, 0);
  assert.equal(asked, 2);
  assert.equal(state.wowFolderConnected, true);
  assert.equal(state.folderNeedsPermission, false);
  assert.equal(statusLine.textContent, "Prices and bags updated.");
  state.folderNeedsPermission = true;
  WOW_FOLDER.forgetHandle = async function forgotten() {
    return;
  };
  await disconnectFolder();
  assert.equal(state.folderNeedsPermission, false);
  Reflect.deleteProperty(globalThis, "document");
});

test("after the game moved, setup asks for the folder again, and a tool page's Refresh never says prices were updated", async function movedGameFolder() {
  const state = setUp();
  const moved = fakeFolder("_forever_", []);
  moved.values = async function* gone() {
    yield* [];
    throw Object.assign(new Error("not found"), { name: "NotFoundError" });
  };
  WOW_FOLDER.loadHandle = async function storedFolder() {
    return moved as unknown as FileSystemDirectoryHandle;
  };
  const statusLine = { textContent: "", dataset: {} as Record<string, string> };
  globalThis.document = { getElementById: function findStatusLine() { return statusLine; } } as unknown as Document;
  await refreshFolderData();
  Reflect.deleteProperty(globalThis, "document");
  assert.equal(state.wowFolderConnected, true);
  assert.equal(statusLine.textContent, "That isn't the World of Warcraft folder. Pick the one that holds _forever_.");
  assert.equal(statusLine.dataset.kind, "error");
  assert.deepEqual(stepSummary()[0], ["setup-step setup-step-now", "false", "That isn't the World of Warcraft folder. Pick the one that holds _forever_.", "connect"]);
});

test("a refused folder is said once: in the status bar on a page without setup, by the setup step on the gear page", async function refusalSaidOnce() {
  const state = setUp();
  state.snapshots = {};
  window.showDirectoryPicker = async function wrongFolder(): Promise<FileSystemDirectoryHandle> {
    return fakeFolder("Documents", []) as unknown as FileSystemDirectoryHandle;
  };
  WOW_FOLDER.loadHandle = async function noFolder() {
    return null;
  };
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = { getElementById: function findStatusLine() { return statusLine; } } as unknown as Document;
  await connectFolder();
  assert.equal(statusLine.textContent, "That isn't the World of Warcraft folder. Pick the one that holds _forever_.");
  statusLine.textContent = "";
  useGearFolderPage();
  await connectSetupFolder();
  assert.equal(setupStepsView().steps[0].note, "That isn't the World of Warcraft folder. Pick the one that holds _forever_.");
  assert.equal(statusLine.textContent, "");
  Reflect.deleteProperty(globalThis, "document");
});

test("a page that fails to redraw after a good read isn't reported as a folder error", async function redrawFailureIsNoFolderError() {
  setUp();
  WOW_FOLDER.loadHandle = async function noFolder() {
    return null;
  };
  const statusLine = { textContent: "", dataset: {} as Record<string, string> };
  globalThis.document = { getElementById: function findStatusLine() { return statusLine; } } as unknown as Document;
  usePageRedraw(function brokenRedraw() {
    throw new Error("broken view");
  });
  const logged = console.error;
  console.error = function quiet() {
    return;
  };
  try {
    await assert.rejects(checkSetupAgain(), /broken view/);
    assert.equal(statusLine.textContent, "");
    reportPageError(new Error("broken view"));
    assert.equal(statusLine.textContent, "Something went wrong (broken view). Reload the page, and report it if it happens again.");
    assert.equal(statusLine.dataset.kind, "error");
  } finally {
    console.error = logged;
    usePageRedraw(function nothing() {
      return;
    });
    Reflect.deleteProperty(globalThis, "document");
  }
});
