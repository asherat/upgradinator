import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { folderReadsDone, forgetFolderData, readWowFolder, sourceStatus, useFolderScope } from "../web/src/folder-data.ts";
import type { DataSource, SourceStatus } from "../web/src/folder-data.ts";
import { folderPermissionNotice, missingDataNotices } from "../web/src/ui/missing-data.ts";
import { removeCharacter, settingsFolderView, undoRemoval } from "../web/src/ui/settings.ts";
import { disconnectFolder, refreshFolderData } from "../web/src/ui/folder-actions.ts";
import { setupStepsView } from "../web/src/ui/setup-steps.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { questieDetails, sampleItem, tsmPrices } from "./helpers/fixtures.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { characterPlan, togglePick } from "../web/src/ui/gear-plan.ts";
import { hideItem, undoNoticeView } from "../web/src/ui/not-interested.ts";
import { selectCharacter, useGearFolderPage } from "../web/src/ui/top-bar.ts";
import { startGearPage } from "../web/src/gear.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import type { Character } from "../web/src/types.ts";

const MODIFIED_AT = 1700000000000;

window.FOREVER_ZONES = { 3: "Badlands", 1517: "Uldaman" };

interface FakeFile {
  kind: "file";
  modifiedAt: number;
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
    modifiedAt: MODIFIED_AT,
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
          return { lastModified: child.modifiedAt, text: child.text };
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
  assert.deepEqual(state.disenchant, { materials: [], excluded: [38], modifiedAt: MODIFIED_AT });
  assert.deepEqual(state.folderCheck, { isGameFolder: true, addons: ["QuestieDB"] });
});

test("a QuestieDB with no records the planner can read counts as unreadable, not as found", async function emptyQuestieIsUnreadable() {
  const { state } = resetPlanner();
  function gameWith(toc: string): FakeFolder {
    return folder("_forever_", { Interface: folder("Interface", { AddOns: folder("AddOns", { QuestieDB: folder("QuestieDB", { "QuestieDB_Forever.toc": file(toc) }) }) }) });
  }
  let root = gameWith("## Interface: 16001\r\n## Version: 9.9\r\n## X-Other-1: abc\r\n");
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  await readWowFolder(false);
  assert.equal(state.questie, null);
  assert.equal(state.folderErrors.questie, "QuestieDB holds no records the planner can read.");
  assert.equal(sourceStatus("questie"), "unreadable");
  root = gameWith("## Version: 9.9\r\n## X-Item-25-S: abc\r\n");
  await readWowFolder(false);
  assert.equal(state.folderErrors.questie, undefined);
  assert.equal(sourceStatus("questie"), "found");
});

test("Questie's dungeon file places the entrances and names the area inside a dungeon that our zone list lacks, and the simulator names a creature Questie doesn't", async function readsDungeonFile() {
  const { state } = resetPlanner();
  window.FOREVER_NPC_NAMES = { 253861: "Elder Minderel" };
  const toc = buildToc([
    tocLine("Item-200-2", encodeBase64([253861])),
    tocLine("Npc-253861-S", encodeBase64({ 9: 1337 }))
  ]);
  useFolderScope({
    currentPriceScope: function noScope() {
      return { ruleset: "", faction: "" };
    },
    questieItemIds: function oneItem() {
      return [200];
    },
    questieQuestIds: function noQuests() {
      return [];
    }
  });
  const dungeons = folder("Zones", { "dungeons.lua": file('local dungeons = {\r\n    [1337] = {"Uldaman",{1517,10033},3,{{3, 44.6, 12.1}}}, -- quests are 1517\r\n}') });
  const root = folder("_forever_", { Interface: folder("Interface", { AddOns: folder("AddOns", { QuestieDB: folder("QuestieDB", { "QuestieDB_Forever.toc": file(toc), support: folder("support", { Forever: folder("Forever", { Zones: dungeons }) }) }) }) }) });
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  await readWowFolder(false);
  assert.equal(state.questie?.items[200].sources[0].zone, "Uldaman");
  assert.equal(state.questie?.items[200].sources[0].npc, "Elder Minderel");
  assert.deepEqual(state.questie?.dungeonEntrances, { Uldaman: { zone: "Badlands", x: 44.6, y: 12.1 } });
});

test("a folder that is there but can't be opened is a read error, not a missing addon", async function unopenableFolderIsReadError() {
  const { state } = resetPlanner();
  const addons = folder("AddOns", {});
  addons.getDirectoryHandle = async function locked() {
    throw Object.assign(new Error("the folder is locked"), { name: "NoModificationAllowedError" });
  };
  const root = folder("_forever_", { Interface: folder("Interface", { AddOns: addons }) });
  WOW_FOLDER.loadHandle = async function fakeHandle() {
    return root as unknown as FileSystemDirectoryHandle;
  };
  await readWowFolder(false);
  assert.equal(state.folderErrors.questie, "the folder is locked");
  assert.equal(sourceStatus("questie"), "unreadable");
});

