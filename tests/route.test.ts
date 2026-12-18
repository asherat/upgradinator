import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { chooseZone, dropFinishedZones, dungeonForArea, fillEmptyLevels, isGapAtPathEnd, isRouteActive, legForSource, nextZoneSuggestions, removeLeg, resolveGap, routeLegs, shownZoneSuggestions, startNextZoneEarlier } from "../web/src/route.ts";
import type { Character, GuideZone, Snapshot } from "../web/src/types.ts";

interface RouteSetUp {
  character: Character;
  snapshot: Snapshot;
}

function freshRoute(): RouteSetUp {
  const reset = resetPlanner([]);
  reset.snapshot.level = 42;
  return { character: { slug: "route-test", displayName: "Route Test" }, snapshot: reset.snapshot };
}

function zoneNames(zones: { name: string }[]): string[] {
  const names: string[] = [];
  for (const zone of zones) {
    names.push(zone.name);
  }
  return names;
}

function guideZoneNamed(name: string): GuideZone {
  return { name: name, tier: "A", minLevel: 1, maxLevel: 60, faction: "", note: "" };
}

test("suggests zones for the level and faction, best tier first", function suggestsZones() {
  freshRoute();
  const suggestions = nextZoneSuggestions(42, "HORDE", null, false);
  const ready = zoneNames(suggestions.ready);
  assert.ok(ready.includes("Riverglades"));
  assert.ok(ready.includes("Tanaris"));
  assert.ok(!ready.includes("Duskwood"), "Alliance-only zones are left out for Horde");
  assert.equal(suggestions.ready[0].tier, "S");
  assert.ok(zoneNames(suggestions.later).includes("Searing Gorge"));
});

test("three zone suggestions show at first, ready zones before later ones, the rest behind Show all", function showsThreeSuggestions() {
  freshRoute();
  const zones = ["A", "B", "C", "D", "E"].map(guideZoneNamed);
  const fewReady = shownZoneSuggestions({ ready: zones.slice(0, 2), later: zones.slice(2) }, false);
  assert.deepEqual(zoneNames(fewReady.ready), ["A", "B"]);
  assert.deepEqual(zoneNames(fewReady.later), ["C"]);
  assert.equal(fewReady.hiddenCount, 2);
  const manyReady = shownZoneSuggestions({ ready: zones.slice(0, 4), later: zones.slice(4) }, false);
  assert.deepEqual(zoneNames(manyReady.ready), ["A", "B", "C"]);
  assert.deepEqual(manyReady.later, []);
  assert.equal(manyReady.hiddenCount, 2);
  const all = shownZoneSuggestions({ ready: zones.slice(0, 2), later: zones.slice(2) }, true);
  assert.deepEqual(zoneNames(all.later), ["C", "D", "E"]);
  assert.equal(all.hiddenCount, 0);
});

test("a chosen zone runs from the current level to the end of its range", function runsToEndOfRange() {
  const { character, snapshot } = freshRoute();
  chooseZone(character, snapshot, "Riverglades");
  const legs = routeLegs(character, snapshot);
  assert.equal(legs.length, 1);
  assert.equal(legs[0].fromLevel, 42);
  assert.equal(legs[0].toLevel, 45);
});

test("a zone that starts too late asks how to close the gap", function asksAboutGap() {
  const { character, snapshot } = freshRoute();
  assert.equal(chooseZone(character, snapshot, "Riverglades"), null);
  const gap = chooseZone(character, snapshot, "Burning Steppes");
  assert.deepEqual(gap, { zone: "Burning Steppes", fromLevel: 45, startLevel: 50 });
  assert.equal(routeLegs(character, snapshot).length, 1);
  assert.equal(isGapAtPathEnd(gap, character, snapshot), true);
  removeLeg(character, 0);
  assert.equal(isGapAtPathEnd(gap, character, snapshot), false);
});

