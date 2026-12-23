import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PendingGap } from "../../web/src/route.ts";
import { routeEditor } from "../../web/src/state.ts";
import type { GuideZone, RouteLeg, Snapshot } from "../../web/src/types.ts";

interface LegRow {
  key: string;
  leg: RouteLeg;
  index: number;
  isEmpty: boolean;
  nextZone: string;
}

interface PanelView {
  snapshot: Snapshot;
  legs: RouteLeg[];
  rows: LegRow[];
  pendingGap: PendingGap | null;
  hasEmptyLevels: boolean;
  isDone: boolean;
  question: string;
  dungeons: boolean;
  suggestions: { ready: GuideZone[]; later: GuideZone[] };
}

interface ChoiceRow {
  zone: GuideZone;
  label: string;
  upgrades: number;
}

const calls = vi.hoisted(function sharedCalls() {
  const choiceArguments: unknown[][] = [];
  const shared: { panel: PanelView | null; ready: ChoiceRow[]; later: ChoiceRow[]; separatorText: string; places: string; toggled: number; choiceArguments: unknown[][] } = { panel: null, ready: [], later: [], separatorText: "", places: "zones", toggled: 0, choiceArguments: choiceArguments };
  return shared;
});

vi.mock("../../web/src/ui/route-views.ts", function routeViewsMock() {
  return {
    routePanelView: function panelView() { return calls.panel; },
    zoneChoicesView: function choicesView(panel: PanelView | null, showsAll: boolean) {
      calls.choiceArguments.push([panel, showsAll]);
      if (showsAll) {
        return { ready: calls.ready, later: calls.later, separatorText: calls.separatorText, toggleText: "Show fewer " + calls.places, showsToggle: true };
      }
      const ready = calls.ready.slice(0, 3);
      const later = calls.later.slice(0, 3 - ready.length);
      const hidden = calls.ready.length + calls.later.length - ready.length - later.length;
      return { ready: ready, later: later, separatorText: calls.separatorText, toggleText: "Show all " + calls.places + " (" + hidden + " more)", showsToggle: hidden > 0 };
    }
  };
});
vi.mock("../../web/src/ui/route-actions.ts", function routeActionsMock() {
  return {
    toggleAllZones: function toggle() { calls.toggled += 1; }
  };
});

const RoutePanel = (await import("../../web/src/components/RoutePanel.vue")).default;

const SNAPSHOT: Snapshot = { level: 32, className: "Hunter", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {} };
const STRANGLETHORN: RouteLeg = { zone: "Stranglethorn Vale", fromLevel: 30, toLevel: 35 };
const EMPTY_LEG: RouteLeg = { zone: null, fromLevel: 35, toLevel: 40, removedZones: ["Desolace"] };
const TANARIS: RouteLeg = { zone: "Tanaris", fromLevel: 40, toLevel: 48 };

function zone(name: string, tier: string, minLevel: number, maxLevel: number): GuideZone {
  return { name: name, tier: tier, minLevel: minLevel, maxLevel: maxLevel, faction: "", note: "" };
}

function readyRow(place: GuideZone, upgrades: number): ChoiceRow {
  return { zone: place, label: place.minLevel + "–" + place.maxLevel, upgrades: upgrades };
}

function laterRow(place: GuideZone): ChoiceRow {
  return { zone: place, label: "starts at " + place.minLevel, upgrades: 0 };
}

function legRow(leg: RouteLeg, index: number, nextZone: string): LegRow {
  return { key: index + "-" + leg.zone, leg: leg, index: index, isEmpty: leg.zone === null, nextZone: nextZone };
}

function panelOf(changes: Partial<PanelView>): PanelView {
  const panel: PanelView = { snapshot: SNAPSHOT, legs: [], rows: [], pendingGap: null, hasEmptyLevels: false, isDone: false, question: "Where are you leveling now?", dungeons: false, suggestions: { ready: [], later: [] } };
  return Object.assign(panel, changes);
}

const READY: ChoiceRow[] = [
  readyRow(zone("Stranglethorn Vale", "S", 30, 45), 3),
  readyRow(zone("Desolace", "B", 33, 40), 0),
  readyRow(zone("Arathi Highlands", "A", 30, 40), 1),
  readyRow(zone("Thousand Needles", "C", 25, 35), 0)
];
const LATER: ChoiceRow[] = [laterRow(zone("Dustwallow Marsh", "A", 35, 45)), laterRow(zone("Badlands", "C", 36, 45))];