test("an account whose saved variables can't be opened is skipped, and the other accounts are still read", async function skipsUnopenableAccount() {
  const { state } = resetPlanner();
  const root = gameWithSaves({ Main: save("New", NEW_SAVED_AT, "0.6.0"), Locked: save("Old", OLD_SAVED_AT, "0.4.0") }, {});
  const accounts = await (await root.getDirectoryHandle("WTF")).getDirectoryHandle("Account");
  const locked = await accounts.getDirectoryHandle("Locked");
  locked.getDirectoryHandle = async function held() {
    throw Object.assign(new Error("the folder is in use"), { name: "InvalidStateError" });
  };
  useFolder(root);
  await readWowFolder(false);
  assert.equal(state.folderErrors.addon, undefined);
  assert.deepEqual(Object.keys(state.snapshots), ["new-hero"]);
  localStorage.clear();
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
    "[\"level\"] = 44,",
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
  useFolder(gameWithSaves({ Main: save("New", NEW_SAVED_AT, "0.4.0"), Old: save("Old", OLD_SAVED_AT, "0.6.0") }, {}));
  await readWowFolder(false);
  assert.equal(state.addonVersion, "0.4.0", "the addon that wrote the newest save");
  removeCharacter("new-hero");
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
  localStorage.clear();
});

function statusesOf(sources: DataSource[]): Record<string, SourceStatus> {
  const statuses: Record<string, SourceStatus> = {};
  for (const source of sources) {
    statuses[source] = sourceStatus(source);
  }
  return statuses;
}

test("QuestieDB and prices are missing, couldn't be read or found, and prices without this auction house are told apart", function fileSourceStatuses() {
  const { state } = resetPlanner();
  const sources: DataSource[] = ["questie", "tsm"];
  state.folderErrors = {};
  assert.deepEqual(statusesOf(sources), { questie: "missing", tsm: "missing" });
  state.folderErrors = { questie: "bad record", tsm: "bad file" };
  assert.deepEqual(statusesOf(sources), { questie: "unreadable", tsm: "unreadable" });
  state.folderErrors = {};
  state.questie = questieDetails({});
  state.tsm = tsmPrices({ scope: null });
  assert.deepEqual(statusesOf(sources), { questie: "found", tsm: "no-scope" });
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
  assert.equal(statusLine.textContent, "Updated. Removed from your gear plan because you equipped or outgrew them: Picked Helm. No longer upgrades, so dropped from your not-interested list: item 999. No upgrades left in The Deadmines, so it's no longer skipped.");
  assert.deepEqual(character.skippedDungeons, []);
  localStorage.clear();
});

interface GearPageSetUp {
  statusLine: { textContent: string; dataset: Record<string, string> };
  redraws: number;
}

function noListener(): void {
  return;
}

function openGearPage(): GearPageSetUp {
  const page: GearPageSetUp = { statusLine: { textContent: "", dataset: {} }, redraws: 0 };
  globalThis.document = { getElementById: function statusElement() { return page.statusLine; }, addEventListener: noListener } as unknown as Document;
  usePageRedraw(function countedRedraw() {
    page.redraws += 1;
  });
  useGearFolderPage();
  return page;
}

function closeGearPage(): void {
  Reflect.deleteProperty(globalThis, "document");
  localStorage.clear();
}

function countFolderReads(): { count: number } {
  const reads = { count: 0 };
  const loadHandle = WOW_FOLDER.loadHandle;
  WOW_FOLDER.loadHandle = function countedLoad(key) {
    reads.count += 1;
    return loadHandle(key);
  };
  return reads;
}

const WORN_HELM = sampleItem({ id: 20, name: "Picked Helm", slot: "HEAD", stats: { AGILITY: 10 } });
const WORN_HELM_REMOVED = "Removed from your gear plan because you equipped or outgrew them: Picked Helm.";

function gameWearingHelm(): FakeFolder {
  return gameWithSaves({ Main: wearing("Test", "|cnIQ2:|Hitem:20::::::::44:1484:::::::::|h[Picked Helm]|h|r") }, {});
}

async function gearPageRead(): Promise<void> {
  await folderReadsDone();
  await nextTurn();
}

