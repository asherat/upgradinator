import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { readWowFolder, sourceStatus, useFolderScope } from "../web/src/folder-data.ts";
import type { DataSource, SourceStatus } from "../web/src/folder-data.ts";
import { folderPermissionNotice } from "../web/src/ui/missing-data.ts";
import { removeCharacter, settingsFolderView, undoRemoval } from "../web/src/ui/settings.ts";
import { disconnectFolder, refreshFolderData } from "../web/src/ui/folder-actions.ts";
import { setupStepsView } from "../web/src/ui/setup-steps.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { questieDetails, sampleItem, tsmPrices } from "./helpers/fixtures.ts";
import { togglePick } from "../web/src/ui/gear-plan.ts";
import { selectCharacter, useGearFolderPage } from "../web/src/ui/top-bar.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import type { QuestieDetails } from "../web/src/questie.ts";

const MODIFIED_AT = 1700000000000;

interface FakeFile {
  kind: "file";
  text(): Promise<string>;
}

interface FakeFolder {
  kind: "directory";
  name: string;
  queryPermission(): Promise<string>;
  getDirectoryHandle(childName: string): Promise<FakeFolder>;
  getFileHandle(childName: string): Promise<{ getFile(): Promise<{ lastModified: number; text(): Promise<string> }> }>;
  values(): AsyncGenerator<FakeFolder>;
}

function notFound(): Error {
  const error = new Error("not found");
  error.name = "NotFoundError";
  return error;
}

function file(contents: string): FakeFile {
  return {
    kind: "file",
    text: async function text() {
      return contents;
    }
  };
}