beforeEach(function resetCalls() {
  calls.panel = panelOf({});
  calls.ready = READY;
  calls.later = [];
  calls.separatorText = "Needs a filler zone first";
  calls.places = "zones";
  calls.toggled = 0;
  calls.choiceArguments.length = 0;
  routeEditor.pendingGap = null;
  routeEditor.showAllZones = false;
});

function panel() {
  return mount(RoutePanel, { global: { stubs: { EmptyLevels: true, GapResolver: true, RouteLegView: true, ZoneChoice: true } } });
}

function choices(view: ReturnType<typeof panel>) {
  return view.findAllComponents({ name: "ZoneChoice" });
}

function zoneNameOf(choice: { props: (name: string) => GuideZone }): string {
  return choice.props("zone").name;
}

test("without a character the path panel is empty", function noCharacter() {
  calls.panel = null;
  const view = panel();
  expect(view.find("*").exists()).toBe(false);
  expect(view.text()).toBe("");
});

test("an empty path has no list of legs and asks where you are leveling now", function emptyPath() {
  const view = panel();
  expect(view.find(".route-legs").exists()).toBe(false);
  expect(view.find("h3.route-question").text()).toBe("Where are you leveling now?");
  expect(view.find(".zone-choices").exists()).toBe(true);
  expect(view.find(".route-warning").exists()).toBe(false);
  expect(view.find(".route-done").exists()).toBe(false);
  expect(view.findComponent({ name: "GapResolver" }).exists()).toBe(false);
});

test("three suggestions show at first, each with its levels and how many slots it upgrades", function firstSuggestions() {
  const shown = choices(panel());
  expect(shown.map(zoneNameOf)).toEqual(["Stranglethorn Vale", "Desolace", "Arathi Highlands"]);
  expect(shown[0].props("zone")).toEqual(READY[0].zone);
  expect(shown[0].props("label")).toBe("30–45");
  expect(shown[0].props("upgrades")).toBe(3);
  expect(shown[1].props("upgrades")).toBe(0);
  expect(calls.choiceArguments[0]).toEqual([calls.panel, false]);
});

test("more suggestions than fit are behind a link, and showing all lists every one with a link back", async function showsMore() {
  const view = panel();
  const toggle = view.find("button.link");
  expect(toggle.text()).toBe("Show all zones (1 more)");
  expect(toggle.attributes("type")).toBe("button");
  await toggle.trigger("click");
  expect(calls.toggled).toBe(1);
  routeEditor.showAllZones = true;
  await view.vm.$nextTick();
  expect(choices(view).map(zoneNameOf)).toEqual(["Stranglethorn Vale", "Desolace", "Arathi Highlands", "Thousand Needles"]);
  expect(view.find("button.link").text()).toBe("Show fewer zones");
  await view.find("button.link").trigger("click");
  expect(calls.toggled).toBe(2);
});

test("with three suggestions or fewer there is no link to show more", function noToggle() {
  calls.ready = READY.slice(0, 2);
  const view = panel();
  expect(choices(view).length).toBe(2);
  expect(view.find("button.link").exists()).toBe(false);
});

test("zones that need something else first come after a separator, and without any there is no separator", function laterZones() {
  expect(panel().find(".zone-separator").exists()).toBe(false);
  calls.ready = READY.slice(0, 1);
  calls.later = LATER;
  const view = panel();
  expect(view.find(".zone-separator").text()).toBe("Needs a filler zone first");
  const children = Array.from(view.find(".zone-choices").element.children);
  expect(children.map(function tagOf(child) { return child.tagName.toLowerCase(); })).toEqual(["zone-choice-stub", "div", "zone-choice-stub", "zone-choice-stub"]);
  const shown = choices(view);
  expect(shown.map(zoneNameOf)).toEqual(["Stranglethorn Vale", "Dustwallow Marsh", "Badlands"]);
  expect(shown[1].props("label")).toBe("starts at 35");
});

test("a player who levels in dungeons is asked which dungeon and gets dungeon suggestions", function dungeonSuggestions() {
  calls.panel = panelOf({ dungeons: true, question: "Which dungeon now?" });
  calls.places = "dungeons";
  calls.separatorText = "Needs something else first";
  const dungeon = Object.assign(zone("Zul'Farrak", "A", 44, 54), { isDungeon: true });
  calls.ready = [readyRow(dungeon, 4), readyRow(zone("Maraudon", "B", 45, 55), 2), readyRow(zone("Uldaman", "C", 41, 51), 0), readyRow(zone("Razorfen Downs", "D", 37, 46), 0)];
  calls.later = [laterRow(zone("Sunken Temple", "B", 50, 60))];
  const view = panel();
  expect(view.find("h3.route-question").text()).toBe("Which dungeon now?");
  const shown = choices(view);
  expect(shown.map(zoneNameOf)).toEqual(["Zul'Farrak", "Maraudon", "Uldaman"]);
  expect(shown[0].props("zone").isDungeon).toBe(true);
  expect(shown[0].props("upgrades")).toBe(4);
  expect(view.find("button.link").text()).toBe("Show all dungeons (2 more)");
});