test("opening the gear page drops the picks you equipped since, and says something only when it dropped one", async function openingPrunes() {
  const { state } = resetPlanner([WORN_HELM]);
  togglePick("HEAD", WORN_HELM);
  useFolder(gameWearingHelm());
  const page = openGearPage();
  startGearPage();
  await gearPageRead();
  assert.equal(page.statusLine.textContent, WORN_HELM_REMOVED);
  assert.deepEqual(state.settings.characters[0].plans, { "druid-feral-cat": {} });
  page.statusLine.textContent = "";
  startGearPage();
  await gearPageRead();
  assert.equal(page.statusLine.textContent, "");
  closeGearPage();
});

test("a Refresh ends the offer to undo the last hide", async function refreshEndsUndo() {
  resetPlanner([WORN_HELM]);
  useFolder(gameWearingHelm());
  openGearPage();
  hideItem(WORN_HELM.id);
  assert.equal(undoNoticeView(), "Hid Picked Helm.");
  await refreshFolderData();
  assert.equal(undoNoticeView(), null);
  closeGearPage();
});

test("choosing a character on the gear page drops the picks it equipped and redraws once, without reading the folder again", function selectPrunes() {
  const { state, character, snapshot } = resetPlanner([WORN_HELM]);
  const other: Character = { slug: "other-hero", displayName: "Other Hero" };
  state.settings.characters.push(other);
  state.snapshots[other.slug] = Object.assign({}, snapshot);
  togglePick("HEAD", WORN_HELM);
  snapshot.equipment = { HEAD: WORN_HELM };
  state.settings.selectedCharacterSlug = other.slug;
  state.wowFolderConnected = true;
  useFolder(null);
  const reads = countFolderReads();
  const page = openGearPage();
  selectCharacter(character.slug);
  assert.equal(page.statusLine.textContent, WORN_HELM_REMOVED);
  assert.deepEqual(characterPlan(character), {});
  assert.equal(page.redraws, 1);
  selectCharacter(other.slug);
  assert.equal(page.statusLine.textContent, "", "another character's message goes");
  assert.equal(page.redraws, 2);
  assert.equal(reads.count, 0);
  closeGearPage();
});

test("choosing a character of another auction house drops its worn picks only once its prices are read", async function selectPrunesAfterRead() {
  const { state, character } = resetPlanner([WORN_HELM], { hiddenItemIds: [999] });
  togglePick("HEAD", WORN_HELM);
  state.wowFolderConnected = true;
  state.tsm = tsmPrices({ scope: "Normal-Alliance", readFor: { ruleset: "Normal", faction: "Alliance" } });
  scopeOf("Normal", "Horde");
  useFolder(gameWearingHelm());
  const reads = countFolderReads();
  const page = openGearPage();
  selectCharacter(character.slug);
  assert.equal(state.tsm, null);
  assert.deepEqual(character.hiddenItemIds, [999]);
  await gearPageRead();
  assert.equal(reads.count, 1);
  assert.deepEqual(characterPlan(character), {});
  assert.deepEqual(character.hiddenItemIds, []);
  assert.match(page.statusLine.textContent, /Picked Helm/);
  closeGearPage();
});

function allianceScope(): { ruleset: string; faction: string } {
  return { ruleset: "Normal", faction: "Alliance" };
}

function noIds(): number[] {
  return [];
}

