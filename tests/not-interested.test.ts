import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, questieItem, sampleItem, tsmPrices } from "./helpers/fixtures.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { STORAGE_KEYS, readStorage, state } from "../web/src/state.ts";
import { canUndoHide, hideItem, lastHidden, pruneNotInterested, restoreDungeon, restoreItem, skipDungeon, undoLastHide } from "../web/src/ui/not-interested.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import type { CborValue } from "./helpers/cbor.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import { obtainableSources } from "../web/src/sources.ts";
import { reachProblem } from "../web/src/upgrades.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { render } from "../web/src/gear.ts";
import type { Character, Item, ItemSource, Settings, UpgradeOptions } from "../web/src/types.ts";

usePageRedraw(render);

function questSource(questId: number, zone: string): ItemSource[] {
  return [{ type: "quest", questId: questId, quest: "Quest " + questId, zone: zone }];
}

function bossDrop(zone: string): ItemSource {
  return { type: "drop", npcId: 9, npc: "Boss", zone: zone };
}

function upgradeNames(slotKey: string): string[] {
  const options: UpgradeOptions | undefined = state.upgradesBySlot[slotKey];
  if (!options) {
    return [];
  }
  const names = [options.best.item.name];
  if (options.quicker !== null) {
    names.push(options.quicker.item.name);
  }
  return names;
}

function savedCharacterField(field: keyof Character): unknown {
  const saved = readStorage<Settings | null>(STORAGE_KEYS.settings, null);
  assert.ok(saved);
  return saved.characters[0][field];
}

function bigHelm(): Item {
  return sampleItem({ id: 100, name: "Big Helm", slot: "HEAD", stats: { AGILITY: 15 }, sources: questSource(980, "Tanaris") });
}

test("hiding an item takes it off the upgrades, and Undo brings it back", function hidingCanBeUndone() {
  const helm = bigHelm();
  const { character } = resetPlanner([helm]);
  hideItem(helm.id);
  assert.deepEqual(character.hiddenItemIds, [100]);
  assert.deepEqual(savedCharacterField("hiddenItemIds"), [100]);
  assert.deepEqual(upgradeNames("HEAD"), []);
  assert.equal(lastHidden.value?.text, "Hid Big Helm.");
  undoLastHide();
  assert.deepEqual(character.hiddenItemIds, []);
  assert.deepEqual(savedCharacterField("hiddenItemIds"), []);
  assert.deepEqual(upgradeNames("HEAD"), ["Big Helm"]);
  assert.equal(lastHidden.value, null);
});

test("Undo after hiding acts on the character the item was hidden for, and shows only for it", function undoesOwnHide() {
  const helm = bigHelm();
  const { character } = resetPlanner([helm]);
  hideItem(helm.id);
  assert.equal(canUndoHide(), true);
  const other = { slug: "other-hero", displayName: "Other Hero", hiddenItemIds: [helm.id] };
  state.settings.characters.push(other);
  state.settings.selectedCharacterSlug = other.slug;
  assert.equal(canUndoHide(), false);
  undoLastHide();
  assert.deepEqual(character.hiddenItemIds, []);
  assert.deepEqual(other.hiddenItemIds, [helm.id]);
});

test("hiding the same item twice keeps it once", function hidingTwiceKeepsOne() {
  const helm = bigHelm();
  const { character } = resetPlanner([helm]);
  hideItem(helm.id);
  hideItem(helm.id);
  assert.deepEqual(character.hiddenItemIds, [100]);
});

test("skipping a dungeon stops its drops counting, and Undo counts them again", function skippingCanBeUndone() {
  const helm = sampleItem({ id: 110, name: "Troll Helm", slot: "HEAD", stats: { AGILITY: 15 } });
  const { character } = resetPlanner([helm]);
  state.questie = questieDetails({ items: { 110: questieItem([bossDrop("Zul'Farrak")]) } });
  skipDungeon("Zul'Farrak");
  assert.deepEqual(character.skippedDungeons, ["Zul'Farrak"]);
  assert.deepEqual(savedCharacterField("skippedDungeons"), ["Zul'Farrak"]);
  assert.deepEqual(upgradeNames("HEAD"), []);
  assert.equal(lastHidden.value?.text, "Skipped Zul'Farrak: its drops and quests no longer count.");
  undoLastHide();
  assert.deepEqual(character.skippedDungeons, []);
  assert.deepEqual(upgradeNames("HEAD"), ["Troll Helm"]);
  assert.equal(lastHidden.value, null);
});

test("Undo brings back only the last thing hidden, and a second Undo changes nothing", function undoesOnlyTheLast() {
  const { character } = resetPlanner([]);
  hideItem(201);
  skipDungeon("Zul'Farrak");
  undoLastHide();
  assert.deepEqual(character.hiddenItemIds, [201]);
  assert.deepEqual(character.skippedDungeons, []);
  undoLastHide();
  assert.deepEqual(character.hiddenItemIds, [201]);
  assert.deepEqual(character.skippedDungeons, []);
});

