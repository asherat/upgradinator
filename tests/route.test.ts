import test from "node:test";
import assert from "node:assert/strict";
import { runPublicScript } from "./helpers/globals.ts";
import { resetPlanner } from "./helpers/realm.ts";
import { abbeyParts } from "./helpers/fixtures.ts";
import { chooseZone, dropFinishedZones, dungeonForArea, dungeonOfSource, dungeonPartsForArea, fillEmptyLevels, instanceNameOf, isGapAtPathEnd, isRouteActive, legForSource, nextZoneSuggestions, partOfCreature, pathPlace, pathSuggestions, questParts, removeLeg, renameSplitDungeons, resolveGap, routeLegs, shownZoneSuggestions, startNextZoneEarlier, updateLegEnd } from "../web/src/route.ts";
import type { Character, DungeonGuideEntry, GuideDungeon, GuideZone, QuestSpawns, Snapshot } from "../web/src/types.ts";

const REAL_GUIDE = window.ZONE_GUIDE;
const REAL_DUNGEONS = window.FOREVER_DUNGEONS;

function useDungeonGuide(dungeonGuide: Record<string, DungeonGuideEntry>): void {
  window.ZONE_GUIDE = Object.assign({}, REAL_GUIDE, { dungeonGuide: dungeonGuide });
}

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

test("every zone in the zone guide is named as the game names it", function guideUsesGameNames() {
  runPublicScript("data/zones.js");
  const gameNames = new Set(Object.values(window.FOREVER_ZONES));
  const unknown = zoneNames(REAL_GUIDE.zones).filter(function isUnknown(name) {
    return !gameNames.has(name);
  });
  assert.deepEqual(unknown, []);
});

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