test("closing a gap by staying longer extends the previous zone", function staysLonger() {
  const { character, snapshot } = freshRoute();
  chooseZone(character, snapshot, "Riverglades");
  const gap = chooseZone(character, snapshot, "Burning Steppes");
  assert.ok(gap);
  resolveGap(character, snapshot, gap, "stay", undefined);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].toLevel, 50);
  assert.equal(legs[1].zone, "Burning Steppes");
  assert.equal(legs[1].fromLevel, 50);
});

test("closing a gap with a filler zone inserts it before the chosen zone", function insertsFiller() {
  const { character, snapshot } = freshRoute();
  chooseZone(character, snapshot, "Riverglades");
  const gap = chooseZone(character, snapshot, "Burning Steppes");
  assert.ok(gap);
  resolveGap(character, snapshot, gap, "fill", "Tanaris");
  const legs = routeLegs(character, snapshot);
  assert.deepEqual([legs[0].zone, legs[1].zone, legs[2].zone], ["Riverglades", "Tanaris", "Burning Steppes"]);
  assert.equal(legs[1].toLevel, 50);
});

test("a dungeon on or off the path counts from its game level", function countsDungeonLevel() {
  const { character, snapshot } = freshRoute();
  chooseZone(character, snapshot, "Riverglades");
  assert.equal(legForSource(character, snapshot, { type: "drop", zone: "Zul'Farrak" })?.fromLevel, 42);
  assert.equal(legForSource(character, snapshot, { type: "quest", zone: "Zul'Farrak" })?.fromLevel, 42);
  assert.equal(legForSource(character, snapshot, { type: "drop", zone: "Feralas" }), null);
});

const LEVELING_DUNGEONS = [
  { name: "Ragefire Chasm", minLevel: 13, areas: ["Ragefire Chasm"], questIds: [], faction: "horde" },
  { name: "The Deadmines", minLevel: 16, areas: ["The Deadmines"], questIds: [] },
  { name: "Wailing Caverns", minLevel: 17, areas: ["Wailing Caverns"], questIds: [] },
  { name: "Shadowfang Keep", minLevel: 18, areas: ["Shadowfang Keep"], questIds: [] },
  { name: "Blackfathom Deeps", minLevel: 22, areas: ["Blackfathom Deeps"], questIds: [] },
  { name: "The Stockade", minLevel: 23, areas: ["The Stockade", "Stormwind Stockade"], questIds: [], faction: "alliance" },
  { name: "Molten Core", minLevel: 60, areas: ["Molten Core"], questIds: [] }
];