test("restoring a hidden item or a skipped dungeon brings back only that one", function restoresOne() {
  const { character } = resetPlanner([]);
  hideItem(201);
  hideItem(202);
  skipDungeon("Zul'Farrak");
  skipDungeon("Razorfen Downs");
  restoreItem(201);
  assert.deepEqual(character.hiddenItemIds, [202]);
  restoreDungeon("Zul'Farrak");
  assert.deepEqual(character.skippedDungeons, ["Razorfen Downs"]);
  assert.deepEqual(savedCharacterField("hiddenItemIds"), [202]);
  assert.deepEqual(savedCharacterField("skippedDungeons"), ["Razorfen Downs"]);
});

test("Refresh drops hidden items that are no longer upgrades or no longer exist, and keeps the rest", function prunesHiddenItems() {
  const helm = bigHelm();
  const boots = sampleItem({ id: 101, name: "Swift Boots", slot: "FEET", stats: { AGILITY: 15 }, sources: questSource(981, "Tanaris") });
  const { character, snapshot } = resetPlanner([helm, boots], { hiddenItemIds: [100, 101, 999] });
  snapshot.equipment.FEET = sampleItem({ id: 102, name: "Better Boots", slot: "FEET", stats: { AGILITY: 20 } });
  forgetAllEntries();
  const removed = pruneNotInterested(character, snapshot);
  assert.deepEqual(removed, { items: ["Swift Boots", "item 999"], dungeons: [] });
  assert.deepEqual(character.hiddenItemIds, [100]);
  assert.deepEqual(savedCharacterField("hiddenItemIds"), [100]);
});

test("hidden items stay hidden while TSM's prices can't be read, and are judged again once they can", function keepsHiddenWithoutPrices() {
  const boots = sampleItem({ id: 101, name: "Swift Boots", slot: "FEET", stats: { AGILITY: 15 } });
  const { character, snapshot, state: planner } = resetPlanner([boots], { hiddenItemIds: [101, 999] });
  planner.tsm = tsmPrices({ isEmpty: true });
  assert.deepEqual(pruneNotInterested(character, snapshot), { items: ["item 999"], dungeons: [] });
  planner.tsm = null;
  planner.folderErrors = { tsm: "can't be read" };
  assert.deepEqual(pruneNotInterested(character, snapshot).items, []);
  planner.folderErrors = {};
  planner.tsm = tsmPrices({ scope: "Horde" });
  snapshot.equipment.FEET = sampleItem({ id: 102, name: "Better Boots", slot: "FEET", stats: { AGILITY: 20 } });
  assert.deepEqual(pruneNotInterested(character, snapshot).items, ["Swift Boots"]);
});

test("without Questie, a small upgrade that may drop on the path stays hidden, and one too small for the path doesn't", function keepsSmallUpgradesWithoutQuestie() {
  const small = sampleItem({ id: 103, name: "Small Boots", slot: "FEET", stats: { AGILITY: 104 } });
  const tiny = sampleItem({ id: 104, name: "Tiny Boots", slot: "FEET", stats: { AGILITY: 101 } });
  const { character, snapshot } = resetPlanner([small, tiny], { hiddenItemIds: [103, 104], route: { startLevel: 40, legs: [{ zone: "Tanaris", toLevel: 50 }] } });
  snapshot.equipment.FEET = sampleItem({ id: 102, name: "Worn Boots", slot: "FEET", stats: { AGILITY: 100 } });
  assert.deepEqual(pruneNotInterested(character, snapshot), { items: ["Tiny Boots"], dungeons: [] });
  assert.deepEqual(savedCharacterField("hiddenItemIds"), [103]);
});

test("Refresh drops a skipped dungeon that no longer has upgrades, and keeps one that does", function prunesSkippedDungeons() {
  const trollHelm = sampleItem({ id: 110, name: "Troll Helm", slot: "HEAD", stats: { AGILITY: 15 } });
  const minerBoots = sampleItem({ id: 111, name: "Miner Boots", slot: "FEET", stats: { AGILITY: 2 } });
  const { character, snapshot } = resetPlanner([trollHelm, minerBoots], { skippedDungeons: ["Zul'Farrak", "The Deadmines", "Razorfen Downs"] });
  snapshot.equipment.FEET = sampleItem({ id: 112, name: "Worn Boots", slot: "FEET", stats: { AGILITY: 10 } });
  state.questie = questieDetails({ items: {
    110: questieItem([bossDrop("Zul'Farrak")]),
    111: questieItem([bossDrop("The Deadmines")])
  } });
  const removed = pruneNotInterested(character, snapshot);
  assert.deepEqual(removed, { items: [], dungeons: ["The Deadmines", "Razorfen Downs"] });
  assert.deepEqual(character.skippedDungeons, ["Zul'Farrak"]);
  assert.deepEqual(savedCharacterField("skippedDungeons"), ["Zul'Farrak"]);
});

test("without Questie, Refresh keeps every skipped dungeon, since it can't tell what drops there", function keepsSkipsWithoutQuestie() {
  const { character, snapshot } = resetPlanner([], { skippedDungeons: ["The Deadmines"] });
  assert.deepEqual(pruneNotInterested(character, snapshot), { items: [], dungeons: [] });
  assert.deepEqual(character.skippedDungeons, ["The Deadmines"]);
});

