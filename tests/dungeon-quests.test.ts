import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { abbeyParts } from "./helpers/fixtures.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import { questsBeforeDungeon } from "../web/src/dungeon-quests.ts";

const ZONES = { 17: "The Barrens", 1176: "Zul'Farrak" };
const ALLIANCE_RACES = 77;

function quest(questId: number, fields: { [key: string]: string | number }, giver: number): string[] {
  return [tocLine("Quest-" + questId + "-S", encodeBase64(fields)), tocLine("Quest-" + questId + "-2", encodeBase64([[giver]]))];
}

function giver(npcId: number, name: string, zoneId: number): string[] {
  const spawns: { [key: string]: number[][] } = {};
  spawns[zoneId] = [[50, 50]];
  return [tocLine("Npc-" + npcId + "-S", encodeBase64({ 1: name, 9: zoneId })), tocLine("Npc-" + npcId + "-7", encodeBase64(spawns))];
}

function questDatabase(): QuestieDetails {
  const lines = [
    ...giver(10, "Outside Giver", 17),
    ...giver(11, "Inside Giver", 1176),
    ...quest(1, { 1: "Outside Quest", 4: 40, 5: 44, 17: 1176 }, 10),
    ...quest(2, { 1: "Inside Quest", 4: 40, 5: 44, 17: 1176 }, 11),
    ...quest(3, { 1: "Done Quest", 4: 40, 5: 44, 17: 1176 }, 10),
    ...quest(4, { 1: "Too High", 4: 50, 5: 52, 17: 1176 }, 10),
    ...quest(5, { 1: "Long Chain End", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-5-12", encodeBase64([8])),
    ...quest(8, { 1: "Chain Three", 4: 30, 5: 35, 17: 17 }, 10),
    tocLine("Quest-8-12", encodeBase64([7])),
    ...quest(7, { 1: "Chain Two", 4: 30, 5: 35, 17: 17 }, 10),
    tocLine("Quest-7-12", encodeBase64([6])),
    ...quest(6, { 1: "Chain One", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(9, { 1: "Alliance Only", 4: 40, 5: 44, 6: ALLIANCE_RACES, 17: 1176 }, 10)
  ];
  const toc = buildToc(lines);
  return buildQuestieDetails(toc, [], ZONES, [1, 2, 3, 4, 5, 9]);
}

test("a dungeon on the path counts the quests to pick up outside before going, and where", function countsQuestsFirst() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1, 2, 3, 4, 5, 9] }];
  const done = Object.assign({}, snapshot, { completedQuestIds: [3] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, done, questDatabase()), { count: 1, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 52, done, questDatabase()), { count: 2, places: ["The Barrens"] });
});

test("a quest with a giver per side is picked up at the character's own side's", function countsOwnSideGiver() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  const lines = [
    tocLine("Npc-10-S", encodeBase64({ 1: "Horde Giver", 9: 17, 13: "H" })),
    tocLine("Npc-11-S", encodeBase64({ 1: "Alliance Giver", 9: 440, 13: "A" })),
    tocLine("Quest-1-S", encodeBase64({ 1: "Library Errand", 4: 40, 5: 44, 17: 1176 })),
    tocLine("Quest-1-2", encodeBase64([[10, 11]]))
  ];
  const database = buildQuestieDetails(buildToc(lines), [], Object.assign({ 440: "Tanaris" }, ZONES), [1]);
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database), { count: 1, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, Object.assign({}, snapshot, { factionType: "ALLIANCE" }), database), { count: 1, places: ["Tanaris"] });
});

test("a quest given in the other side's capital isn't counted, unless the dungeon's entrance is in that city", function skipsOtherSidesCapital() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1, 2] }];
  const lines = [
    ...giver(10, "City Giver", 1657),
    ...giver(11, "Outside Giver", 17),
    ...quest(1, { 1: "City Quest", 4: 40, 5: 44, 17: 1176 }, 10),
    ...quest(2, { 1: "Outside Quest", 4: 40, 5: 44, 17: 1176 }, 11)
  ];
  const database = buildQuestieDetails(buildToc(lines), [], Object.assign({ 1657: "Darnassus" }, ZONES), [1, 2]);
  const alliance = Object.assign({}, snapshot, { factionType: "ALLIANCE" });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database), { count: 1, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, alliance, database), { count: 2, places: ["Darnassus", "The Barrens"] });
  database.dungeonEntrances = { "Zul'Farrak": { zone: "Tanaris", x: 38, y: 20 } };
  assert.equal(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database).count, 1);
  database.dungeonEntrances = { "Zul'Farrak": { zone: "Darnassus", x: 38, y: 20 } };
  assert.equal(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database).count, 2);
});

