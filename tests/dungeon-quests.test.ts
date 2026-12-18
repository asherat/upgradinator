import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { encodeBase64 } from "./helpers/cbor.ts";
import { QUESTIE } from "../web/src/questie.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import { questsBeforeDungeon } from "../web/src/dungeon-quests.ts";

const ZONES = { 17: "The Barrens", 1176: "Zul'Farrak" };
const ALLIANCE_RACES = 77;

function tocLine(key: string, value: string): string {
  return "## X-" + key + ": " + value;
}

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
  const toc = ["## Interface: 16001", "## Version: 9.9.9"].concat(lines).join("\r\n");
  return QUESTIE.buildDetails(toc, [], ZONES, [1, 2, 3, 4, 5, 9]);
}

test("a dungeon on the path counts the quests to pick up outside before going, and where", function countsQuestsFirst() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1, 2, 3, 4, 5, 9] }];
  const done = Object.assign({}, snapshot, { completedQuestIds: [3] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, done, questDatabase()), { count: 1, places: ["The Barrens"] });
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 52, done, questDatabase()), { count: 2, places: ["The Barrens"] });
});

test("without Questie or for an unknown dungeon there are no quests to show", function needsQuestie() {
  const { snapshot } = resetPlanner();
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [1] }];
  assert.deepEqual(questsBeforeDungeon("Zul'Farrak", 46, snapshot, null), { count: 0, places: [] });
  assert.deepEqual(questsBeforeDungeon("Nowhere", 46, snapshot, questDatabase()), { count: 0, places: [] });
});