test("a race with its own starting zone gets that one first of the three, every other race the usual list", function suggestsOwnStartingZone() {
  const { character, snapshot } = freshRoute();
  function firstThree(factionType: string, raceId: number | undefined): string[] {
    const player = Object.assign({}, snapshot, { level: 1, factionType: factionType, raceId: raceId });
    return zoneNames(shownZoneSuggestions(pathSuggestions(character, player, false), false).ready);
  }
  assert.deepEqual(firstThree("HORDE", 96), ["Zephras Isle", "Tirisfal Glades", "Durotar"]);
  assert.deepEqual(firstThree("ALLIANCE", 95), ["Zephras Isle", "Elwynn Forest", "Dun Morogh"]);
  assert.deepEqual(firstThree("HORDE", 2), ["Tirisfal Glades", "Durotar", "Mulgore"]);
  assert.deepEqual(firstThree("HORDE", undefined), ["Tirisfal Glades", "Durotar", "Mulgore"]);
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
  removeLeg(character, snapshot, 0);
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

test("a dungeon on or off the path counts from the level the group finder opens it at", function countsDungeonLevel() {
  const { character, snapshot } = freshRoute();
  chooseZone(character, snapshot, "Riverglades");
  assert.equal(legForSource(character, snapshot, { type: "drop", zone: "Zul'Farrak" })?.fromLevel, 44);
  assert.equal(legForSource(character, snapshot, { type: "quest", zone: "Zul'Farrak" })?.fromLevel, 44);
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

test("with dungeons as the way to level, the path suggests the dungeons open for the level and side, best tier for your side first, then newest", function suggestsDungeons() {
  const { snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  useDungeonGuide({
    "Ragefire Chasm": { endLevel: 18, tier: "A" },
    "The Deadmines": { endLevel: 24, tier: "A" },
    "Shadowfang Keep": { endLevel: 23, tier: "S", allianceTier: "D", note: "Close to the Sepulcher." },
    "Blackfathom Deeps": { endLevel: 27, tier: "A" }
  });
  snapshot.level = 20;
  const suggestions = nextZoneSuggestions(20, "HORDE", null, true);
  assert.deepEqual(zoneNames(suggestions.ready), ["Shadowfang Keep", "The Deadmines", "Wailing Caverns"], "a dungeon without a tier comes last");
  assert.deepEqual(zoneNames(suggestions.later), ["Blackfathom Deeps"]);
  assert.equal(suggestions.ready[0].maxLevel, 23);
  assert.equal(suggestions.ready[0].tier, "S");
  assert.equal(suggestions.ready[0].note, "Close to the Sepulcher.");
  assert.equal(suggestions.ready[2].maxLevel, 21, "a dungeon without a hand-set end level is suggested for four levels");
  assert.equal(suggestions.ready[2].tier, "");
  const alliance = nextZoneSuggestions(22, "ALLIANCE", null, true);
  assert.deepEqual(zoneNames(alliance.ready), ["Blackfathom Deeps", "The Deadmines", "Shadowfang Keep"], "within a tier the newest comes first, and a side's own tier counts");
  assert.equal(alliance.ready[2].tier, "D");
  assert.deepEqual(zoneNames(alliance.later), ["The Stockade"], "a dungeon is ready only from the level it opens");
  assert.deepEqual(zoneNames(nextZoneSuggestions(21, "HORDE", null, true).later), ["Blackfathom Deeps"]);
  assert.deepEqual(zoneNames(nextZoneSuggestions(22, "HORDE", null, true).later), [], "a dungeon only one side can reach is left out for the other");
  assert.ok(!zoneNames(nextZoneSuggestions(59, "HORDE", null, true).ready).includes("Molten Core"), "content that opens at the top level isn't part of leveling");
});

test("with dungeons as the way to level, zones are suggested until your side's first dungeon opens, and only dungeons after", function suggestsZonesBeforeDungeons() {
  freshRoute();
  window.FOREVER_DUNGEONS = [
    { name: "The Stockade", minLevel: 12, areas: ["The Stockade"], questIds: [], faction: "alliance" },
    { name: "Ragefire Chasm", minLevel: 13, areas: ["Ragefire Chasm"], questIds: [] },
    { name: "Razorfen Kraul", minLevel: 24, areas: ["Razorfen Kraul"], questIds: [] }
  ];
  const early = nextZoneSuggestions(12, "HORDE", null, true);
  assert.equal(early.areDungeons, false);
  assert.deepEqual(early, nextZoneSuggestions(12, "HORDE", null, false));
  assert.equal(early.ready.length > 0, true);
  const opened = nextZoneSuggestions(13, "HORDE", null, true);
  assert.equal(opened.areDungeons, true);
  assert.deepEqual(zoneNames(opened.ready), ["Ragefire Chasm"]);
  const between = nextZoneSuggestions(23, "HORDE", null, true);
  assert.equal(between.areDungeons, true);
  assert.deepEqual([zoneNames(between.ready), zoneNames(between.later)], [[], ["Razorfen Kraul"]]);
});

test("a chosen dungeon becomes a dungeon leg up to its end level, and its drops and quests count on that leg", function choosesDungeon() {
  const { character, snapshot } = freshRoute();
  window.FOREVER_DUNGEONS = LEVELING_DUNGEONS;
  useDungeonGuide({ "Shadowfang Keep": { endLevel: 23 }, "Blackfathom Deeps": { endLevel: 27 } });
  snapshot.level = 20;
  chooseZone(character, snapshot, "Shadowfang Keep");
  chooseZone(character, snapshot, "Blackfathom Deeps");
  assert.deepEqual(character.route?.legs, [{ zone: "Shadowfang Keep", toLevel: 23 }, { zone: "Blackfathom Deeps", toLevel: 27 }]);
  assert.deepEqual(routeLegs(character, snapshot).map(function shape(leg) { return [leg.zone, leg.fromLevel, leg.toLevel]; }), [["Shadowfang Keep", 20, 23], ["Blackfathom Deeps", 23, 27]]);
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
  character.route = { startLevel: 16, legs: [{ zone: null, toLevel: 20, removedZones: ["The Deadmines"] }, { zone: "Blackfathom Deeps", toLevel: 27 }] };
  fillEmptyLevels(character, 0, "Wailing Caverns");
  assert.deepEqual(character.route.legs[0], { zone: "Wailing Caverns", toLevel: 20 });
  const gap = chooseZone(character, snapshot, "Molten Core");
  assert.ok(gap !== null);
  resolveGap(character, snapshot, gap, "fill", "Shadowfang Keep");
  assert.equal(character.route.legs[2].zone, "Shadowfang Keep");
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
  removeLeg(character, snapshot, 0);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, null);
  assert.equal(legs[0].fromLevel, 42);
  assert.equal(legs[0].toLevel, 45);
  assert.deepEqual(Array.from(legs[0].removedZones ?? []), ["Riverglades"]);
  assert.equal(legs[1].zone, "Tanaris");
  assert.equal(legs[1].fromLevel, 45);
});

test("removing the zone you are in leaves only the levels still ahead of you empty, and a zone whose levels you have goes without a question", function leavesReachedLevels() {
  const { character, snapshot } = freshRoute();
  function legsAfterRemovingAt(level: number): unknown[][] {
    character.route = { startLevel: 10, legs: [{ zone: "Westfall", toLevel: 20 }, { zone: "Duskwood", toLevel: 30 }] };
    snapshot.level = level;
    removeLeg(character, snapshot, 0);
    return routeLegs(character, snapshot).map(function rangeOf(leg) { return [leg.zone, leg.fromLevel, leg.toLevel]; });
  }
  assert.deepEqual(legsAfterRemovingAt(10), [[null, 10, 20], ["Duskwood", 20, 30]]);
  assert.deepEqual(legsAfterRemovingAt(15), [[null, 15, 20], ["Duskwood", 20, 30]]);
  assert.deepEqual(legsAfterRemovingAt(21), [["Duskwood", 20, 30]]);
  character.route = { startLevel: 10, legs: [{ zone: "Westfall", toLevel: 20 }] };
  removeLeg(character, snapshot, 0);
  assert.deepEqual(character.route, { startLevel: null, legs: [] });
});

test("two removed zones each keep their own empty levels", function keepsOwnEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, snapshot, 0);
  removeLeg(character, snapshot, 2);
  const legs = routeLegs(character, snapshot);
  assert.deepEqual(Array.from(legs, function zoneOf(leg) { return leg.zone; }), [null, "Tanaris", null, "Mount Hyjal"]);
  assert.equal(legs[2].fromLevel, 50);
  assert.equal(legs[2].toLevel, 55);
});

test("removing zones next to each other merges their empty levels", function mergesEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, snapshot, 0);
  removeLeg(character, snapshot, 1);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, null);
  assert.equal(legs[0].toLevel, 50);
  assert.deepEqual(Array.from(legs[0].removedZones ?? []), ["Riverglades", "Tanaris"]);
  assert.equal(legs[1].zone, "Un'Goro Crater");
});