function carrying(questIds: number[]): { questId: number; complete: boolean }[] {
  return questIds.map(function entryOf(questId) {
    return { questId: questId, complete: false };
  });
}

test("a quest the character already carries isn't one to pick up, and the step after it counts instead", function skipsCarriedQuests() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1, 2, 3, 4, 5, 9] }];
  const chainStarted = Object.assign({}, snapshot, { completedQuestIds: [3, 6] });
  function countCarrying(questIds: number[]): number {
    return questsBeforeDungeon("Zul'Farrak", 46, Object.assign({}, chainStarted, { questLog: carrying(questIds) }), questDatabase()).count;
  }
  assert.equal(countCarrying([]), 2);
  assert.equal(countCarrying([7]), 2);
  assert.equal(countCarrying([1, 7]), 1);
  assert.equal(countCarrying([1, 7, 8]), 1);
  assert.equal(countCarrying([1, 7, 8, 5]), 0);
});

test("a carried step doesn't shorten the chain: four quests still to do aren't counted", function carriedStepsStillToDo() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [5] }];
  const carryingFirst = Object.assign({}, snapshot, { questLog: carrying([6]) });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, carryingFirst, questDatabase()), { count: 0, places: [] });
});

test("a carried step counts as taken: the next of several needed steps counts, and a carried dungeon quest needs nothing", function carriedStepsAreTaken() {
  const { snapshot } = resetPlanner();
  const lines = [
    ...giver(10, "Outside Giver", 17),
    ...quest(2, { 1: "First Need", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(3, { 1: "Second Need", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(1, { 1: "Needs Both", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-1-12", encodeBase64([2, 3])),
    ...quest(5, { 1: "One Way", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(6, { 1: "Other Way", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(4, { 1: "Needs Either", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-4-13", encodeBase64([5, 6]))
  ];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [1, 4]);
  const state = Object.assign({}, snapshot, { completedQuestIds: [6], questLog: carrying([2, 4]) });
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, state, database), { count: 1, places: ["The Barrens"] });
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [4] }];
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, state, database), { count: 0, places: [] });
});

test("a carried quest done inside the dungeon unlocks the next step only once it's complete", function carriedDungeonStep() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1, 2] }];
  const lines = [
    ...giver(10, "Town Giver", 17),
    ...quest(1, { 1: "Inside Job", 4: 40, 5: 44, 17: 1176 }, 10),
    ...quest(2, { 1: "Follow-up", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-2-12", encodeBase64([1]))
  ];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [1, 2]);
  const unfinished = Object.assign({}, snapshot, { questLog: [{ questId: 1, complete: false }] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, unfinished, database), { count: 0, places: [] });
  const finished = Object.assign({}, snapshot, { questLog: [{ questId: 1, complete: true }] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, finished, database), { count: 1, places: ["The Barrens"] });
});

test("a carried quest done in another dungeon opens nothing until complete", function carriedQuestsElsewhere() {
  const { snapshot } = resetPlanner();
  const lines = [
    ...giver(10, "Town Giver", 17),
    ...quest(20, { 1: "Other Dungeon Job", 4: 40, 5: 44, 17: 1176 }, 10),
    ...quest(21, { 1: "City Step", 4: 40, 5: 44, 17: 17 }, 10),
    tocLine("Quest-21-12", encodeBase64([20])),
    ...quest(22, { 1: "This Dungeon Job", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-22-12", encodeBase64([21])),
    ...quest(30, { 1: "Main Quest", 4: 40, 5: 44, 17: 1176 }, 10)
  ];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [20, 22, 30]);
  window.FOREVER_DUNGEONS = [
    { name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [22, 30] },
    { name: "Maraudon", minLevel: 42, areas: ["Maraudon"], questIds: [20] }
  ];
  const state = Object.assign({}, snapshot, { questLog: carrying([20, 30]) });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, state, database), { count: 0, places: [] });
  const finished = Object.assign({}, snapshot, { questLog: [{ questId: 20, complete: true }, { questId: 30, complete: false }] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, finished, database), { count: 1, places: ["The Barrens"] });
});

test("a carried breadcrumb doesn't hide the dungeon quest it leads to", function carriedBreadcrumb() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [40] }];
  const lines = [
    ...giver(10, "Town Giver", 17),
    ...quest(41, { 1: "Breadcrumb", 4: 40, 5: 44, 17: 17 }, 10),
    ...quest(40, { 1: "Main Quest", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-40-16", encodeBase64([41]))
  ];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [40]);
  const state = Object.assign({}, snapshot, { questLog: carrying([41]) });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, state, database), { count: 1, places: ["The Barrens"] });
});

