import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { GuideZone, RouteLeg, Snapshot } from "../../web/src/types.ts";

interface Filler {
  zone: GuideZone;
  classes: string;
  text: string;
}

interface EmptyView {
  question: string;
  fillers: Filler[];
  startEarlyText: string;
}

const calls = vi.hoisted(function sharedCalls() {
  const filled: { index: number; zoneName: string }[] = [];
  const startedEarlier: number[] = [];
  const viewArguments: unknown[][] = [];
  const view: EmptyView = { question: "", fillers: [], startEarlyText: "" };
  return { filled: filled, startedEarlier: startedEarlier, viewArguments: viewArguments, view: view };
});

vi.mock("../../web/src/ui/route-views.ts", function routeViewsMock() {
  return {
    emptyLevelsView: function emptyView(leg: RouteLeg, nextZone: string, factionType: string, dungeons: boolean, raceId?: number) {
      calls.viewArguments.push([leg, nextZone, factionType, dungeons, raceId]);
      return calls.view;
    }
  };
});
vi.mock("../../web/src/ui/route-actions.ts", function routeActionsMock() {
  return {
    fillLevels: function fill(index: number, zoneName: string) { calls.filled.push({ index: index, zoneName: zoneName }); },
    startEarlier: function earlier(index: number) { calls.startedEarlier.push(index); }
  };
});

const EmptyLevels = (await import("../../web/src/components/EmptyLevels.vue")).default;

const SNAPSHOT: Snapshot = { level: 31, className: "Priest", factionType: "ALLIANCE", raceId: 95, ruleset: "Normal", equipment: {}, professions: [], reputations: {} };
const EMPTY_LEG: RouteLeg = { zone: null, fromLevel: 35, toLevel: 40, removedZones: ["Stranglethorn Vale"] };
const DESOLACE: GuideZone = { name: "Desolace", tier: "B", minLevel: 33, maxLevel: 40, faction: "", note: "" };
const DUSTWALLOW: GuideZone = { name: "Dustwallow Marsh", tier: "A", minLevel: 35, maxLevel: 45, faction: "", note: "" };

beforeEach(function resetCalls() {
  calls.filled.length = 0;
  calls.startedEarlier.length = 0;
  calls.viewArguments.length = 0;
  calls.view = {
    question: "Levels 35–40 are empty (you removed Stranglethorn Vale). Where do you want to level instead?",
    fillers: [
      { zone: DUSTWALLOW, classes: "route-gap-option tier-a", text: " Dustwallow Marsh from 35 to 40" },
      { zone: DESOLACE, classes: "route-gap-option tier-b", text: " Desolace from 35 to 40" }
    ],
    startEarlyText: "Start Tanaris at 35 (quests will be harder)"
  };
});

function emptyLevels(index: number, dungeons: boolean) {
  return mount(EmptyLevels, { props: { leg: EMPTY_LEG, index: index, nextZone: "Tanaris", snapshot: SNAPSHOT, dungeons: dungeons }, global: { stubs: { TierBadge: true } } });
}

function textOf(button: { text: () => string }): string {
  return button.text();
}

test("empty levels are a row of the path that says which levels and what was removed, then the zones to fill them and starting the next zone earlier", function emptyRow() {
  const view = emptyLevels(1, false);
  expect(view.element.tagName).toBe("LI");
  expect(view.classes()).toEqual(["route-gap"]);
  expect(view.find("p").text()).toBe("Levels 35–40 are empty (you removed Stranglethorn Vale). Where do you want to level instead?");
  expect(view.findAll("button").map(textOf)).toEqual(["Dustwallow Marsh from 35 to 40", "Desolace from 35 to 40", "Start Tanaris at 35 (quests will be harder)"]);
  expect(calls.viewArguments[0]).toEqual([EMPTY_LEG, "Tanaris", "ALLIANCE", false, 95]);
});

test("the choices are worked out for dungeons when you level in dungeons", function dungeonChoices() {
  emptyLevels(1, true);
  expect(calls.viewArguments[0]).toEqual([EMPTY_LEG, "Tanaris", "ALLIANCE", true, 95]);
});

test("each zone shows its tier and colour, and choosing one fills these levels with it", async function fills() {
  const view = emptyLevels(3, false);
  const buttons = view.findAll("button");
  expect(buttons[0].classes()).toEqual(["route-gap-option", "tier-a"]);
  expect(buttons[0].find("tier-badge-stub").attributes("tier")).toBe("A");
  expect(buttons[1].classes()).toEqual(["route-gap-option", "tier-b"]);
  expect(buttons[1].find("tier-badge-stub").attributes("tier")).toBe("B");
  await buttons[1].trigger("click");
  await buttons[0].trigger("click");
  expect(calls.filled).toEqual([{ index: 3, zoneName: "Desolace" }, { index: 3, zoneName: "Dustwallow Marsh" }]);
  expect(calls.startedEarlier).toEqual([]);
});

test("starting the next zone earlier closes these levels without a filler zone", async function startsEarlier() {
  const view = emptyLevels(3, false);
  const early = view.findAll("button")[2];
  expect(early.classes()).toEqual(["route-gap-option"]);
  expect(early.find("tier-badge-stub").exists()).toBe(false);
  await early.trigger("click");
  expect(calls.startedEarlier).toEqual([3]);
  expect(calls.filled).toEqual([]);
});

test("with no zone to fill them, starting the next zone earlier is the only choice", function noFillers() {
  calls.view.fillers = [];
  calls.view.startEarlyText = "Start Tanaris at 35";
  const view = emptyLevels(1, false);
  expect(view.findAll("button").map(textOf)).toEqual(["Start Tanaris at 35"]);
});

test("every choice is a plain button, so none submits a form", function buttonTypes() {
  const types = emptyLevels(1, false).findAll("button").map(function typeOf(button) { return button.attributes("type"); });
  expect(types).toEqual(["button", "button", "button"]);
});