test("a path lists its legs in order, each with its place in the path, and asks where next", function pathLegs() {
  const legs = [STRANGLETHORN, TANARIS];
  calls.panel = panelOf({ legs: legs, rows: [legRow(STRANGLETHORN, 0, "Tanaris"), legRow(TANARIS, 1, "")], question: "From level 48, where next?" });
  const view = panel();
  expect(view.find("ol.route-legs").exists()).toBe(true);
  const shown = view.findAllComponents({ name: "RouteLegView" });
  expect(shown.length).toBe(2);
  expect(shown[0].props()).toEqual({ leg: STRANGLETHORN, index: 0, snapshot: SNAPSHOT });
  expect(shown[1].props()).toEqual({ leg: TANARIS, index: 1, snapshot: SNAPSHOT });
  expect(view.findComponent({ name: "EmptyLevels" }).exists()).toBe(false);
  expect(view.find("h3.route-question").text()).toBe("From level 48, where next?");
});

test("levels left empty by a removed zone show in the path's order as a question, with the zone that follows them", function emptyLevelsRow() {
  const legs = [STRANGLETHORN, EMPTY_LEG, TANARIS];
  calls.panel = panelOf({ legs: legs, rows: [legRow(STRANGLETHORN, 0, ""), legRow(EMPTY_LEG, 1, "Tanaris"), legRow(TANARIS, 2, "")], dungeons: true });
  const view = panel();
  const children = Array.from(view.find("ol.route-legs").element.children);
  expect(children.map(function tagOf(child) { return child.tagName.toLowerCase(); })).toEqual(["route-leg-view-stub", "empty-levels-stub", "route-leg-view-stub"]);
  const empty = view.findComponent({ name: "EmptyLevels" });
  expect(empty.props()).toEqual({ leg: EMPTY_LEG, index: 1, nextZone: "Tanaris", snapshot: SNAPSHOT, dungeons: true });
  expect(view.findAllComponents({ name: "RouteLegView" }).map(function indexOf(leg) { return leg.props("index"); })).toEqual([0, 2]);
});

test("a zone that starts later than the path reaches asks how to close the gap instead of suggesting zones", function pendingGap() {
  const gap: PendingGap = { zone: "Tanaris", fromLevel: 35, startLevel: 40 };
  const legs = [STRANGLETHORN];
  calls.panel = panelOf({ legs: legs, rows: [legRow(STRANGLETHORN, 0, "")], pendingGap: gap, hasEmptyLevels: true, isDone: true });
  const view = panel();
  const resolver = view.findComponent({ name: "GapResolver" });
  expect(resolver.props()).toEqual({ gap: gap, legs: legs, snapshot: SNAPSHOT, dungeons: false });
  expect(view.find(".route-question").exists()).toBe(false);
  expect(view.find(".zone-choices").exists()).toBe(false);
  expect(view.find(".route-warning").exists()).toBe(false);
  expect(view.find(".route-done").exists()).toBe(false);
  expect(view.find("button.link").exists()).toBe(false);
});

test("a path to 60 with empty levels says to fill them above, with no suggestions", function emptyLevelsWarning() {
  calls.panel = panelOf({ legs: [EMPTY_LEG, TANARIS], rows: [legRow(EMPTY_LEG, 0, "Tanaris"), legRow(TANARIS, 1, "")], hasEmptyLevels: true });
  const view = panel();
  expect(view.find("p.route-warning").text()).toBe("Your path has empty levels. Choose where to level for them above.");
  expect(view.find(".route-done").exists()).toBe(false);
  expect(view.find(".route-question").exists()).toBe(false);
  expect(view.find(".zone-choices").exists()).toBe(false);
  expect(view.find("button.link").exists()).toBe(false);
});

test("a finished path says it reaches level 60, with no suggestions", function donePath() {
  calls.panel = panelOf({ legs: [TANARIS], rows: [legRow(TANARIS, 0, "")], isDone: true });
  const view = panel();
  expect(view.find("p.route-done").text()).toBe("Your path reaches level 60.");
  expect(view.find(".route-warning").exists()).toBe(false);
  expect(view.find(".route-question").exists()).toBe(false);
  expect(view.find(".zone-choices").exists()).toBe(false);
  expect(choices(view).length).toBe(0);
});