test("filling empty levels puts the new zone in their place", function fillsEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, snapshot, 0);
  fillEmptyLevels(character, 0, "The Hinterlands");
  const legs = routeLegs(character, snapshot);
  assert.deepEqual([legs[0].zone, legs[0].toLevel, legs[1].zone, legs[1].fromLevel], ["The Hinterlands", 45, "Tanaris", 45]);
});

test("starting the next zone earlier closes the empty levels", function startsNextZoneEarlier() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, snapshot, 0);
  startNextZoneEarlier(character, 0);
  const legs = routeLegs(character, snapshot);
  assert.equal(legs[0].zone, "Tanaris");
  assert.equal(legs[0].fromLevel, 42);
});

test("removing the last zone leaves no empty levels behind", function leavesNoTrailingEmptyLevels() {
  const { character, snapshot } = freshRoute();
  fullPath(character, snapshot);
  removeLeg(character, snapshot, 2);
  removeLeg(character, snapshot, 3);
  const legs = routeLegs(character, snapshot);
  assert.deepEqual(Array.from(legs, function zoneOf(leg) { return leg.zone; }), ["Riverglades", "Tanaris"]);
});

test("zones you've finished drop off the path once their rewards stop counting, a level past their end, and the path then starts where the last one ended", function dropsFinishedZones() {
  const { character, snapshot } = freshRoute();
  character.route = { startLevel: 42, legs: [{ zone: null, toLevel: 44, removedZones: ["Riverglades"] }, { zone: "Stranglethorn Vale", toLevel: 45 }, { zone: "Tanaris", toLevel: 48 }, { zone: "Un'Goro Crater", toLevel: 53 }] };
  assert.deepEqual(dropFinishedZones(character, snapshot), []);
  snapshot.level = 46;
  assert.deepEqual(dropFinishedZones(character, snapshot), [], "its rewards still count a level past its end");
  snapshot.level = 47;
  assert.deepEqual(dropFinishedZones(character, snapshot), ["Stranglethorn Vale"]);
  assert.deepEqual(routeLegs(character, snapshot).map(function rangeOf(leg) { return [leg.zone, leg.fromLevel, leg.toLevel]; }), [["Tanaris", 45, 48], ["Un'Goro Crater", 48, 53]]);
  snapshot.level = 49;
  assert.deepEqual(dropFinishedZones(character, snapshot), []);
  snapshot.level = 60;
  assert.deepEqual(dropFinishedZones(character, snapshot), ["Tanaris", "Un'Goro Crater"]);
  assert.equal(isRouteActive(character), false);
  assert.equal(character.route.startLevel, null);
});

