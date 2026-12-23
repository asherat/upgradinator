import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { RouteLeg, Snapshot } from "../../web/src/types.ts";

interface LegView {
  tier: string;
  questsText: string;
  classes: string;
  mapAttributes: Record<string, string>;
  zoneClasses: string;
  tabIndex: number | undefined;
  lowestEnd: number;
  inputId: string;
  endLabel: string;
  warnings: string[];
}

const calls = vi.hoisted(function sharedCalls() {
  const removed: number[] = [];
  const ends: { index: number; value: string }[] = [];
  const viewArguments: unknown[][] = [];
  const view: LegView = { tier: "", questsText: "", classes: "", mapAttributes: {}, zoneClasses: "", tabIndex: undefined, lowestEnd: 0, inputId: "", endLabel: "", warnings: [] };
  return { removed: removed, ends: ends, viewArguments: viewArguments, view: view };
});

vi.mock("../../web/src/ui/route-views.ts", function routeViewsMock() {
  return {
    routeLegView: function legView(leg: RouteLeg, index: number, snapshot: Snapshot) {
      calls.viewArguments.push([leg, index, snapshot]);
      return calls.view;
    }
  };
});
vi.mock("../../web/src/ui/route-actions.ts", function routeActionsMock() {
  return {
    removeZone: function remove(index: number) { calls.removed.push(index); },
    changeLegEnd: function changeEnd(index: number, value: string) { calls.ends.push({ index: index, value: value }); }
  };
});
vi.mock("../../web/src/route.ts", function routeMock() {
  return { MAX_CHARACTER_LEVEL: 60 };
});

const RouteLegView = (await import("../../web/src/components/RouteLeg.vue")).default;

const SNAPSHOT: Snapshot = { level: 32, className: "Hunter", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {} };
const STRANGLETHORN: RouteLeg = { zone: "Stranglethorn Vale", fromLevel: 30, toLevel: 35 };

beforeEach(function resetCalls() {
  calls.removed.length = 0;
  calls.ends.length = 0;
  calls.viewArguments.length = 0;
  calls.view = { tier: "S", questsText: "", classes: "route-leg tier-s route-leg-current", mapAttributes: { "data-map-zone": "Stranglethorn Vale" }, zoneClasses: "route-leg-zone has-map", tabIndex: 0, lowestEnd: 31, inputId: "route-end-2", endLabel: "Leave Stranglethorn Vale at level", warnings: [] };
});

function legRow(leg: RouteLeg, index: number) {
  return mount(RouteLegView, { props: { leg: leg, index: index, snapshot: SNAPSHOT }, global: { stubs: { TierBadge: true } } });
}

test("a leg shows its tier and its zone, which opens the zone's map", function legTitle() {
  const view = legRow(STRANGLETHORN, 2);
  expect(view.find("tier-badge-stub").attributes("tier")).toBe("S");
  const zone = view.find(".route-leg-header span");
  expect(zone.text()).toBe("Stranglethorn Vale");
  expect(zone.classes()).toEqual(["route-leg-zone", "has-map"]);
  expect(zone.attributes("data-map-zone")).toBe("Stranglethorn Vale");
  expect(zone.attributes("tabindex")).toBe("0");
  expect(calls.viewArguments[0]).toEqual([STRANGLETHORN, 2, SNAPSHOT]);
});

test("a place without a map can't be focused", function legWithoutMap() {
  calls.view.mapAttributes = {};
  calls.view.zoneClasses = "route-leg-zone";
  calls.view.tabIndex = undefined;
  const zone = legRow(STRANGLETHORN, 2).find(".route-leg-header span");
  expect(zone.classes()).toEqual(["route-leg-zone"]);
  expect(zone.attributes("data-map-zone")).toBeUndefined();
  expect(zone.attributes("tabindex")).toBeUndefined();
});

test("the leg you are in is marked as current, and one you have outleveled as done", function legState() {
  const current = legRow(STRANGLETHORN, 2).find("li");
  expect(current.classes()).toContain("route-leg-current");
  expect(current.classes()).not.toContain("route-leg-done");
  calls.view.classes = "route-leg tier-s route-leg-done";
  const done = legRow(STRANGLETHORN, 2).find("li");
  expect(done.classes()).toEqual(["route-leg", "tier-s", "route-leg-done"]);
});

test("the levels line says where the leg starts and lets you set where it ends, from one level later up to 60", function endLevelInput() {
  const view = legRow(STRANGLETHORN, 2);
  expect(view.find(".route-leg-levels").text()).toBe("Level 30 to");
  const input = view.find("input.route-end");
  expect(input.attributes("type")).toBe("number");
  expect(input.attributes("id")).toBe("route-end-2");
  expect(input.attributes("min")).toBe("31");
  expect(input.attributes("max")).toBe("60");
  expect(input.attributes("aria-label")).toBe("Leave Stranglethorn Vale at level");
  expect((input.element as HTMLInputElement).value).toBe("35");
});

test("changing the end level passes the leg's place in the path and what was typed", async function changesEnd() {
  const input = legRow(STRANGLETHORN, 2).find("input.route-end");
  (input.element as HTMLInputElement).value = "38";
  await input.trigger("change");
  expect(calls.ends).toEqual([{ index: 2, value: "38" }]);
  expect(calls.removed).toEqual([]);
});

test("typing alone changes nothing until the field is left", async function typingOnly() {
  const input = legRow(STRANGLETHORN, 2).find("input.route-end");
  (input.element as HTMLInputElement).value = "38";
  await input.trigger("input");
  expect(calls.ends).toEqual([]);
});

test("Remove takes that leg off the path", async function removesLeg() {
  const button = legRow(STRANGLETHORN, 4).find("button.route-remove");
  expect(button.text()).toBe("Remove");
  expect(button.attributes("type")).toBe("button");
  await button.trigger("click");
  expect(calls.removed).toEqual([4]);
  expect(calls.ends).toEqual([]);
});

test("a leg that runs past its zone's levels or starts before them says so beside the levels", function legWarnings() {
  expect(legRow(STRANGLETHORN, 2).find(".route-warning").exists()).toBe(false);
  calls.view.warnings = [" past the zone's range, quests turn green", " · starts before the zone's level 33, quests will be harder"];
  const warnings = legRow(STRANGLETHORN, 2).findAll(".route-leg-levels .route-warning");
  expect(warnings.map(function textOf(warning) { return warning.text(); })).toEqual(["past the zone's range, quests turn green", "· starts before the zone's level 33, quests will be harder"]);
});

test("a dungeon leg says how many quests to pick up first and where, and a zone leg has no such line", function dungeonQuests() {
  expect(legRow(STRANGLETHORN, 2).find(".route-leg-quests").exists()).toBe(false);
  calls.view.questsText = "3 quests first · Orgrimmar, Tanaris";
  const dungeon: RouteLeg = { zone: "Zul'Farrak", fromLevel: 44, toLevel: 48 };
  const view = legRow(dungeon, 0);
  expect(view.find(".route-leg-header span").text()).toBe("Zul'Farrak");
  const quests = view.find(".route-leg-quests");
  expect(quests.text()).toBe("3 quests first · Orgrimmar, Tanaris");
  expect(quests.classes()).toContain("muted");
});