test("with dungeons as the way to level, the path suggests the dungeons open for the level and side, newest first", function suggestsDungeons() {
  const { snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  window.ZONE_GUIDE = Object.assign({}, window.ZONE_GUIDE, { dungeonEndLevels: { "Ragefire Chasm": 18, "Shadowfang Keep": 23, "Blackfathom Deeps": 27 } });
  snapshot.level = 20;
  const suggestions = nextZoneSuggestions(20, "HORDE", null, true);
  assert.deepEqual(zoneNames(suggestions.ready), ["Shadowfang Keep", "Wailing Caverns"]);
  assert.deepEqual(zoneNames(suggestions.later), ["Blackfathom Deeps"]);
  assert.equal(suggestions.ready[0].maxLevel, 23);
  assert.equal(suggestions.ready[1].maxLevel, 21, "a dungeon without a hand-set end level is suggested for four levels");
  assert.equal(suggestions.ready[0].tier, "");
  assert.deepEqual(zoneNames(nextZoneSuggestions(22, "ALLIANCE", null, true).ready), ["Blackfathom Deeps", "Shadowfang Keep"]);
  assert.deepEqual(zoneNames(nextZoneSuggestions(22, "ALLIANCE", null, true).later), ["The Stockade"], "a dungeon is ready only from the level it opens");
  assert.deepEqual(zoneNames(nextZoneSuggestions(21, "HORDE", null, true).later), ["Blackfathom Deeps"]);
  assert.deepEqual(zoneNames(nextZoneSuggestions(22, "HORDE", null, true).later), [], "a dungeon only one side can reach is left out for the other");
  assert.ok(!zoneNames(nextZoneSuggestions(59, "HORDE", null, true).ready).includes("Molten Core"), "content that opens at the top level isn't part of leveling");
});

test("a chosen dungeon becomes a dungeon leg up to its end level, and its drops and quests count on that leg", function choosesDungeon() {
  const { character, snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  window.ZONE_GUIDE = Object.assign({}, window.ZONE_GUIDE, { dungeonEndLevels: { "Shadowfang Keep": 23, "Blackfathom Deeps": 27 } });
  snapshot.level = 20;
  chooseZone(character, snapshot, "Shadowfang Keep");
  chooseZone(character, snapshot, "Blackfathom Deeps");
  assert.deepEqual(character.route?.legs, [{ zone: "Shadowfang Keep", toLevel: 23, dungeon: true }, { zone: "Blackfathom Deeps", toLevel: 27, dungeon: true }]);
  assert.deepEqual(routeLegs(character, snapshot).map(function shape(leg) { return [leg.zone, leg.fromLevel, leg.toLevel, leg.dungeon]; }), [["Shadowfang Keep", 20, 23, true], ["Blackfathom Deeps", 23, 27, true]]);
  const drop = legForSource(character, snapshot, { type: "drop", zone: "Blackfathom Deeps" });
  assert.equal(drop?.fromLevel, 23);
  assert.equal(drop?.toLevel, 27);
  assert.equal(drop?.anywhere, undefined);
  assert.equal(legForSource(character, snapshot, { type: "drop", zone: "Wailing Caverns" })?.anywhere, true);
});

test("a dungeon fills empty levels and closes a gap like a zone does", function fillsWithDungeon() {
  const { character, snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  snapshot.level = 16;
  character.route = { startLevel: 16, legs: [{ zone: null, toLevel: 20, removedZones: ["The Deadmines"] }, { zone: "Blackfathom Deeps", toLevel: 27, dungeon: true }] };
  fillEmptyLevels(character, 0, "Wailing Caverns");
  assert.deepEqual(character.route.legs[0], { zone: "Wailing Caverns", toLevel: 20, dungeon: true });
  const gap = chooseZone(character, snapshot, "Molten Core");
  assert.ok(gap !== null);
  resolveGap(character, snapshot, gap, "fill", "Shadowfang Keep");
  assert.equal(character.route.legs[2].zone, "Shadowfang Keep");
  assert.equal(character.route.legs[2].dungeon, true);
});

function fullPath(character: Character, snapshot: Snapshot): void {
  chooseZone(character, snapshot, "Riverglades");
  chooseZone(character, snapshot, "Tanaris");
  chooseZone(character, snapshot, "Un'Goro Crater");
  chooseZone(character, snapshot, "Mount Hyjal");
}

test("removing a zone in the middle leaves its levels empty", function leavesLevelsEmpty() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 0);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, null);
  assert.equal(legs[0].fromLevel, 42);
  assert.equal(legs[0].toLevel, 45);
  assert.deepEqual(Array.from(legs[0].removedZones ?? []), ["Riverglades"]);
  assert.equal(legs[1].zone, "Tanaris");
  assert.equal(legs[1].fromLevel, 45);
});

test("two removed zones each keep their own empty levels", function keepsOwnEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 0);
  removeLeg(character, 2);
  const legs = routeLegs(character, snapshot);
  assert.deepEqual(Array.from(legs, function zoneOf(leg) { return leg.zone; }), [null, "Tanaris", null, "Mount Hyjal"]);
  assert.equal(legs[2].fromLevel, 50);
  assert.equal(legs[2].toLevel, 55);
});

