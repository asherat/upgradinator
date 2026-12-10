import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { readWowFolder } from "../web/src/folder-data.ts";
import { folderPermissionNotice } from "../web/src/ui/missing-data.ts";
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
  assert.deepEqual(Object.keys(state.folderErrors).sort(), ["addon", "tsm"]);
  assert.equal(state.folderErrors.addon, "accounts unreadable");
  assert.equal(state.inventory, null);
  assert.equal(state.tsm, null);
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
