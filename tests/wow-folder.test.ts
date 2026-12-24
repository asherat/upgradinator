import test from "node:test";
import assert from "node:assert/strict";
import { WOW_FOLDER, addonsDirectory, readAddonFile, readSavedVariablesFiles } from "../web/src/wow-folder.ts";

interface FakeFile {
  kind: "file";
  text: string;
  unreadable?: boolean;
}

interface FakeFolder {
  kind: "directory";
  name: string;
  getDirectoryHandle(childName: string): Promise<FakeFolder>;
  getFileHandle(childName: string): Promise<{ getFile(): Promise<{ lastModified: number; text(): Promise<string> }> }>;
  values(): AsyncGenerator<FakeFolder | { kind: "file"; name: string }>;
}

function notFound(): Error {
  const error = new Error("not found");
  error.name = "NotFoundError";
  return error;
}

function file(text: string): FakeFile {
  return { kind: "file", text: text };
}

function asHandle(fake: FakeFolder): FileSystemDirectoryHandle {
  return fake as unknown as FileSystemDirectoryHandle;
}

function folder(name: string, children: Record<string, FakeFile | FakeFolder>): FakeFolder {
  return {
    kind: "directory",
    name: name,
    getDirectoryHandle: async function getDirectoryHandle(childName: string): Promise<FakeFolder> {
      const child = children[childName];
      if (!child || child.kind !== "directory") {
        throw notFound();
      }
      return child;
    },
    getFileHandle: async function getFileHandle(childName: string): Promise<{ getFile(): Promise<{ lastModified: number; text(): Promise<string> }> }> {
      const child = children[childName];
      if (!child || child.kind !== "file") {
        throw notFound();
      }
      return { getFile: async function getFile() { return { lastModified: 1700000000000, text: async function text() { if (child.unreadable) { throw new Error("NotReadableError"); } return child.text; } }; } };
    },
    values: async function* values(): AsyncGenerator<FakeFolder | { kind: "file"; name: string }> {
      for (const childName of Object.keys(children)) {
        const child = children[childName];
        if (child.kind === "directory") {
          yield child;
        } else {
          yield { kind: "file", name: childName };
        }
      }
    }
  };
}

function movedFolder(name: string): FakeFolder {
  async function gone(): Promise<never> {
    throw notFound();
  }
  async function* noEntries(): AsyncGenerator<FakeFolder> {
    yield* [];
    throw notFound();
  }
  return { kind: "directory", name: name, getDirectoryHandle: gone, getFileHandle: gone, values: noEntries };
}

function gameFolder(name: string): FakeFolder {
  return folder(name, {
    Interface: folder("Interface", {
      AddOns: folder("AddOns", {
        QuestieDB: folder("QuestieDB", {
          "QuestieDB_Forever.toc": file("toc text"),
          support: folder("support", { Forever: folder("Forever", { Zones: folder("Zones", { "dungeons.lua": file("dungeons text") }) }) })
        })
      })
    }),
    WTF: folder("WTF", {
      Account: folder("Account", {
        "123456#1": folder("123456#1", { SavedVariables: folder("SavedVariables", { "TradeSkillMaster.lua": file("first account") }) }),
        "789#1": folder("789#1", { SavedVariables: folder("SavedVariables", {}) }),
        "SavedVariables.txt": file("not an account")
      })
    })
  });
}

test("finds AddOns in the World of Warcraft folder or the _forever_ folder, never an AddOns folder picked as the game", async function findsAddonsInTheWorld() {
  const forever = gameFolder("_forever_");
  assert.equal((await addonsDirectory(asHandle(folder("World of Warcraft", { _forever_: forever }))))?.name, "AddOns");
  assert.equal((await addonsDirectory(asHandle(forever)))?.name, "AddOns");
  assert.equal(await addonsDirectory(asHandle(folder("AddOns", {}))), null);
  assert.equal(await addonsDirectory(asHandle(folder("Desktop", {}))), null);
});

test("reads an addon file, also from a subfolder", async function readsAnAddonFileAlso() {
  const addons = await addonsDirectory(asHandle(folder("World of Warcraft", { _forever_: gameFolder("_forever_") })));
  assert.deepEqual(await readAddonFile(addons, "QuestieDB", "QuestieDB_Forever.toc"), { text: "toc text", modifiedAt: 1700000000000 });
  assert.equal((await readAddonFile(addons, "QuestieDB", "support/Forever/Zones/dungeons.lua"))?.text, "dungeons text");
  assert.equal(await readAddonFile(addons, "QuestieDB", "support/Nowhere/dungeons.lua"), null);
  assert.equal(await readAddonFile(addons, "TradeSkillMaster", "AppData.lua"), null);
  assert.equal(await readAddonFile(null, "QuestieDB", "QuestieDB_Forever.toc"), null);
});

test("reads a saved-variables file from every account that has one", async function readsASavedVariablesFile() {
  const files = await readSavedVariablesFiles(asHandle(gameFolder("_forever_")), "TradeSkillMaster.lua");
  assert.deepEqual(files, [{ account: "123456#1", text: "first account", modifiedAt: 1700000000000 }]);
  assert.deepEqual(await readSavedVariablesFiles(asHandle(folder("Desktop", {})), "TradeSkillMaster.lua"), []);
});

test("a saved-variables file that can't be read while WoW writes it comes back empty with its file time, so the reader can tell and a return check doesn't read it again", async function keepsUnreadableSave() {
  const writing: FakeFile = { kind: "file", text: "half written", unreadable: true };
  const game = folder("_forever_", { WTF: folder("WTF", { Account: folder("Account", { "1#1": folder("1#1", { SavedVariables: folder("SavedVariables", { "Upgradinator.lua": writing }) }) }) }) });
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
  assert.equal(await wow(asHandle(folder("World of Warcraft", { _forever_: folder("_forever_", {}) }))), true);
  assert.equal(await wow(asHandle(folder("_forever_", {}))), true);
  assert.equal(await wow(asHandle(folder("Games", { WTF: folder("WTF", {}) }))), true);
  assert.equal(await wow(asHandle(folder("_retail_", { Interface: folder("Interface", {}), WTF: folder("WTF", {}) }))), false);
  assert.equal(await wow(asHandle(folder("AddOns", { QuestieDB: folder("QuestieDB", {}) }))), false);
  assert.equal(await wow(asHandle(folder("Documents", {}))), false);
});