function folder(name: string, children: Record<string, FakeFile | FakeFolder>): FakeFolder {
  return {
    kind: "directory",
    name: name,
    queryPermission: async function queryPermission() {
      return "granted";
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
          return { lastModified: MODIFIED_AT, text: child.text };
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
}

function brokenAccounts(): FakeFolder {
  const accounts = folder("Account", {});
  accounts.values = async function* values() {
    yield* [];
    throw new Error("accounts unreadable");
  };
  return accounts;
}

test("each source is read by itself: one that fails leaves the others, and an unchanged Questie isn't read again", async function readsEachSource() {
  const { state } = resetPlanner();
  let questieReads = 0;
  const questieFile = file("");
  questieFile.text = async function countedRead() {
    questieReads += 1;
    return "";
  };
  const root = folder("_forever_", {
    Interface: folder("Interface", {
      AddOns: folder("AddOns", {
        QuestieDB: folder("QuestieDB", { "QuestieDB_Forever.toc": questieFile }),
        TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": file("no prices here") }),
        TradeSkillMaster: folder("TradeSkillMaster", {
          LibTSMData: folder("LibTSMData", {
            Destroy: folder("Destroy", { "Disenchant.lua": file("") }),
            Item: folder("Item", { "NonDisenchantable.lua": file("NonDisenchantable.All = {\r\n\t[\"i:38\"] = true,\r\n}") })
          })
        })
      })
    }),
    WTF: folder("WTF", { Account: brokenAccounts() })
  });
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  const known = { modifiedAt: MODIFIED_AT } as QuestieDetails;
  state.questie = known;
  await readWowFolder(false);
  assert.equal(state.wowFolderConnected, true);
  assert.equal(questieReads, 0);
  assert.equal(state.questie, known);
  assert.deepEqual(Object.keys(state.folderErrors), ["addon"]);
  assert.equal(state.folderErrors.addon, "accounts unreadable");
  assert.equal(state.inventory, null);
  assert.equal(state.tsm?.scope, null);
  assert.deepEqual(state.disenchant, { materials: [], excluded: [38] });
  assert.deepEqual(state.folderCheck, { isGameFolder: true, addons: ["QuestieDB"] });
});

test("a known folder Chrome wants permission for again is told apart from no folder, with a notice to allow it", async function needsPermissionAgain() {
  const { state } = resetPlanner();
  const root = folder("_forever_", {});
  let permission = "prompt";
  root.queryPermission = async function askedAgain() {
    return permission;
  };
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  await readWowFolder(false);
  assert.equal(state.wowFolderConnected, false);
  assert.equal(state.folderNeedsPermission, true);
  assert.equal(folderPermissionNotice()?.title, "Chrome asks again before reading your WoW folder.");
  assert.equal(folderPermissionNotice()?.text, " Until you allow it, drops, vendors, prices and some quest rewards are missing. ");
  permission = "granted";
  await readWowFolder(false);
  assert.equal(state.folderNeedsPermission, false);
  assert.equal(folderPermissionNotice(), null);
  WOW_FOLDER.loadHandle = async function noHandle() {
    return null;
  };
  await readWowFolder(false);
  assert.equal(state.folderNeedsPermission, false);
});

test("a folder without the game's folders isn't the WoW folder, and has none of the setup addons", async function checksWrongFolder() {
  const { state } = resetPlanner();
  const root = folder("Documents", { Photos: folder("Photos", {}) });
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  await readWowFolder(false);
  assert.equal(state.wowFolderConnected, true);
  assert.deepEqual(state.folderCheck, { isGameFolder: false, addons: [] });
  WOW_FOLDER.loadHandle = async function noHandle() {
    return null;
  };
  await readWowFolder(false);
  assert.equal(state.folderCheck, null);
});

function save(name: string, savedAt: number, addonVersion: string): FakeFile {
  return file([
    "UpgradinatorDB = {",
    "[\"characters\"] = {",
    "[\"" + name + "-Hero\"] = {",
    "[\"savedAt\"] = " + savedAt + ",",
    "[\"character\"] = {",
    "[\"name\"] = \"" + name + "\",",
    "[\"surname\"] = \"Hero\",",
    "[\"className\"] = \"Druid\",",
    "[\"factionGroup\"] = \"Horde\",",
    "},",
    "[\"bags\"] = {",
    "[2589] = 5,",
    "},",
    "},",
    "},",
    "[\"addonVersion\"] = \"" + addonVersion + "\",",
    "}"
  ].join("\r\n"));
}

function gameWithSaves(saves: Record<string, FakeFile>, addons: Record<string, FakeFolder>): FakeFolder {
  const accounts: Record<string, FakeFolder> = {};
  for (const account of Object.keys(saves)) {
    accounts[account] = folder(account, { SavedVariables: folder("SavedVariables", { "Upgradinator.lua": saves[account] }) });
  }
  return folder("_forever_", {
    Interface: folder("Interface", { AddOns: folder("AddOns", addons) }),
    WTF: folder("WTF", { Account: folder("Account", accounts) })
  });
}

function useFolder(root: FakeFolder | null): void {
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
}

const OLD_SAVED_AT = 1700000000;
const NEW_SAVED_AT = 1790000000;

test("characters removed in the settings don't decide the addon version or the character counts", async function removedSavesLeftOut() {
  const { state } = resetPlanner();
  usePageRedraw(function noRedraw() {
    return;
  });
  useFolder(gameWithSaves({ Main: save("New", NEW_SAVED_AT, "0.6.0"), Old: save("Old", OLD_SAVED_AT, "0.4.0") }, {}));
  await readWowFolder(false);
  assert.equal(state.addonVersion, "0.4.0");
  removeCharacter("old-hero");
  assert.equal(state.addonVersion, "0.6.0");
  await readWowFolder(false);
  assert.equal(state.addonVersion, "0.6.0");
  assert.equal(setupStepsView().steps[2].note, "Found 1 character");
  assert.match(settingsFolderView().sources[0].text, /: 1 character, saved/);
  undoRemoval();
  assert.equal(state.addonVersion, "0.4.0");
  localStorage.clear();
});

test("with no folder, everything read from it is forgotten, bags and disenchanting included", async function forgetsEverything() {
  const { state } = resetPlanner();
  state.inventory = { characters: {}, modifiedAt: MODIFIED_AT };
  state.disenchant = { materials: [], excluded: [38] };
  useFolder(null);
  await readWowFolder(false);
  assert.equal(state.inventory, null);
  assert.equal(state.disenchant, null);
  state.disenchant = { materials: [], excluded: [38] };
  WOW_FOLDER.forgetHandle = async function forgotten() {
    return;
  };
  globalThis.document = { getElementById: function statusLine() { return { textContent: "", dataset: {} }; } } as unknown as Document;
  await disconnectFolder();
  Reflect.deleteProperty(globalThis, "document");
  assert.equal(state.disenchant, null);
});

test("a save that can't be read is flagged by itself, never as the addon's read error", async function unreadableSaveFlag() {
  const { state } = resetPlanner();
  useFolder(gameWithSaves({ Main: file("") }, {}));
  await readWowFolder(false);
  assert.equal(state.unreadableSave, true);
  assert.equal(state.folderErrors.addon, undefined);
  assert.equal(settingsFolderView().sources[0].text, "Upgradinator addon: a save couldn't be read.");
  assert.equal(settingsFolderView().sources[3].text, "Inventory: couldn't read the addon's saves.");
  localStorage.clear();
});

function statusesOf(sources: DataSource[]): Record<string, SourceStatus> {
  const statuses: Record<string, SourceStatus> = {};
  for (const source of sources) {
    statuses[source] = sourceStatus(source);
  }
  return statuses;
}

test("QuestieDB, prices and the disenchant table are missing, couldn't be read or found, and prices without this auction house are told apart", function fileSourceStatuses() {
  const { state } = resetPlanner();
  const sources: DataSource[] = ["questie", "tsm", "disenchant"];
  state.folderErrors = {};
  assert.deepEqual(statusesOf(sources), { questie: "missing", tsm: "missing", disenchant: "missing" });
  state.folderErrors = { questie: "bad record", tsm: "bad file", disenchant: "bad table" };
  assert.deepEqual(statusesOf(sources), { questie: "unreadable", tsm: "unreadable", disenchant: "unreadable" });
  state.folderErrors = {};
  state.questie = questieDetails({});
  state.tsm = tsmPrices({ scope: null });
  state.disenchant = { materials: [], excluded: [] };
  assert.deepEqual(statusesOf(sources), { questie: "found", tsm: "no-scope", disenchant: "found" });
  state.tsm = tsmPrices({ scope: "Normal-Horde" });
  assert.equal(sourceStatus("tsm"), "found");
});

test("the addon and its inventory are missing without saves, found with one, and couldn't be read when a save or the saves fail", async function addonSourceStatuses() {
  const sources: DataSource[] = ["addon", "inventory"];
  resetPlanner();
  useFolder(gameWithSaves({}, {}));
  await readWowFolder(false);
  assert.deepEqual(statusesOf(sources), { addon: "missing", inventory: "missing" });
  useFolder(gameWithSaves({ Main: save("New", NEW_SAVED_AT, "0.6.0") }, {}));
  await readWowFolder(false);
  assert.deepEqual(statusesOf(sources), { addon: "found", inventory: "found" });
  localStorage.clear();
  resetPlanner();
  useFolder(gameWithSaves({ Main: file("") }, {}));
  await readWowFolder(false);
  assert.deepEqual(statusesOf(sources), { addon: "unreadable", inventory: "unreadable" });
  localStorage.clear();
  resetPlanner();
  useFolder(folder("_forever_", { Interface: folder("Interface", { AddOns: folder("AddOns", {}) }), WTF: folder("WTF", { Account: brokenAccounts() }) }));
  await readWowFolder(false);
  assert.deepEqual(statusesOf(sources), { addon: "unreadable", inventory: "unreadable" });
  localStorage.clear();
});

test("an AppData.lua without prices yet says to let the TSM app sync, never to install it", async function tsmWithoutPrices() {
  const { state } = resetPlanner();
  useFolderScope({
    currentPriceScope: function normalHorde() {
      return { ruleset: "Normal", faction: "Horde" };
    },
    questieItemIds: function noItems() {
      return [];
    },
    questieQuestIds: function noQuests() {
      return [];
    }
  });
  useFolder(gameWithSaves({}, { TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": file("no prices here") }) }));
  await readWowFolder(false);
  assert.equal(state.folderErrors.tsm, undefined);
  assert.equal(state.tsm?.scope, null);
  const tsmStatus = settingsFolderView().sources[2].text;
  assert.doesNotMatch(tsmStatus, /Install|Pick/);
  assert.match(tsmStatus, /Normal Horde auction house/);
  state.wowFolderConnected = false;
  state.tsm = tsmPrices({ scope: "Normal-Horde" });
  assert.equal(settingsFolderView().status, "Not connected.");
});

function wearing(name: string, headLink: string): FakeFile {
  const lines = (save(name, NEW_SAVED_AT, "0.6.0") as unknown as { text(): Promise<string> });
  const wearingFile = file("");
  wearingFile.text = async function withHelm() {
    return (await lines.text()).replace("[\"bags\"] = {", "[\"equipment\"] = {\r\n[\"HEAD\"] = \"" + headLink + "\",\r\n},\r\n[\"bags\"] = {");
  };
  return wearingFile;
}

test("the gear page's Refresh says what it dropped: equipped or outgrown picks, items that are no upgrade, dungeons with no upgrades left", async function refreshMessages() {
  const helm = sampleItem({ id: 20, name: "Picked Helm", slot: "HEAD", stats: { AGILITY: 10 } });
  const { state, character } = resetPlanner([helm], { hiddenItemIds: [999], skippedDungeons: ["The Deadmines"] });
  togglePick("HEAD", helm);
  state.questie = questieDetails({ items: {}, modifiedAt: MODIFIED_AT });
  const questieToc = folder("QuestieDB", { "QuestieDB_Forever.toc": file("") });
  useFolder(gameWithSaves({ Main: wearing("Test", "|cnIQ2:|Hitem:20::::::::44:1484:::::::::|h[Picked Helm]|h|r") }, { QuestieDB: questieToc }));
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = { getElementById: function statusElement() { return statusLine; } } as unknown as Document;
  useGearFolderPage();
  await refreshFolderData();
  Reflect.deleteProperty(globalThis, "document");
  assert.equal(statusLine.textContent, "Updated. Removed from your lists because you equipped or outgrew them: Picked Helm. No longer upgrades, so dropped from your not-interested list: item 999. No upgrades left in The Deadmines, so it's no longer skipped.");
  assert.deepEqual(character.skippedDungeons, []);
  localStorage.clear();
});

test("choosing a character on the gear page redraws through the page's own redraw", async function selectRedraws() {
  resetPlanner();
  let redraws = 0;
  usePageRedraw(function countedRedraw() {
    redraws += 1;
  });
  useFolder(null);
  selectCharacter("test-hero");
  await new Promise(function settled(resolve) {
    setTimeout(resolve, 0);
  });
  assert.equal(redraws, 2);
  localStorage.clear();
});

test("a gear page Refresh that Chrome isn't allowed to read says nothing was updated and leaves the plan alone", async function refusedRefresh() {
  const helm = sampleItem({ id: 20, name: "Picked Helm", slot: "HEAD", stats: { AGILITY: 10 } });
  const { state, character } = resetPlanner([helm], { hiddenItemIds: [999] });
  state.addonCharacters = [{ slug: "test-hero", displayName: "Test Hero", savedAt: 1, record: {}, perks: null, addonVersion: "0.6.0" }];
  const root = folder("_forever_", {});
  root.queryPermission = async function askedAgain() {
    return "prompt";
  };
  const refusingRoot = Object.assign(root, {
    requestPermission: async function refused() {
      return "denied";
    }
  });
  useFolder(refusingRoot);
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = { getElementById: function statusElement() { return statusLine; } } as unknown as Document;
  useGearFolderPage();
  await refreshFolderData();
  Reflect.deleteProperty(globalThis, "document");
  assert.equal(state.folderNeedsPermission, true);
  assert.equal(statusLine.textContent, "");
  assert.deepEqual(character.hiddenItemIds, [999]);
});

test("the WoW folder settings say when the folder just picked isn't the game's", function refusedInSettings() {
  const { state } = resetPlanner();
  state.wowFolderConnected = false;
  state.folderCheck = { isGameFolder: false, addons: [] };
  assert.equal(settingsFolderView().status, "That isn't the World of Warcraft folder. Pick the one that holds _forever_.");
  state.folderCheck = null;
  assert.equal(settingsFolderView().status, "Not connected.");
});
