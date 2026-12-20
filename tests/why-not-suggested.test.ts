import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, sampleItem } from "./helpers/fixtures.ts";
import { chosenItem, inGameLine, matchingItems, whyNotLines } from "../tools/why-not-suggested.ts";
import type { Item, ItemScan } from "../web/src/types.ts";

function ring(itemId: number, name: string, agility: number): Item {
  return sampleItem({ id: itemId, name: name, slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: agility }, sources: [{ type: "quest", questId: itemId * 10, quest: name + " Quest", zone: "Tanaris" }] });
}

function lineStarting(lines: string[], start: string): string {
  return lines.find(function startsWith(line) { return line.startsWith(start); }) || "";
}

test("why-not shows a ring passing the bar against the weaker ring and placed in that slot", function showsRingInWeakerSlot() {
  const strong = ring(1, "Strong Ring", 20);
  const weak = ring(2, "Weak Ring", 4);
  const wanted = ring(3, "Wanted Ring", 8);
  const { character, snapshot } = resetPlanner([strong, weak, wanted]);
  snapshot.equipment = { FINGER_1: strong, FINGER_2: weak };
  const lines = whyNotLines(wanted, { character: character, snapshot: snapshot });
  assert.match(lineStarting(lines, "  FINGER_2 wears Weak Ring"), /% of the slot; 5% bar yes/);
  assert.match(lineStarting(lines, "  FINGER_1 wears Strong Ring"), /5% bar NO/);
  assert.match(lineStarting(lines, "  look-ahead 3, FINGER_2"), /#1 of 1/);
  assert.match(lineStarting(lines, "  look-ahead 3, FINGER_1"), /not ranked \(small-gain\) of 0/);
  assert.match(lineStarting(lines, "  FINGER_2: best"), /^  FINGER_2: best Wanted Ring \+[\d.]+ @40  <- this item, as best$/);
});

test("why-not ranks each spec of split talents as that spec and leaves the chosen spec as it was", function ranksEachSpec() {
  const caster = sampleItem({ id: 4, name: "Caster Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { SPELL_POWER: 20 }, sources: [{ type: "quest", questId: 40, quest: "Caster Quest", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([caster]);
  snapshot.talentSpecs = ["druid-feral-cat", "druid-balance"];
  const lines = whyNotLines(caster, { character: character, snapshot: snapshot });
  const balanceStart = lines.indexOf(lineStarting(lines, "Spec Balance"));
  const feral = lines.slice(0, balanceStart).filter(function picksItem(line) { return line.endsWith("<- this item, as best"); });
  const balance = lines.slice(balanceStart).filter(function picksItem(line) { return line.endsWith("<- this item, as best"); });
  assert.equal(feral.length, 0);
  assert.ok(balance.length > 0);
  assert.equal(character.spec, undefined);
});

test("why-not says when the ring's quest is already done", function saysQuestDone() {
  const wanted = ring(3, "Wanted Ring", 8);
  const { character, snapshot } = resetPlanner([wanted]);
  snapshot.completedQuestIds = [30];
  const lines = whyNotLines(wanted, { character: character, snapshot: snapshot });
  assert.match(lineStarting(lines, "Can use"), /quests already done: 30$/);
  assert.equal(lineStarting(lines, "Obtainable"), "Obtainable: none | known source NO | only from skipped dungeons: none");
  assert.match(lineStarting(lines, "  look-ahead 3, FINGER_1"), /not ranked \(no-source\)/);
});

test("why-not names a quest QuestieDB lacks, which gives no source", function namesQuestsQuestieLacks() {
  const wanted = ring(3, "Wanted Ring", 8);
  const { character, snapshot, state } = resetPlanner([wanted]);
  state.questie = questieDetails({});
  const lines = whyNotLines(wanted, { character: character, snapshot: snapshot });
  assert.match(lineStarting(lines, "Can use"), /quests already done: none \| quests QuestieDB lacks: 30$/);
  assert.equal(lineStarting(lines, "Obtainable"), "Obtainable: none | known source NO | only from skipped dungeons: none");
});

test("why-not tells an item the scan didn't find from one that can't be had yet", function tellsWhyLeftOut() {
  const wanted = ring(3, "Wanted Ring", 8);
  const scan: ItemScan = { gameVersion: "1.60.1", gameBuild: "71139", scannedAt: "2026-12-01", notInGame: [3] };
  assert.equal(inGameLine(wanted, undefined, [3]), "In game per the last item scan: yes | can be had now per the simulator: NO");
  assert.equal(inGameLine(wanted, scan, undefined), "In game per the last item scan: NO | can be had now per the simulator: yes");
});

test("why-not finds an item by ID or by name, and won't guess between partial matches", function findsItems() {
  const items = [ring(1, "Band of Dawn", 5), ring(2, "Band of Dusk", 5)];
  assert.equal(chosenItem(matchingItems(items, "2"), "2")?.name, "Band of Dusk");
  assert.equal(chosenItem(matchingItems(items, "band of dawn"), "band of dawn")?.id, 1);
  assert.equal(matchingItems(items, "Band of").length, 2);
  assert.equal(chosenItem(matchingItems(items, "Band of"), "Band of"), null);
  assert.deepEqual(matchingItems(items, "Ring"), []);
});