test("removing zones next to each other merges their empty levels", function mergesEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 0);
  removeLeg(character, 1);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, null);
  assert.equal(legs[0].toLevel, 50);
  assert.deepEqual(Array.from(legs[0].removedZones ?? []), ["Riverglades", "Tanaris"]);
  assert.equal(legs[1].zone, "Un'Goro Crater");
});

test("filling empty levels puts the new zone in their place", function fillsEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 0);
  fillEmptyLevels(character, 0, "The Hinterlands");
  const legs = routeLegs(character, snapshot);
  assert.deepEqual([legs[0].zone, legs[0].toLevel, legs[1].zone, legs[1].fromLevel], ["The Hinterlands", 45, "Tanaris", 45]);
});

test("starting the next zone earlier closes the empty levels", function startsNextZoneEarlier() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 0);
  startNextZoneEarlier(character, 0);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, "Tanaris");
  assert.equal(legs[0].fromLevel, 42);
});

test("removing the last zone leaves no empty levels behind", function leavesNoTrailingEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, 2);
  removeLeg(character, 3);
  const legs = routeLegs(character, snapshot);
  assert.deepEqual(Array.from(legs, function zoneOf(leg) { return leg.zone; }), ["Riverglades", "Tanaris"]);
});

test("zones you've finished drop off the path, which then starts where the last one ended", function dropsFinishedZones() {
  const { character, snapshot } = freshRoute();
  character.route = { startLevel: 42, legs: [{ zone: null, toLevel: 44, removedZones: ["Riverglades"] }, { zone: "Stranglethorn Vale", toLevel: 45 }, { zone: "Tanaris", toLevel: 48 }, { zone: "Un'Goro Crater", toLevel: 53 }] };
  assert.deepEqual(dropFinishedZones(character, snapshot), []);
  snapshot.level = 45;
  assert.deepEqual(dropFinishedZones(character, snapshot), ["Stranglethorn Vale"]);
  assert.deepEqual(routeLegs(character, snapshot).map(function rangeOf(leg) { return [leg.zone, leg.fromLevel, leg.toLevel]; }), [["Tanaris", 45, 48], ["Un'Goro Crater", 48, 53]]);
  snapshot.level = 47;
  assert.deepEqual(dropFinishedZones(character, snapshot), []);
  snapshot.level = 60;
  assert.deepEqual(dropFinishedZones(character, snapshot), ["Tanaris", "Un'Goro Crater"]);
  assert.equal(isRouteActive(character), false);
  assert.equal(character.route.startLevel, null);
});

test("the dungeon of an area follows a new dungeon list", function dungeonAreasFollowList() {
  const realDungeons = window.FOREVER_DUNGEONS;
  window.FOREVER_DUNGEONS = [{ name: "Old Vault", minLevel: 20, areas: ["Vault Halls"], questIds: [] }];
  assert.equal(dungeonForArea("Vault Halls")?.name, "Old Vault");
  window.FOREVER_DUNGEONS = [{ name: "New Vault", minLevel: 30, areas: ["Vault Halls"], questIds: [] }];
  assert.equal(dungeonForArea("Vault Halls")?.name, "New Vault");
  window.FOREVER_DUNGEONS = realDungeons;
  assert.equal(dungeonForArea("Vault Halls"), null);
  assert.equal(dungeonForArea(undefined), null);
});

test("reading the path of a character without one leaves the character as it was", function readsPathWithoutWriting() {
  const { character, snapshot } = resetPlanner();
  assert.deepEqual(routeLegs(character, snapshot), []);
  assert.equal(character.route, undefined);
});

test("choosing a dungeon that opens one level after the path's end asks how to close the gap", function dungeonGapAtOneLevel() {
  const { character, snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  snapshot.level = 21;
  const gap = chooseZone(character, snapshot, "Blackfathom Deeps");
  assert.deepEqual(gap, { zone: "Blackfathom Deeps", fromLevel: 21, startLevel: 22 });
});
