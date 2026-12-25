import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { WOW_FOLDER, addonsDirectory, readAddonFile, readSavedVariablesFiles } from "../web/src/wow-folder.ts";
import { asHandle, fakeFile, fakeFolder, notFound } from "./helpers/fake-folder.ts";
import type { FakeFolder } from "./helpers/fake-folder.ts";

function movedFolder(name: string): FakeFolder {
  async function gone(): Promise<never> {
    throw notFound();
  }
  async function* noEntries(): AsyncGenerator<FakeFolder> {
    yield* [];
    throw notFound();
  }
  return Object.assign(fakeFolder(name, {}), { getDirectoryHandle: gone, getFileHandle: gone, values: noEntries });
}

function gameFolder(name: string): FakeFolder {
  return fakeFolder(name, {
    Interface: fakeFolder("Interface", {
      AddOns: fakeFolder("AddOns", {
        QuestieDB: fakeFolder("QuestieDB", {
          "QuestieDB_Forever.toc": fakeFile("toc text"),
          support: fakeFolder("support", { Forever: fakeFolder("Forever", { Zones: fakeFolder("Zones", { "dungeons.lua": fakeFile("dungeons text") }) }) })
        })
      })
    }),
    WTF: fakeFolder("WTF", {
      Account: fakeFolder("Account", {
        "123456#1": fakeFolder("123456#1", { SavedVariables: fakeFolder("SavedVariables", { "TradeSkillMaster.lua": fakeFile("first account") }) }),
        "789#1": fakeFolder("789#1", { SavedVariables: fakeFolder("SavedVariables", {}) }),
        "SavedVariables.txt": fakeFile("not an account")
      })
    })
  });
}

function databaseThatFails(message: string): object {
  return {
    open: function open(): object {
      const request = { error: new Error(message), onerror: function unset(): void { return; } };
      queueMicrotask(function fail() { request.onerror(); });
      return request;
    }
  };
}

test("a browser that blocks the site's storage is told to allow it, and any other storage failure keeps its own message", async function explainsBlockedStorage(context) {
  context.after(function removeDatabase() { Reflect.deleteProperty(globalThis, "indexedDB"); });
  Object.assign(globalThis, { indexedDB: databaseThatFails("the disk is full") });
  await assert.rejects(WOW_FOLDER.loadHandle(WOW_FOLDER.folderKey), { message: "the disk is full" });
  context.mock.getter(globalThis, "localStorage", function blocked(): Storage {
    throw new Error("Access is denied for this document.");
  });
  const told = { message: "Your browser blocks this site's storage. Allow cookies and site data for this site, then reload." };
  await assert.rejects(WOW_FOLDER.loadHandle(WOW_FOLDER.folderKey), told);
  await assert.rejects(WOW_FOLDER.storeHandle(WOW_FOLDER.folderKey, asHandle(gameFolder("_forever_"))), told);
});

test("finds AddOns in the World of Warcraft folder or the _forever_ folder, never an AddOns folder picked as the game", async function findsAddonsInTheWorld() {
  const forever = gameFolder("_forever_");
  assert.equal((await addonsDirectory(asHandle(fakeFolder("World of Warcraft", { _forever_: forever }))))?.name, "AddOns");
  assert.equal((await addonsDirectory(asHandle(forever)))?.name, "AddOns");
  assert.equal(await addonsDirectory(asHandle(fakeFolder("AddOns", {}))), null);
  assert.equal(await addonsDirectory(asHandle(fakeFolder("Desktop", {}))), null);
});

test("reads an addon file, also from a subfolder", async function readsAnAddonFileAlso() {
  const addons = await addonsDirectory(asHandle(fakeFolder("World of Warcraft", { _forever_: gameFolder("_forever_") })));
  assert.deepEqual(await readAddonFile(addons, "QuestieDB", "QuestieDB_Forever.toc"), { text: "toc text", modifiedAt: 1700000000000 });
  assert.equal((await readAddonFile(addons, "QuestieDB", "support/Forever/Zones/dungeons.lua"))?.text, "dungeons text");
  assert.equal(await readAddonFile(addons, "QuestieDB", "support/Nowhere/dungeons.lua"), null);
  assert.equal(await readAddonFile(addons, "TradeSkillMaster", "AppData.lua"), null);
  assert.equal(await readAddonFile(null, "QuestieDB", "QuestieDB_Forever.toc"), null);
});

test("reads a saved-variables file from every account that has one", async function readsASavedVariablesFile() {
  const files = await readSavedVariablesFiles(asHandle(gameFolder("_forever_")), "TradeSkillMaster.lua");
  assert.deepEqual(files, [{ account: "123456#1", text: "first account", modifiedAt: 1700000000000 }]);
  assert.deepEqual(await readSavedVariablesFiles(asHandle(fakeFolder("Desktop", {})), "TradeSkillMaster.lua"), []);
});

test("a saved-variables file that can't be read while WoW writes it comes back empty with its file time, so the reader can tell and a return check doesn't read it again", async function keepsUnreadableSave() {
  const writing = fakeFile("half written");
  writing.text = async function unreadable() {
    throw new Error("NotReadableError");
  };
  const game = fakeFolder("_forever_", { WTF: fakeFolder("WTF", { Account: fakeFolder("Account", { "1#1": fakeFolder("1#1", { SavedVariables: fakeFolder("SavedVariables", { "Upgradinator.lua": writing }) }) }) }) });
  assert.deepEqual(await readSavedVariablesFiles(asHandle(game), "Upgradinator.lua"), [{ account: "1#1", text: "", modifiedAt: 1700000000000 }]);
});

test("a _forever_ folder that was moved away since it was picked is no game folder any more, and one that can't be opened is an error", async function noticesMovedFolder() {
  assert.equal(await WOW_FOLDER.isGameFolder(asHandle(movedFolder("_forever_"))), false);
  assert.equal(await WOW_FOLDER.isGameFolder(asHandle(movedFolder("World of Warcraft"))), false);
  const locked = movedFolder("_forever_");
  locked.values = async function* refused(): AsyncGenerator<FakeFolder> {
    yield* [];
    throw new Error("the folder is locked");
  };
  await assert.rejects(WOW_FOLDER.isGameFolder(asHandle(locked)), /the folder is locked/);
});

test("a WoW folder is the game folder, the _forever_ folder or one holding Interface or WTF, but never another game version's folder", async function recognisesGameFolders() {
  const wow = WOW_FOLDER.isGameFolder;
  assert.equal(await wow(asHandle(fakeFolder("World of Warcraft", { _forever_: fakeFolder("_forever_", {}) }))), true);
  assert.equal(await wow(asHandle(fakeFolder("_forever_", {}))), true);
  assert.equal(await wow(asHandle(fakeFolder("Games", { WTF: fakeFolder("WTF", {}) }))), true);
  assert.equal(await wow(asHandle(fakeFolder("_retail_", { Interface: fakeFolder("Interface", {}), WTF: fakeFolder("WTF", {}) }))), false);
  assert.equal(await wow(asHandle(fakeFolder("AddOns", { QuestieDB: fakeFolder("QuestieDB", {}) }))), false);
  assert.equal(await wow(asHandle(fakeFolder("Documents", {}))), false);
});
