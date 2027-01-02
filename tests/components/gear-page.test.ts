import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import type { CharacterHeader } from "../../web/src/ui/character-header.ts";
import { chooseGearList } from "../../web/src/ui/gear-view.ts";
import { usePageRedraw } from "../../web/src/ui/page-redraw.ts";
import { STORAGE_KEYS, state } from "../../web/src/state.ts";

const calls = vi.hoisted(function sharedCalls() {
  const lookaheads: string[] = [];
  const failedPortraits: string[] = [];
  return { lookaheads: lookaheads, failedPortraits: failedPortraits };
});

const shown: { header: CharacterHeader | null; lookahead: string } = reactive({ header: null, lookahead: "3" });

vi.mock("../../web/src/ui/character-header.ts", function characterHeaderMock() {
  return {
    gearPageView: function view() {
      return { header: shown.header, isLoaded: shown.header !== null, isWaiting: shown.header === null, lookahead: shown.lookahead };
    }
  };
});
vi.mock("../../web/src/ui/play-controls.ts", function playControlsMock() {
  return {
    changeLookahead: function lookahead(value: string) { calls.lookaheads.push(value); },
    changeGoldLimit: function goldLimit() {},
    chooseFeralForm: function feralForm() {},
    chooseGearFor: function gearFor() {},
    choosePlaystyle: function playstyle() {},
    playControlsView: function view() { return null; }
  };
});
vi.mock("../../web/src/ui/portrait.ts", function portraitMock() {
  return {
    ADDON_DOWNLOAD_URL: "https://example.test/addon",
    portraitFailed: function failed(url: string) { calls.failedPortraits.push(url); }
  };
});

const GearPage = (await import("../../web/src/components/GearPage.vue")).default;

const STUBS = { BuyList: true, DataStatusChip: true, GearPlan: true, MissingDataNotices: true, FolderPermissionNotice: true, NotInterested: true, PlayControls: true, PriorityList: true, RoutePanel: true, SetupSteps: true, SlotColumn: true, UndoNotice: true };

const RENDER_URL = "https://render.example.test/mira-main-raw.png";

function headerWithPortrait(): CharacterHeader {
  return {
    name: "Mira Stonebrook",
    meta: "Level 45 Tauren Druid · Horde · Normal",
    saved: "Saved 3 Dec, 14:02",
    money: 123456,
    faction: "horde",
    classIcon: "https://icons.example.test/class_druid.jpg",
    classRingStyle: { borderColor: "var(--class-druid)" },
    portrait: { renderClass: "character-render", renderStyle: { "--render-image": "url(\"" + RENDER_URL + "\")" }, checkUrl: RENDER_URL, classIcon: "", ringStyle: {} }
  };
}

function headerWithoutPortrait(): CharacterHeader {
  const header = headerWithPortrait();
  header.name = "Doran Kettleby";
  header.saved = "";
  header.classIcon = "";
  header.portrait = { renderClass: "character-render render-missing", renderStyle: {}, checkUrl: null, classIcon: "https://icons.example.test/class_warrior.jpg", ringStyle: { borderColor: "var(--class-warrior)" } };
  return header;
}

beforeEach(function resetCalls() {
  calls.lookaheads.length = 0;
  calls.failedPortraits.length = 0;
  shown.header = null;
  shown.lookahead = "3";
  chooseGearList("upgrades");
});

function page() {
  return mount(GearPage, { global: { stubs: STUBS } });
}

test("without a character the page shows only the setup steps", function waiting() {
  const view = page();
  expect(view.find("#welcome").attributes("hidden")).toBeUndefined();
  expect(view.find("#welcome h1").text()).toBe("Set up");
  expect(view.find("#welcome setup-steps-stub").exists()).toBe(true);
  expect(view.find("#armory").attributes("hidden")).toBeDefined();
  expect(view.find("#priorities").attributes("hidden")).toBeDefined();
  expect(view.find("#planner-sidebar").attributes("hidden")).toBeDefined();
  expect(view.find(".pane-title").exists()).toBe(false);
  expect(view.find("#paperdoll").exists()).toBe(false);
  expect(view.find("play-controls-stub").exists()).toBe(false);
});