test("choosing a character of another auction house drops the old prices at once", async function selectDropsOtherPrices() {
  const { state } = resetPlanner();
  openGearPage();
  useFolder(null);
  useFolderScope({ currentPriceScope: allianceScope, questieItemIds: noIds, questieQuestIds: noIds });
  state.tsm = tsmPrices({ scope: "Normal-Horde", readFor: { ruleset: "Normal", faction: "Horde" } });
  selectCharacter("test-hero");
  assert.equal(state.tsm, null);
  await folderReadsDone();
  closeGearPage();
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

function scopeOf(ruleset: string, faction: string): void {
  useFolderScope({
    currentPriceScope: function pageScope() {
      return { ruleset: ruleset, faction: faction };
    },
    questieItemIds: function noItems() {
      return [];
    },
    questieQuestIds: function noQuests() {
      return [];
    }
  });
}

function noticeKeys(): string[] {
  return missingDataNotices().map(function keyOf(notice) {
    return notice.key;
  });
}

function nextTurn(): Promise<void> {
  return new Promise(function waitTurn(resolve) {
    setImmediate(resolve);
  });
}

test("no source notice shows while the folder's first read is running, and no price notice while no character gives an auction house", async function quietUntilRead() {
  const { state } = resetPlanner();
  scopeOf("Normal", "Horde");
  let pricesAsked = false;
  let givePrices = function notYet(text: string): void {
    assert.fail(text);
  };
  const appData = file("");
  appData.text = function heldPrices(): Promise<string> {
    pricesAsked = true;
    return new Promise(function waitForPrices(resolve) {
      givePrices = resolve;
    });
  };
  useFolder(gameWithSaves({}, { TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": appData }) }));
  const reading = readWowFolder(false);
  while (!pricesAsked) {
    await nextTurn();
  }
  assert.equal(state.wowFolderConnected, true);
  assert.deepEqual(noticeKeys(), []);
  givePrices("no prices here");
  await reading;
  assert.deepEqual(noticeKeys(), ["questie", "price-scope"]);
  scopeOf("", "");
  assert.deepEqual(noticeKeys(), ["questie"]);
  forgetFolderData();
  state.wowFolderConnected = true;
  assert.deepEqual(noticeKeys(), []);
  state.wowFolderConnected = false;
});

function refusedRead(): Promise<never> {
  return Promise.reject(new DOMException("The file changed while it was read", "NotReadableError"));
}

test("a Questie or TSM file that is there but can't be read says it couldn't be read, never that it isn't installed", async function unreadableFiles() {
  const { state } = resetPlanner();
  scopeOf("Normal", "Horde");
  const questie = folder("QuestieDB", {});
  questie.getFileHandle = refusedRead;
  const appData = file("");
  appData.text = refusedRead;
  const disenchant = file("");
  disenchant.text = refusedRead;
  useFolder(gameWithSaves({}, {
    QuestieDB: questie,
    TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": appData }),
    TradeSkillMaster: folder("TradeSkillMaster", { LibTSMData: folder("LibTSMData", { Destroy: folder("Destroy", { "Disenchant.lua": disenchant }) }) })
  }));
  await readWowFolder(false);
  assert.deepEqual(Object.keys(state.folderErrors).sort(), ["disenchant", "questie", "tsm"]);
  assert.deepEqual(statusesOf(["questie", "tsm"]), { questie: "unreadable", tsm: "unreadable" });
  assert.deepEqual(missingDataNotices().map(function titleOf(notice) { return notice.title; }), ["QuestieDB couldn't be read", "Auction house prices couldn't be read."]);
});

test("a Refresh reads the prices and the disenchant table again only when their file is newer or another auction house counts", async function skipsUnchangedPrices() {
  const { state } = resetPlanner();
  state.disenchant = null;
  scopeOf("Normal", "Horde");
  const appData = file("no prices here");
  const disenchant = file("");
  useFolder(gameWithSaves({}, {
    TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": appData }),
    TradeSkillMaster: folder("TradeSkillMaster", { LibTSMData: folder("LibTSMData", { Destroy: folder("Destroy", { "Disenchant.lua": disenchant }) }) })
  }));
  await readWowFolder(false);
  const prices = state.tsm;
  const table = state.disenchant;
  assert.ok(prices !== null && table !== null);
  await readWowFolder(false);
  assert.equal(state.tsm, prices);
  assert.equal(state.disenchant, table);
  scopeOf("PvP", "Horde");
  await readWowFolder(false);
  assert.deepEqual(state.tsm?.readFor, { ruleset: "PvP", faction: "Horde" });
  const pvpPrices = state.tsm;
  appData.modifiedAt = MODIFIED_AT + 1000;
  disenchant.modifiedAt = MODIFIED_AT + 1000;
  await readWowFolder(false);
  assert.notEqual(state.tsm, pvpPrices);
  assert.notEqual(state.disenchant, table);
  forgetFolderData();
});

test("a save that is there but can't be read is still a save that couldn't be read, never the addon's read error", async function refusedSave() {
  const { state } = resetPlanner();
  const locked = file("");
  locked.text = refusedRead;
  useFolder(gameWithSaves({ Main: locked }, {}));
  await readWowFolder(false);
  assert.equal(state.unreadableSave, true);
  assert.equal(state.folderErrors.addon, undefined);
  localStorage.clear();
});

test("a source that couldn't be read keeps saying so while the next read runs", async function errorKeptDuringRead() {
  const { state } = resetPlanner();
  scopeOf("Normal", "Horde");
  const appData = file("");
  appData.text = refusedRead;
  useFolder(gameWithSaves({}, { TradeSkillMaster_AppHelper: folder("TradeSkillMaster_AppHelper", { "AppData.lua": appData }) }));
  await readWowFolder(false);
  assert.equal(sourceStatus("tsm"), "unreadable");
  let pricesAsked = false;
  let givePrices = function notYet(text: string): void {
    assert.fail(text);
  };
  appData.text = function heldPrices(): Promise<string> {
    pricesAsked = true;
    return new Promise(function waitForPrices(resolve) {
      givePrices = resolve;
    });
  };
  const reading = readWowFolder(false);
  while (!pricesAsked) {
    await nextTurn();
  }
  assert.equal(sourceStatus("tsm"), "unreadable");
  givePrices("no prices here");
  await reading;
  assert.equal(state.folderErrors.tsm, undefined);
  assert.equal(sourceStatus("tsm"), "no-scope");
});