test("skipping a dungeon leaves out a quest outside whose chain still goes into it, and its rewards keep the skip", function skipsChainsThroughDungeon() {
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [] }];
  const helm = sampleItem({ id: 110, name: "Chain Helm", stats: { AGILITY: 30 }, sources: [{ type: "quest", questId: 51, quest: "Last Step", zone: "Tanaris" }] });
  const { character, snapshot, state: planner } = resetPlanner([helm], { skippedDungeons: ["Zul'Farrak"] });
  planner.questie = buildQuestieDetails(buildToc([
    tocLine("Npc-10-S", encodeBase64({ 1: "Outside Giver", 9: 440 })),
    tocLine("Npc-11-S", encodeBase64({ 1: "Inside Boss", 9: 1176 })),
    tocLine("Quest-50-S", encodeBase64({ 1: "Kill the Boss", 4: 40, 5: 44, 17: 440 })),
    tocLine("Quest-50-2", encodeBase64([[10]])),
    tocLine("Quest-50-3", encodeBase64([[10]])),
    tocLine("Quest-50-10", encodeBase64([[[11, ""]]])),
    tocLine("Quest-51-S", encodeBase64({ 1: "Last Step", 4: 40, 5: 44, 17: 440 })),
    tocLine("Quest-51-2", encodeBase64([[10]])),
    tocLine("Quest-51-13", encodeBase64([50]))
  ]), [], { 440: "Tanaris", 1176: "Zul'Farrak" }, [51]);
  assert.deepEqual(obtainableSources(helm, snapshot, character, planner), []);
  assert.deepEqual(pruneNotInterested(character, snapshot).dungeons, [], "the skip still leaves something out");
  const pastDungeon = Object.assign({}, snapshot, { completedQuestIds: [50] });
  assert.equal(obtainableSources(helm, pastDungeon, character, planner).length, 1, "the part inside is done");
  character.skippedDungeons = [];
  assert.equal(obtainableSources(helm, snapshot, character, planner).length, 1);
});

function dungeonQuestPlanner(objectives: CborValue, itemDrops: Record<number, number[]>): { item: Item; planner: ReturnType<typeof resetPlanner> } {
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 42, areas: ["Zul'Farrak"], questIds: [] }, { name: "Uldaman", minLevel: 41, areas: ["Uldaman"], questIds: [] }];
  const item = sampleItem({ id: 110, name: "Two Dungeon Helm", stats: { AGILITY: 30 }, sources: [{ type: "quest", questId: 50, quest: "Two Dungeons", zone: "Tanaris" }] });
  const planner = resetPlanner([item]);
  const drops = Object.entries(itemDrops).map(function dropLine([itemId, creatureIds]) {
    return tocLine("Item-" + itemId + "-2", encodeBase64(creatureIds));
  });
  planner.state.questie = buildQuestieDetails(buildToc([
    tocLine("Npc-10-S", encodeBase64({ 1: "Outside Giver", 9: 440 })),
    tocLine("Npc-11-S", encodeBase64({ 1: "First Boss", 9: 1176 })),
    tocLine("Npc-12-S", encodeBase64({ 1: "Second Boss", 9: 1337 })),
    tocLine("Quest-50-S", encodeBase64({ 1: "Two Dungeons", 4: 40, 5: 44, 17: 440 })),
    tocLine("Quest-50-2", encodeBase64([[10]])),
    tocLine("Quest-50-3", encodeBase64([[10]])),
    tocLine("Quest-50-10", encodeBase64(objectives))
  ].concat(drops)), [], { 440: "Tanaris", 1176: "Zul'Farrak", 1337: "Uldaman" }, [50]);
  return { item: item, planner: planner };
}

test("a quest that needs two dungeons is left out when either is skipped, and the reason names the skipped one", function needsBothDungeons() {
  const { item, planner } = dungeonQuestPlanner([[[11, ""], [12, ""]]], {});
  for (const dungeonName of ["Zul'Farrak", "Uldaman"]) {
    planner.character.skippedDungeons = [dungeonName];
    assert.deepEqual(obtainableSources(item, planner.snapshot, planner.character, planner.state), []);
    assert.deepEqual(reachProblem(item, planner.snapshot, planner.character, planner.state), { kind: "skipped", dungeons: [dungeonName] });
  }
});

test("a quest item that drops in two dungeons is left out only when both are skipped", function needsEitherDungeon() {
  const { item, planner } = dungeonQuestPlanner({ 3: [[200, ""]] }, { 200: [11, 12] });
  planner.character.skippedDungeons = ["Zul'Farrak"];
  assert.equal(obtainableSources(item, planner.snapshot, planner.character, planner.state).length, 1);
  planner.character.skippedDungeons = ["Zul'Farrak", "Uldaman"];
  assert.deepEqual(reachProblem(item, planner.snapshot, planner.character, planner.state), { kind: "skipped", dungeons: ["Zul'Farrak", "Uldaman"] });
});
