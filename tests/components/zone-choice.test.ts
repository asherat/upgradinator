import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { GuideZone } from "../../web/src/types.ts";

const picked: string[] = [];

vi.mock("../../web/src/ui/route-actions.ts", function routeActionsMock() {
  return {
    pickZone: function pickZone(name: string) {
      picked.push(name);
    }
  };
});

const ZoneChoice = (await import("../../web/src/components/ZoneChoice.vue")).default;

const PLAGUELANDS: GuideZone = { name: "Western Plaguelands", tier: "A", minLevel: 51, maxLevel: 58, faction: "", note: "Many quests and the Scholomance key chain.", dungeons: [{ name: "Scholomance" }] };
const HYJAL: GuideZone = { name: "Mount Hyjal", tier: "S", minLevel: 55, maxLevel: 60, faction: "", note: "Best max-level zone.", dungeons: [] };

beforeEach(function setMaps() {
  picked.length = 0;
  window.FOREVER_MAPS = { zones: { "Western Plaguelands": { uiMapId: 1422, continent: "Eastern Kingdoms", rectangle: [0, 0, 1, 1] } }, continents: {} };
  window.FOREVER_DUNGEONS = [{ name: "Scholomance", minLevel: 57, areas: ["Scholomance"], questIds: [] }];
});

function choice(zone: GuideZone, label: string, upgrades = 0) {
  return mount(ZoneChoice, { props: { zone: zone, label: label, upgrades: upgrades }, global: { stubs: { TierBadge: true } } });
}

test("a zone suggestion is one line with its tier, name and levels, and its note and dungeons show with its map", function zoneLine() {
  const row = choice(PLAGUELANDS, "51–58");
  expect(row.find(".zone-choice-name").text()).toBe("Western Plaguelands");
  expect(row.find(".zone-range").text()).toBe("51–58");
  expect(row.text()).not.toContain("Many quests");
  expect(row.attributes("data-map-zone")).toBe("Western Plaguelands");
  expect(row.attributes("data-map-caption")).toBe("Western Plaguelands · Many quests and the Scholomance key chain. · Dungeons: Scholomance (57+)");
  expect(row.attributes("title")).toBeUndefined();
});

test("a zone without a map shows its note as a tooltip", function zoneWithoutMap() {
  const row = choice(HYJAL, "starts at 55");
  expect(row.attributes("data-map-zone")).toBeUndefined();
  expect(row.attributes("title")).toBe("Mount Hyjal · Best max-level zone.");
});

test("clicking a zone adds it to the path", async function zoneClick() {
  await choice(HYJAL, "starts at 55").trigger("click");
  expect(picked).toEqual(["Mount Hyjal"]);
});

test("a dungeon suggestion shows its tier, and its entrance on the map of the zone it is in with its note", function dungeonLine() {
  window.FOREVER_DUNGEONS = [{ name: "Scholomance", minLevel: 57, areas: ["Scholomance"], questIds: [] }];
  window.ZONE_GUIDE = { tierOrder: ["S", "A", "B", "C", "D"], zones: [PLAGUELANDS] };
  const scholomance: GuideZone = { name: "Scholomance", tier: "B", minLevel: 57, maxLevel: 60, faction: "both", note: "Most of its quests need outdoor chains first.", isDungeon: true };
  const row = mount(ZoneChoice, { props: { zone: scholomance, label: "57–60", upgrades: 0 } });
  expect(row.find(".tier-badge").text()).toBe("B");
  expect(row.find(".zone-choice-name").text()).toBe("Scholomance");
  expect(row.attributes("data-map-zone")).toBe("Western Plaguelands");
  expect(row.attributes("data-map-caption")).toBe("Scholomance is in Western Plaguelands (entrance not mapped yet) · Most of its quests need outdoor chains first.");
  const untiered = mount(ZoneChoice, { props: { zone: Object.assign({}, scholomance, { tier: "", note: "" }), label: "57–60", upgrades: 0 } });
  expect(untiered.find(".tier-badge").exists()).toBe(false);
  expect(untiered.attributes("data-map-caption")).toBe("Scholomance is in Western Plaguelands (entrance not mapped yet)");
});

test("a zone with upgrades for you ends its line with their count, and one without shows none", function zoneUpgradeCount() {
  const counted = choice(PLAGUELANDS, "51–58", 3);
  expect(counted.find(".zone-upgrades").text()).toBe("3↑3 slots with an upgrade here");
  expect(counted.find(".zone-upgrades").attributes("title")).toBe("3 slots with an upgrade here");
  expect(choice(HYJAL, "starts at 55").find(".zone-upgrades").exists()).toBe(false);
});