test("a path whose last zone you've reached the end of clears at once, so rewards in every zone count again", function clearsPathAtItsEnd() {
  const { character, snapshot } = freshRoute();
  character.route = { startLevel: 42, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }, { zone: "Tanaris", toLevel: 48 }] };
  snapshot.level = 48;
  assert.deepEqual(dropFinishedZones(character, snapshot), ["Stranglethorn Vale", "Tanaris"]);
  assert.equal(isRouteActive(character), false);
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

const ABBEY_PARTS = abbeyParts([7]);
const QUIET_KEEP: GuideDungeon = { name: "Quiet Keep", minLevel: 20, areas: ["Quiet Keep"], questIds: [] };

function useAbbey(): void {
  window.FOREVER_DUNGEONS = ABBEY_PARTS.concat([QUIET_KEEP]);
}

function partNames(parts: GuideDungeon[]): string[] {
  return parts.map(function nameOf(part) {
    return part.name;
  });
}

function spawns(creatureIds: number[], objectIds: number[]): QuestSpawns {
  return { creatureIds: creatureIds, objectIds: objectIds };
}

test("the area of a split instance gives its parts in level order, and a source's own part comes before the area's first", function dungeonParts() {
  freshRoute();
  useAbbey();
  assert.deepEqual(partNames(dungeonPartsForArea("Old Abbey")), ["Abbey Crypt", "Abbey Library", "Abbey Chapel"]);
  assert.deepEqual(partNames(dungeonPartsForArea("Quiet Keep")), ["Quiet Keep"]);
  assert.deepEqual(dungeonPartsForArea("Elwynn Forest"), []);
  assert.deepEqual(dungeonPartsForArea(undefined), []);
  assert.equal(dungeonForArea("Old Abbey")?.name, "Abbey Crypt");
  assert.equal(dungeonOfSource({ type: "drop", zone: "Old Abbey", dungeon: "Abbey Chapel" })?.name, "Abbey Chapel");
  assert.equal(dungeonOfSource({ type: "drop", zone: "Old Abbey" })?.name, "Abbey Crypt");
  assert.equal(dungeonOfSource({ type: "drop", zone: "Elwynn Forest" }), null);
  assert.equal(instanceNameOf("Abbey Library"), "Old Abbey");
  assert.equal(instanceNameOf("Quiet Keep"), "Quiet Keep");
  assert.equal(instanceNameOf("Nowhere"), "Nowhere");
});