test("a dungeon quest the character can't take yet, for want of reputation, isn't counted", function skipsQuestsTheCharacterCantTake() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  const lines = [...giver(10, "Outside Giver", 17), ...quest(1, { 1: "Revered Quest", 4: 40, 5: 44, 17: 1176 }, 10), tocLine("Quest-1-19", encodeBase64([87, 21000]))];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [1]);
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database), { count: 0, places: [] });
  const honored = Object.assign({}, snapshot, { reputations: { 87: 5 } });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, honored, database), { count: 1, places: ["The Barrens"] });
});

test("a dungeon quest with an either-or first step counts the step the character can take", function countsTakeableFirstStep() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  const lines = [
    ...giver(10, "Outside Giver", 17),
    ...quest(2, { 1: "Tailor's Way", 4: 30, 5: 35, 17: 17 }, 10),
    tocLine("Quest-2-18", encodeBase64([197, 230])),
    ...quest(3, { 1: "Plain Way", 4: 30, 5: 35, 17: 17 }, 10),
    ...quest(1, { 1: "Dungeon Quest", 4: 40, 5: 44, 17: 1176 }, 10),
    tocLine("Quest-1-13", encodeBase64([2, 3]))
  ];
  const database = buildQuestieDetails(buildToc(lines), [], ZONES, [1]);
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, database), { count: 1, places: ["The Barrens"] });
});

test("without Questie or for an unknown dungeon there are no quests to show", function needsQuestie() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, null), { count: 0, places: [] });
  assert.deepEqual(questsBeforeDungeon("Nowhere", 46, snapshot, questDatabase()), { count: 0, places: [] });
});

const ABBEY_ZONES = { 17: "The Barrens", 796: "Old Abbey" };

function abbeyQuest(questId: number, objectiveCreatures: number[], prerequisites: number[]): string[] {
  const lines = quest(questId, { 1: "Abbey Quest " + questId, 4: 30, 5: 35, 17: 796 }, 10);
  lines.push(tocLine("Quest-" + questId + "-10", encodeBase64([objectiveCreatures.map(function objective(creatureId) { return [creatureId]; })])));
  if (prerequisites.length > 0) {
    lines.push(tocLine("Quest-" + questId + "-12", encodeBase64(prerequisites)));
  }
  return lines;
}

function abbeyDatabase(): QuestieDetails {
  const lines = [
    ...giver(10, "Outside Giver", 17),
    ...abbeyQuest(21, [201], []),
    ...abbeyQuest(22, [301, 201], []),
    ...abbeyQuest(23, [301], []),
    ...abbeyQuest(24, [201], []),
    ...abbeyQuest(25, [201], [24])
  ];
  const toc = buildToc(lines);
  return buildQuestieDetails(toc, [], ABBEY_ZONES, [21, 22, 23, 24, 25]);
}

function useAbbey(): void {
  window.FOREVER_DUNGEONS = abbeyParts([21, 22, 23, 24, 25]);
}

test("in a split instance a quest is listed before the first part its objectives need, and a step several quests lead to counts once", function countsQuestsBeforePart() {
  const { snapshot } = resetPlanner();
  useAbbey();
  const questie = abbeyDatabase();
  assert.deepEqual(questsBeforeDungeon("Abbey Library", 40, snapshot, questie), { count: 3, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Abbey Chapel", 40, snapshot, questie), { count: 1, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Abbey Crypt", 40, snapshot, questie), { count: 0, places: [] });
});

test("either-or first steps count as one step, so a dungeon quest with three ways in still counts its first step", function countsEitherOrStepsOnce() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [20] }];
  const lines = [
    ...giver(10, "Outside Giver", 17),
    ...giver(11, "Inside Giver", 1176),
    ...quest(20, { 1: "Ways In End", 4: 40, 5: 44, 17: 1176 }, 11),
    tocLine("Quest-20-13", encodeBase64([21, 22, 23])),
    ...quest(21, { 1: "Way One", 4: 40, 5: 44, 17: 17 }, 10),
    tocLine("Quest-21-16", encodeBase64([22, 23])),
    ...quest(22, { 1: "Way Two", 4: 40, 5: 44, 17: 17 }, 10),
    tocLine("Quest-22-16", encodeBase64([21, 23])),
    ...quest(23, { 1: "Way Three", 4: 40, 5: 44, 17: 17 }, 10),
    tocLine("Quest-23-16", encodeBase64([21, 22]))
  ];
  const questie = buildQuestieDetails(buildToc(lines), [], ZONES, [20]);
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, questie), { count: 1, places: ["The Barrens"] });
});
