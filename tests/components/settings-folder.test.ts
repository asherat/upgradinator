import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";

const calls = vi.hoisted(function sharedCalls() {
  return { picked: 0, disconnected: 0 };
});

interface SourceRow {
  key: string;
  text: string;
  className: string;
}

const CONNECTED_SOURCES: SourceRow[] = [
  { key: "addon-status", text: "Upgradinator addon: 3 characters", className: "source-found" },
  { key: "questie-status", text: "QuestieDB: found", className: "source-found" },
  { key: "tsm-status", text: "TradeSkillMaster: couldn't be read", className: "" }
];

const folder = reactive({ status: "Connected.", sources: CONNECTED_SOURCES, canDisconnect: true });

vi.mock("../../web/src/ui/settings.ts", function settingsMock() {
  return {
    settingsFolderView: function view() {
      return { status: folder.status, sources: folder.sources, canDisconnect: folder.canDisconnect };
    }
  };
});
vi.mock("../../web/src/ui/folder-actions.ts", function folderActionsMock() {
  return {
    pickFolderAndRead: function pick() { calls.picked += 1; },
    disconnectFolder: function disconnect() { calls.disconnected += 1; }
  };
});

const SettingsFolder = (await import("../../web/src/components/SettingsFolder.vue")).default;

beforeEach(function resetCalls() {
  calls.picked = 0;
  calls.disconnected = 0;
  folder.status = "Connected.";
  folder.sources = CONNECTED_SOURCES;
  folder.canDisconnect = true;
});

function settingsFolder() {
  return mount(SettingsFolder);
}

test("the tab says which folder to pick and that it's only read", function intro() {
  const intro = settingsFolder().find("p.muted");
  expect(intro.findAll("code").map(function textOf(code) { return code.text(); })).toEqual(["World of Warcraft", "_forever_"]);
  expect(intro.text()).toContain("The planner only reads it and never uploads it.");
});

test("the folder status follows what the folder is: connected, not connected or the wrong folder", async function folderStatus() {
  const view = settingsFolder();
  const status = view.find("#wow-folder-status");
  expect(status.classes()).toContain("folder-status");
  expect(status.text()).toBe("Connected.");
  folder.status = "Not connected.";
  await view.vm.$nextTick();
  expect(status.text()).toBe("Not connected.");
  folder.status = "That isn't the World of Warcraft folder. Pick the one that holds _forever_.";
  await view.vm.$nextTick();
  expect(status.text()).toBe("That isn't the World of Warcraft folder. Pick the one that holds _forever_.");
});

test("each source has its own line, marked only when it was found", function sourceRows() {
  const rows = settingsFolder().findAll(".source-checklist li");
  expect(rows.map(function idOf(row) { return row.attributes("id"); })).toEqual(["addon-status", "questie-status", "tsm-status"]);
  expect(rows.map(function textOf(row) { return row.text(); })).toEqual(["Upgradinator addon: 3 characters", "QuestieDB: found", "TradeSkillMaster: couldn't be read"]);
  expect(rows.map(function foundOf(row) { return row.classes().includes("source-found"); })).toEqual([true, true, false]);
});

test("a source that gets found on the next read turns green without reopening the tab", async function sourceFoundLater() {
  const view = settingsFolder();
  folder.sources = [{ key: "tsm-status", text: "TradeSkillMaster: prices from 22 Dec, 18:40", className: "source-found" }];
  await view.vm.$nextTick();
  const rows = view.findAll(".source-checklist li");
  expect(rows.length).toBe(1);
  expect(rows[0].text()).toBe("TradeSkillMaster: prices from 22 Dec, 18:40");
  expect(rows[0].classes()).toContain("source-found");
});

test("Connect opens the folder picker and reads the folder, and doesn't disconnect", async function connects() {
  const view = settingsFolder();
  const connect = view.find("#wow-folder-connect-button");
  expect(connect.text()).toBe("Connect WoW folder");
  expect(connect.attributes("type")).toBe("button");
  await connect.trigger("click");
  expect(calls.picked).toBe(1);
  expect(calls.disconnected).toBe(0);
});

test("Disconnect is a quiet link beside Connect that forgets the folder", async function disconnects() {
  const view = settingsFolder();
  const disconnect = view.find("#wow-folder-disconnect-button");
  expect(disconnect.text()).toBe("Disconnect");
  expect(disconnect.classes()).toContain("link");
  expect(view.findAll(".inline-fields button").length).toBe(2);
  await disconnect.trigger("click");
  expect(calls.disconnected).toBe(1);
  expect(calls.picked).toBe(0);
});

test("without a folder there is no source list and nothing to disconnect", function noFolder() {
  folder.sources = [];
  folder.canDisconnect = false;
  const view = settingsFolder();
  expect(view.find(".source-checklist").exists()).toBe(false);
  expect(view.findAll(".inline-fields button").map(function idOf(button) { return button.attributes("id"); })).toEqual(["wow-folder-connect-button"]);
});

test("a folded hint under the buttons explains Chrome's Program Files refusal", function programFilesHint() {
  const hint = settingsFolder().find("details.program-files-hint");
  expect(hint.attributes("open")).toBeUndefined();
  expect(hint.find("summary").text()).toBe("Chrome says the folder \"contains system files\"?");
  expect(hint.text()).toContain("Locate the game");
});