test("the parts of an area follow a new dungeon list", function dungeonPartsFollowList() {
  freshRoute();
  useAbbey();
  assert.equal(dungeonPartsForArea("Old Abbey").length, 3);
  window.FOREVER_DUNGEONS = [ABBEY_PARTS[0], ABBEY_PARTS[2]];
  assert.deepEqual(partNames(dungeonPartsForArea("Old Abbey")), ["Abbey Crypt", "Abbey Chapel"]);
});

test("a quest is picked up before the first part its objectives need and done in the latest; without objectives inside, its givers decide; else the first part", function questPartsOfObjectives() {
  freshRoute();
  const parts = ABBEY_PARTS;
  const noGivers = [spawns([], []), spawns([], [])];
  const throughAll = questParts(parts, { objectives: [spawns([301], []), spawns([], [250]), spawns([999], [])], givers: noGivers });
  assert.deepEqual([throughAll.pickUpBefore.name, throughAll.doneIn.name], ["Abbey Library", "Abbey Chapel"], "an objective outside the instance doesn't count");
  const sharedDrop = questParts(parts, { objectives: [spawns([102, 201], [])], givers: noGivers });
  assert.deepEqual([sharedDrop.pickUpBefore.name, sharedDrop.doneIn.name], ["Abbey Crypt", "Abbey Crypt"], "an item that drops in several parts is done in the first");
  const byGiver = questParts(parts, { objectives: [spawns([999], [])], givers: [spawns([5000], []), spawns([201], [])] });
  assert.deepEqual([byGiver.pickUpBefore.name, byGiver.doneIn.name], ["Abbey Library", "Abbey Library"]);
  const nothing = questParts(parts, { objectives: [], givers: noGivers });
  assert.deepEqual([nothing.pickUpBefore.name, nothing.doneIn.name], ["Abbey Crypt", "Abbey Crypt"]);
  assert.equal(partOfCreature(parts, 301).name, "Abbey Chapel");
  assert.equal(partOfCreature(parts, 999).name, "Abbey Crypt", "a creature no part lists counts for the first part");
});

test("a dungeon takes its side's tier where the guide sets one, else its own, and its note", function dungeonTiersPerSide() {
  freshRoute();
  useAbbey();
  useDungeonGuide({ "Abbey Library": { endLevel: 36, tier: "S", allianceTier: "B", note: "Its quests start in the city." }, "Abbey Chapel": { tier: "A", hordeTier: "C" } });
  assert.deepEqual([pathPlace("Abbey Library", "HORDE")?.tier, pathPlace("Abbey Library", "ALLIANCE")?.tier], ["S", "B"]);
  assert.deepEqual([pathPlace("Abbey Chapel", "HORDE")?.tier, pathPlace("Abbey Chapel", "ALLIANCE")?.tier], ["C", "A"]);
  assert.equal(pathPlace("Abbey Library", "HORDE")?.note, "Its quests start in the city.");
  assert.equal(pathPlace("Abbey Library", "HORDE")?.maxLevel, 36);
  assert.equal(pathPlace("Abbey Crypt", "HORDE")?.tier, "");
  assert.equal(pathPlace("Abbey Crypt", "HORDE")?.note, "");
  assert.equal(pathPlace("Abbey Crypt", "HORDE")?.isDungeon, true);
  assert.equal(pathPlace("Old Abbey", "HORDE"), null, "an instance split into parts is no place of its own");
});

