import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";

const calls = vi.hoisted(function sharedCalls() {
  const selected: string[] = [];
  const clicks: string[] = [];
  return { selected: selected, clicks: clicks };
});

interface Shown {
  options: { slug: string; name: string }[];
  selectedSlug: string | null;
  hasNoCharacters: boolean;
  needsFolder: boolean;
}

const shown: Shown = reactive({ options: [], selectedSlug: null, hasNoCharacters: true, needsFolder: true });

vi.mock("../../web/src/ui/top-bar.ts", function topBarMock() {
  return {
    topBarControlsView: function view() { return shown; },
    selectCharacter: function select(slug: string) { calls.selected.push(slug); }
  };
});
vi.mock("../../web/src/ui/folder-actions.ts", async function folderActionsMock() {
  const { ref } = await import("vue");
  return {
    isReading: ref(false),
    connectFolder: function connect() { calls.clicks.push("connect"); },
    refreshFolderData: function refresh() { calls.clicks.push("refresh"); }
  };
});
vi.mock("../../web/src/ui/settings.ts", function settingsMock() {
  return {
    openSettings: function open() { calls.clicks.push("settings"); }
  };
});

const TopBarControls = (await import("../../web/src/components/TopBarControls.vue")).default;
const { isReading } = await import("../../web/src/ui/folder-actions.ts");

function showTwoCharacters(): void {
  shown.options = [{ slug: "mira-stonebrook", name: "Mira Stonebrook" }, { slug: "doran-kettleby", name: "Doran Kettleby" }];
  shown.selectedSlug = "doran-kettleby";
  shown.hasNoCharacters = false;
  shown.needsFolder = false;
}

beforeEach(function resetCalls() {
  calls.selected.length = 0;
  calls.clicks.length = 0;
  isReading.value = false;
  shown.options = [];
  shown.selectedSlug = null;
  shown.hasNoCharacters = true;
  shown.needsFolder = true;
});

function controls() {
  return mount(TopBarControls);
}

test("before a folder is connected the bar offers Connect and Settings, and no character list or Refresh", async function notConnected() {
  const view = controls();
  expect(view.find("#character-select").attributes("hidden")).toBeDefined();
  expect(view.findAll("#character-select option").length).toBe(0);
  expect(view.find("#refresh-button").exists()).toBe(false);
  const connect = view.find("#connect-button");
  expect(connect.text()).toBe("Connect WoW folder");
  expect(connect.classes()).toContain("primary");
  await connect.trigger("click");
  expect(calls.clicks).toEqual(["connect"]);
});

test("a connected folder without characters offers Refresh, with the character list still hidden", async function connectedWithoutCharacters() {
  shown.needsFolder = false;
  const view = controls();
  expect(view.find("#connect-button").exists()).toBe(false);
  expect(view.find("#character-select").attributes("hidden")).toBeDefined();
  await view.find("#refresh-button").trigger("click");
  expect(calls.clicks).toEqual(["refresh"]);
});

test("the character list names every character with the selected one chosen", function characterList() {
  showTwoCharacters();
  const view = controls();
  const select = view.find("#character-select");
  expect(select.attributes("hidden")).toBeUndefined();
  expect(select.attributes("aria-label")).toBe("Character");
  const options = view.findAll("#character-select option");
  expect(options.map(function textOf(option) { return option.text(); })).toEqual(["Mira Stonebrook", "Doran Kettleby"]);
  expect(options.map(function valueOf(option) { return option.attributes("value"); })).toEqual(["mira-stonebrook", "doran-kettleby"]);
  expect((select.element as HTMLSelectElement).value).toBe("doran-kettleby");
});

test("choosing another character selects it", async function choosesCharacter() {
  showTwoCharacters();
  const view = controls();
  await view.find("#character-select").setValue("mira-stonebrook");
  expect(calls.selected).toEqual(["mira-stonebrook"]);
  expect(calls.clicks).toEqual([]);
});

test("Refresh reads the folder again, and says it's busy while a read is running", async function refresh() {
  showTwoCharacters();
  const view = controls();
  const button = view.find("#refresh-button");
  expect(button.text()).toBe("Refresh");
  expect(button.classes()).toContain("primary");
  expect(button.attributes("aria-disabled")).toBeUndefined();
  await button.trigger("click");
  expect(calls.clicks).toEqual(["refresh"]);
  isReading.value = true;
  await view.vm.$nextTick();
  expect(button.attributes("aria-disabled")).toBe("true");
  expect(button.attributes("disabled"), "a disabled button would lose the keyboard's place").toBeUndefined();
  isReading.value = false;
  await view.vm.$nextTick();
  expect(button.attributes("aria-disabled")).toBeUndefined();
});

test("Settings opens from the bar whether or not a folder is connected", async function settings() {
  const disconnected = controls();
  await disconnected.find("#settings-button").trigger("click");
  showTwoCharacters();
  const connected = controls();
  expect(connected.find("#settings-button").text()).toBe("Settings");
  expect(connected.find("#settings-button").classes()).not.toContain("primary");
  await connected.find("#settings-button").trigger("click");
  expect(calls.clicks).toEqual(["settings", "settings"]);
});

test("once characters are read, Connect gives way to Refresh and the list appears", async function afterConnecting() {
  const view = controls();
  expect(view.find("#connect-button").exists()).toBe(true);
  showTwoCharacters();
  await view.vm.$nextTick();
  expect(view.find("#connect-button").exists()).toBe(false);
  expect(view.find("#refresh-button").exists()).toBe(true);
  expect(view.find("#character-select").attributes("hidden")).toBeUndefined();
});