test("with a character setup is hidden and the pane, the upgrades and the sidebar show", function loaded() {
  shown.header = headerWithPortrait();
  const view = page();
  expect(view.find("#welcome").attributes("hidden")).toBeDefined();
  expect(view.find("#armory").attributes("hidden")).toBeUndefined();
  expect(view.find("#priorities").attributes("hidden")).toBeUndefined();
  expect(view.find("#planner-sidebar").attributes("hidden")).toBeUndefined();
});

test("the title bar shows the class icon in its class colour, the name, the level line and when the addon saved", function titleBar() {
  shown.header = headerWithPortrait();
  const view = page();
  const icon = view.find(".pane-portrait");
  expect(icon.attributes("src")).toBe("https://icons.example.test/class_druid.jpg");
  expect(icon.attributes("style")).toContain("border-color: var(--class-druid)");
  expect(view.find("#character-name").text()).toBe("Mira Stonebrook");
  expect(view.find("#character-meta").text()).toBe("Level 45 Tauren Druid · Horde · Normal");
  expect(view.find(".pane-saved").text()).toBe("Saved 3 Dec, 14:02");
});

test("a character without a class icon or a save time shows neither", function bareTitleBar() {
  shown.header = headerWithoutPortrait();
  const view = page();
  expect(view.find(".pane-portrait").exists()).toBe(false);
  expect(view.find(".pane-saved").exists()).toBe(false);
  expect(view.find("#character-name").text()).toBe("Doran Kettleby");
});

test("the doll has the faction's look, a slot column on each side and under it, and the play controls", function doll() {
  shown.header = headerWithPortrait();
  const view = page();
  expect(view.find("#paperdoll").attributes("data-faction")).toBe("horde");
  expect(view.find("#slots-left slot-column-stub").attributes("column")).toBe("left");
  expect(view.find("#slots-right slot-column-stub").attributes("column")).toBe("right");
  expect(view.find("#slots-bottom slot-column-stub").attributes("column")).toBe("bottom");
  expect(view.find("#play-controls play-controls-stub").exists()).toBe(true);
});

test("the armory portrait fills the doll, and one that fails to load is reported", async function portrait() {
  shown.header = headerWithPortrait();
  const view = page();
  const render = view.find("#character-render");
  expect(render.classes()).toEqual(["character-render"]);
  expect(render.attributes("aria-label")).toBe("Mira Stonebrook");
  expect(render.attributes("style")).toContain(RENDER_URL);
  expect(view.find(".render-class-icon").exists()).toBe(false);
  expect(view.find(".render-check").attributes("src")).toBe(RENDER_URL);
  await view.find(".render-check").trigger("error");
  expect(calls.failedPortraits).toEqual([RENDER_URL]);
});

test("a character the armory hasn't drawn gets its class icon in a ring of its class colour", function missingPortrait() {
  shown.header = headerWithoutPortrait();
  const view = page();
  expect(view.find("#character-render").classes()).toContain("render-missing");
  expect(view.find(".render-check").exists()).toBe(false);
  const icon = view.find(".render-class-icon");
  expect(icon.attributes("src")).toBe("https://icons.example.test/class_warrior.jpg");
  expect(icon.attributes("style")).toContain("border-color: var(--class-warrior)");
});

test("the levels-ahead number shows the saved value, from 0 to 10, and typing another one changes it", async function lookahead() {
  shown.header = headerWithPortrait();
  shown.lookahead = "5";
  const view = page();
  const input = view.find("#lookahead-input");
  expect((input.element as HTMLInputElement).value).toBe("5");
  expect(input.attributes("min")).toBe("0");
  expect(input.attributes("max")).toBe("10");
  expect(input.attributes("aria-label")).toBe("Levels above you");
  await input.setValue("7");
  expect(calls.lookaheads).toEqual(["7"]);
});