test("a part leg counts only its own part's drops and quests; the other parts count anywhere from their own level", function partLegs() {
  const { character, snapshot } = freshRoute();
  useAbbey();
  useDungeonGuide({ "Abbey Library": { endLevel: 36 } });
  snapshot.level = 33;
  chooseZone(character, snapshot, "Abbey Library");
  const library = legForSource(character, snapshot, { type: "drop", zone: "Old Abbey", dungeon: "Abbey Library" });
  assert.deepEqual([library?.zone, library?.fromLevel, library?.toLevel, library?.anywhere], ["Abbey Library", 33, 36, undefined]);
  const chapel = legForSource(character, snapshot, { type: "quest", zone: "Old Abbey", dungeon: "Abbey Chapel" });
  assert.deepEqual([chapel?.zone, chapel?.fromLevel, chapel?.anywhere], ["Abbey Chapel", 38, true]);
});

test("saved skips and legs that name a split instance take its parts' names", function renamesSplitInstances() {
  freshRoute();
  useAbbey();
  const character: Character = {
    slug: "old-save", displayName: "Old Save", skippedDungeons: ["Old Abbey", "Quiet Keep", "Abbey Chapel"],
    route: { startLevel: 30, legs: [{ zone: "Old Abbey", toLevel: 40 }, { zone: null, toLevel: 42, removedZones: ["Old Abbey", "Tanaris"] }, { zone: "Quiet Keep", toLevel: 44 }] }
  };
  renameSplitDungeons(character);
  assert.deepEqual(character.skippedDungeons, ["Abbey Crypt", "Abbey Library", "Abbey Chapel", "Quiet Keep"]);
  assert.deepEqual(character.route?.legs, [
    { zone: "Abbey Crypt", toLevel: 40 },
    { zone: null, toLevel: 42, removedZones: ["Abbey Crypt", "Abbey Library", "Abbey Chapel", "Tanaris"] },
    { zone: "Quiet Keep", toLevel: 44 }
  ]);
  const renamed = JSON.stringify(character);
  renameSplitDungeons(character);
  assert.equal(JSON.stringify(character), renamed, "renaming twice changes nothing");
  const plain: Character = { slug: "new-save", displayName: "New Save" };
  renameSplitDungeons(plain);
  assert.deepEqual(plain, { slug: "new-save", displayName: "New Save" });
});

test("every dungeon guide entry names a dungeon and has a known tier", function guideNamesDungeons() {
  freshRoute();
  const tiers = REAL_GUIDE.tierOrder;
  const guide = REAL_GUIDE.dungeonGuide || {};
  for (const name of Object.keys(guide)) {
    const entry = guide[name];
    assert.ok(REAL_DUNGEONS.some(function isNamed(dungeon) { return dungeon.name === name; }), name);
    for (const tier of [entry.tier, entry.hordeTier, entry.allianceTier]) {
      assert.ok(tier === undefined || tiers.includes(tier), name + " " + tier);
    }
    assert.ok(entry.tier !== undefined, name);
  }
});

test("a zone's end level is a whole number, and raising it past later zones names the ones that go", function raisesLegEnd() {
  const { character, snapshot } = resetPlanner(null, { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 47 }, { zone: "Felwood", toLevel: 50 }, { zone: null, toLevel: 52 }, { zone: "Winterspring", toLevel: 58 }] } });
  assert.deepEqual(updateLegEnd(character, snapshot, 0, "48.5"), []);
  assert.equal(character.route?.legs[0].toLevel, 48);
  assert.deepEqual(updateLegEnd(character, snapshot, 0, "53"), ["Felwood"]);
  assert.deepEqual(character.route?.legs, [{ zone: "Tanaris", toLevel: 53 }, { zone: "Winterspring", toLevel: 58 }]);
});

test("filling empty levels with the zone before them makes that zone last longer", function stretchesZoneBefore() {
  const { character } = resetPlanner(null, { route: { startLevel: 12, legs: [{ zone: "Loch Modan", toLevel: 15 }, { zone: null, toLevel: 25 }, { zone: "Duskwood", toLevel: 30 }] } });
  fillEmptyLevels(character, 1, "Loch Modan");
  assert.deepEqual(character.route?.legs, [{ zone: "Loch Modan", toLevel: 25 }, { zone: "Duskwood", toLevel: 30 }]);
});