test("a switch between the heading and its line shows every upgrade or what to buy and enchant, and ranks again", async function listSwitch() {
  let redraws = 0;
  usePageRedraw(function countRedraw() { redraws += 1; });
  shown.header = headerWithPortrait();
  const view = page();
  const section = Array.from(view.find("#priorities").element.children);
  expect(section.slice(0, 3).map(function nameOf(child) { return child.id || child.tagName.toLowerCase(); })).toEqual(["h2", "gear-list-choices", "p"]);
  const choices = view.findAll("#gear-list-choices.choices .choice");
  expect(choices.map(function labelOf(choice) { return choice.text(); })).toEqual(["All upgrades", "Buy and enchant"]);
  expect((choices[0].find("input").element as HTMLInputElement).checked).toBe(true);
  expect(view.find("#priority-list").exists()).toBe(true);
  expect(view.find("buy-list-stub").exists()).toBe(false);
  await choices[1].find("input").trigger("change");
  expect(redraws).toBe(1);
  expect(view.find("#priority-list").exists()).toBe(false);
  expect(view.find("buy-list-stub").exists()).toBe(true);
  expect(view.find("#lookahead-input").exists()).toBe(false);
  expect(view.find("#priorities p").text()).toBe("Click + to add one to your plan. Use other players' enchanters");
  await view.find("#gear-list-choices input[value='upgrades']").trigger("change");
  expect(redraws).toBe(2);
  expect(view.find("#lookahead-input").exists()).toBe(true);
  expect(view.find("#priority-list").exists()).toBe(true);
  expect(view.find("buy-list-stub").exists()).toBe(false);
});

test("beside the Buy and enchant line a checkbox, ticked at first, leaves other enchanters out, saves that and ranks again", async function otherEnchanters() {
  let redraws = 0;
  shown.header = headerWithPortrait();
  const view = page();
  expect(view.find("#other-enchanters").exists()).toBe(false);
  chooseGearList("buys");
  await view.vm.$nextTick();
  usePageRedraw(function countRedraw() { redraws += 1; });
  const checkbox = view.find("#priorities p label.checkbox-line #other-enchanters");
  expect((checkbox.element as HTMLInputElement).checked).toBe(true);
  try {
    await checkbox.setValue(false);
    expect([state.settings.usesOtherEnchanters, redraws]).toEqual([false, 1]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "null").usesOtherEnchanters).toBe(false);
    expect((page().find("#other-enchanters").element as HTMLInputElement).checked).toBe(false);
  } finally {
    await checkbox.setValue(true);
  }
  expect([state.settings.usesOtherEnchanters, redraws]).toEqual([true, 2]);
});

test("the upgrades section holds the notices, the list, the undo line that sticks to the window's bottom, and the hidden items in that order", function prioritiesSection() {
  shown.header = headerWithPortrait();
  const view = page();
  expect(view.find("#priorities h2").text()).toBe("What to get next");
  const children = Array.from(view.find("#priorities").element.children).slice(3);
  expect(children.map(function nameOf(child) { return child.id || child.tagName.toLowerCase(); })).toEqual(["data-status-chip-stub", "folder-permission-notice-stub", "missing-data-notices-stub", "priority-list", "undo-notice", "not-interested"]);
  expect(view.find("#undo-notice undo-notice-stub").exists()).toBe(true);
  expect(view.find("ol#priority-list priority-list-stub").exists()).toBe(true);
  expect(view.find("#not-interested not-interested-stub").exists()).toBe(true);
});

test("the sidebar holds the leveling path first, then the gear plan", function sidebar() {
  shown.header = headerWithPortrait();
  const view = page();
  const panels = view.findAll("#planner-sidebar > section");
  expect(panels.map(function idOf(panel) { return panel.attributes("id"); })).toEqual(["route-panel", "gear-plan-panel"]);
  expect(view.find("#route-title").text()).toBe("Leveling path");
  expect(view.find("#route-panel").attributes("aria-labelledby")).toBe("route-title");
  expect(view.find("#route-content route-panel-stub").exists()).toBe(true);
  expect(view.find("#gear-plan-title").text()).toBe("Your gear plan");
  expect(view.find("#gear-plan-panel").attributes("aria-labelledby")).toBe("gear-plan-title");
  expect(view.find("#gear-plan gear-plan-stub").exists()).toBe(true);
});

test("the page follows the character once the addon's save is read", async function followsCharacter() {
  const view = page();
  expect(view.find("#character-name").exists()).toBe(false);
  shown.header = headerWithPortrait();
  await view.vm.$nextTick();
  expect(view.find("#character-name").text()).toBe("Mira Stonebrook");
  expect(view.find("#welcome").attributes("hidden")).toBeDefined();
});
