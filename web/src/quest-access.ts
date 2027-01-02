import "./legacy.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import { factionLetterOf } from "./prices.ts";
import { allowsRace, availableStepsAfter, isPartnerDone, questById, questChain, questPrerequisitesOf, questSpawnSets, zonesHandedInInside, zonesLedInto } from "./questie.ts";
import type { ChainStep, QuestieDetails } from "./questie.ts";
import { isTierWithinReach } from "./reputations.ts";
import { dungeonForArea, dungeonPartsForArea, questParts } from "./route.ts";
import { professionOf } from "./state.ts";
import type { FolderData, GuideDungeon, Item, ItemSource, QuestieItemDetail, QuestieQuest, QuestLogEntry, Snapshot, UnmetNeed } from "./types.ts";

const CLASS_BITS: Record<string, number> = { Warrior: 1, Paladin: 2, Hunter: 4, Rogue: 8, Priest: 16, Shaman: 64, Mage: 128, Warlock: 256, Druid: 1024 };
const completedQuestIndex = keyedCache<Set<number>, Snapshot>();
const eliteQuestIndex = keyedCache<boolean>();
const questBlockCache = keyedCache<QuestBlock>();

export function completedQuests(snapshot: Snapshot): Set<number> {
  const entries = entriesFor(completedQuestIndex, [snapshot.completedQuestIds]);
  let questIds = entries.get(snapshot);
  if (questIds === undefined) {
    questIds = new Set(snapshot.completedQuestIds || []);
    entries.set(snapshot, questIds);
  }
  return questIds;
}

function isForClass(classes: number, snapshot: Snapshot): boolean {
  const classBit = CLASS_BITS[snapshot.className];
  return !classes || !classBit || Boolean(classes & classBit);
}

function isReplacedQuest(questId: number): boolean {
  return window.GAME_RULES.replacedQuestIds.indexOf(questId) !== -1;
}

function questSuitsCharacter(quest: QuestieQuest, snapshot: Snapshot): boolean {
  return !isReplacedQuest(quest.id) && (quest.faction === null || quest.faction === snapshot.factionType) && isForClass(quest.classes, snapshot) && allowsRace(quest.races, snapshot.raceId);
}

export function hasSkill(snapshot: Snapshot, professionName: string, level: number): boolean {
  const profession = professionOf(snapshot, professionName);
  if (profession === null) {
    return false;
  }
  return profession.skillPoints === undefined || profession.skillPoints >= level;
}

type QuestBlock = "locked" | UnmetNeed | null;

interface QuestWalk {
  questie: QuestieDetails;
  snapshot: Snapshot;
  completed: Set<number>;
  known: Map<number, QuestBlock>;
}

function questNeed(quest: QuestieQuest, snapshot: Snapshot): UnmetNeed | null {
  const skill = quest.requiredSkill;
  if (skill !== null && !hasSkill(snapshot, skill.profession, skill.level)) {
    return { kind: "profession", profession: skill.profession, level: skill.level };
  }
  const reputation = quest.requiredReputation;
  if (reputation !== null && !isTierWithinReach(snapshot, reputation.factionId, reputation.tier)) {
    return { kind: "source-reputation", factionId: reputation.factionId, tier: reputation.tier };
  }
  return null;
}

function worseBlock(first: QuestBlock, second: QuestBlock): QuestBlock {
  if (first === "locked" || second === "locked") {
    return "locked";
  }
  if (first !== null) {
    return first;
  }
  return second;
}

function prerequisiteBlock(walk: QuestWalk, questId: number): QuestBlock {
  if (walk.completed.has(questId)) {
    return null;
  }
  const known = walk.known.get(questId);
  if (known !== undefined) {
    return known;
  }
  walk.known.set(questId, null);
  const block = questBlock(walk, questById(walk.questie, questId));
  walk.known.set(questId, block);
  return block;
}

function leastBlock(first: QuestBlock, second: QuestBlock): QuestBlock {
  if (first === null || second === null) {
    return null;
  }
  if (first !== "locked") {
    return first;
  }
  return second;
}

function anyOfBlock(walk: QuestWalk, questIds: number[]): QuestBlock {
  let block: QuestBlock = "locked";
  for (const questId of questIds) {
    block = leastBlock(block, prerequisiteBlock(walk, questId));
    if (block === null) {
      return null;
    }
  }
  return block;
}

function groupPrerequisiteBlock(walk: QuestWalk, questId: number): QuestBlock {
  if (questId < 0) {
    return prerequisiteBlock(walk, -questId);
  }
  return anyOfBlock(walk, [questId].concat(questById(walk.questie, questId).exclusiveTo));
}

function eitherOrBlock(walk: QuestWalk, questIds: number[]): QuestBlock {
  if (questIds.length === 0) {
    return null;
  }
  return anyOfBlock(walk, questIds);
}

function wayInBlock(walk: QuestWalk, questId: number): QuestBlock {
  const prerequisites = questPrerequisitesOf(walk.questie, questId);
  let block: QuestBlock = null;
  for (const prerequisite of prerequisites.group) {
    block = worseBlock(block, groupPrerequisiteBlock(walk, prerequisite));
  }
  return worseBlock(block, eitherOrBlock(walk, prerequisites.eitherOr));
}

function questBlock(walk: QuestWalk, quest: QuestieQuest): QuestBlock {
  if (isPartnerDone(quest.exclusiveTo, walk.completed) || !questSuitsCharacter(quest, walk.snapshot)) {
    return "locked";
  }
  return worseBlock(wayInBlock(walk, quest.id), questNeed(quest, walk.snapshot));
}

function walkedQuestBlock(quest: QuestieQuest, snapshot: Snapshot, questie: QuestieDetails): QuestBlock {
  const completed = completedQuests(snapshot);
  if (completed.has(quest.id)) {
    return "locked";
  }
  return questBlock({ questie: questie, snapshot: snapshot, completed: completed, known: new Map() }, quest);
}

function openQuestBlock(quest: QuestieQuest, snapshot: Snapshot, questie: QuestieDetails): QuestBlock {
  const entries = entriesFor(questBlockCache, [snapshot, questie]);
  let block = entries.get(quest.id);
  if (block === undefined) {
    block = walkedQuestBlock(quest, snapshot, questie);
    entries.set(quest.id, block);
  }
  return block;
}

export function canTakeQuest(quest: QuestieQuest, snapshot: Snapshot, questie: QuestieDetails): boolean {
  return openQuestBlock(quest, snapshot, questie) === null;
}

export function takeableStepsAfter(questie: QuestieDetails | null, steps: ChainStep[], snapshot: Snapshot, unlocked: Set<number>): ChainStep[] {
  if (questie === null) {
    return [];
  }
  return availableStepsAfter(steps, completedQuests(snapshot), unlocked).filter(function isTakeable(step) {
    return canTakeQuest(step, snapshot, questie);
  });
}

export function takeableSteps(questie: QuestieDetails | null, steps: ChainStep[], snapshot: Snapshot): ChainStep[] {
  return takeableStepsAfter(questie, steps, snapshot, completedQuests(snapshot));
}

function rewardQuests(item: Item, snapshot: Snapshot, questie: QuestieDetails): QuestieQuest[] {
  const quests: QuestieQuest[] = [];
  const detail = questie.items[item.id];
  if (detail) {
    quests.push(...detail.quests);
  }
  for (const source of item.sources || []) {
    if (source.type === "quest" && source.questId !== undefined && questie.quests[source.questId] && (!source.faction || source.faction === snapshot.factionType)) {
      quests.push(questie.quests[source.questId]);
    }
  }
  return quests;
}

export function unmetQuestNeed(item: Item, snapshot: Snapshot, questie: QuestieDetails | null): UnmetNeed | null {
  if (questie === null) {
    return null;
  }
  for (const quest of rewardQuests(item, snapshot, questie)) {
    const block = openQuestBlock(quest, snapshot, questie);
    if (block !== null && block !== "locked") {
      return block;
    }
  }
  return null;
}

export function isQuestieConnected(questie: QuestieDetails | null): boolean {
  return questie !== null && Boolean((questie as { reader?: unknown }).reader);
}

export function characterChainSteps(questie: QuestieDetails | null, questId: number, snapshot: Snapshot): ChainStep[] {
  if (questie === null || !isQuestieConnected(questie)) {
    return [];
  }
  const chain: ChainStep[] = questChain(questie, questId, factionLetterOf(snapshot.factionType));
  return chain.filter(function isForCharacter(step) {
    return questSuitsCharacter(step, snapshot);
  });
}

function isInDungeon(zone: string): boolean {
  return dungeonForArea(zone) !== null;
}

export function isReadyToHandIn(questId: number, snapshot: Snapshot): boolean {
  return (snapshot.questLog || []).some(function isComplete(entry) {
    return entry.questId === questId && entry.complete;
  });
}

function dungeonAreasOf(questie: QuestieDetails, step: ChainStep, snapshot: Snapshot): string[][] {
  if (isReadyToHandIn(step.id, snapshot)) {
    return zonesHandedInInside(questie, step, isInDungeon);
  }
  return zonesLedInto(questie, step, isInDungeon);
}

function isGroupStep(questie: QuestieDetails, step: ChainStep, snapshot: Snapshot): boolean {
  return (isEliteQuest(step.id) && !isReadyToHandIn(step.id, snapshot)) || dungeonAreasOf(questie, step, snapshot).length > 0;
}

function stepsLeft(questie: QuestieDetails | null, questId: number, snapshot: Snapshot): ChainStep[] {
  const completed = completedQuests(snapshot);
  return characterChainSteps(questie, questId, snapshot).filter(function isLeft(step) {
    return !completed.has(step.id) && !isPartnerDone(step.exclusiveTo, completed);
  });
}

export function questPartName(parts: GuideDungeon[], questId: number, questie: QuestieDetails): string {
  if (parts.length < 2) {
    return parts[0].name;
  }
  return questParts(parts, questSpawnSets(questie, questId)).doneIn.name;
}

export function dungeonsLeft(questie: QuestieDetails | null, questId: number, snapshot: Snapshot): string[][] {
  const needed: string[][] = [];
  for (const step of stepsLeft(questie, questId, snapshot)) {
    for (const areas of dungeonAreasOf(questie as QuestieDetails, step, snapshot)) {
      needed.push(areas.map(function dungeonName(area) {
        return questPartName(dungeonPartsForArea(area), step.id, questie as QuestieDetails);
      }));
    }
  }
  return needed;
}

export function needsGroup(questie: QuestieDetails | null, questId: number, snapshot: Snapshot): boolean {
  const isEliteLeft = isEliteQuest(questId) && !isReadyToHandIn(questId, snapshot);
  return isEliteLeft || stepsLeft(questie, questId, snapshot).some(function isGroupStepLeft(step) {
    return isGroupStep(questie as QuestieDetails, step, snapshot);
  });
}

export interface ChainProgress {
  done: number;
  total: number;
}

function stepIdOf(step: ChainStep): number {
  return step.id;
}

function byNumber(first: number, second: number): number {
  return first - second;
}

function eitherOrLists(steps: ChainStep[]): number[][] {
  const chainIds = new Set(steps.map(stepIdOf));
  const lists = new Map<string, number[]>();
  for (const step of steps) {
    const options = step.requiresAny.filter(function isInChain(questId) {
      return chainIds.has(questId);
    });
    if (options.length > 1) {
      lists.set(options.slice().sort(byNumber).join(","), options);
    }
  }
  return Array.from(lists.values());
}

function countChainStep(progress: ChainProgress, isDone: boolean, isClosed: boolean): void {
  if (isDone) {
    progress.done += 1;
    progress.total += 1;
  } else if (!isClosed) {
    progress.total += 1;
  }
}

export function chainProgress(steps: ChainStep[], completed: Set<number>): ChainProgress {
  const stepsById = new Map<number, ChainStep>();
  for (const step of steps) {
    stepsById.set(step.id, step);
  }
  function isDone(questId: number): boolean {
    return completed.has(questId);
  }
  function isClosed(questId: number): boolean {
    const step = stepsById.get(questId) as ChainStep;
    return isPartnerDone(step.exclusiveTo, completed);
  }
  const progress: ChainProgress = { done: 0, total: 0 };
  const inLists = new Set<number>();
  for (const options of eitherOrLists(steps)) {
    for (const questId of options) {
      inLists.add(questId);
    }
    countChainStep(progress, options.some(isDone), options.every(isClosed));
  }
  for (const step of steps) {
    if (!inLists.has(step.id)) {
      countChainStep(progress, isDone(step.id), isClosed(step.id));
    }
  }
  return progress;
}

export function questieQuestsForCharacter(detail: QuestieItemDetail, snapshot: Snapshot, questie: QuestieDetails): QuestieQuest[] {
  const quests: QuestieQuest[] = [];
  for (const quest of detail.quests) {
    if (canTakeQuest(quest, snapshot, questie)) {
      quests.push(quest);
    }
  }
  return quests;
}

export function questPickUpLevel(quest: { questLevel: number; requiredLevel: number }): number {
  if (quest.requiredLevel > 0) {
    return quest.requiredLevel;
  }
  return quest.questLevel;
}

export function questieQuest(questId: number, folder: FolderData): QuestieQuest | null {
  if (folder.questie === null) {
    return null;
  }
  return folder.questie.quests[questId] || null;
}

export function isOtherClassQuest(source: ItemSource, snapshot: Snapshot): boolean {
  return source.zone !== undefined && source.zone in CLASS_BITS && source.zone !== snapshot.className;
}

export function isQuestForCharacter(questId: number, snapshot: Snapshot, folder: FolderData): boolean {
  if (completedQuests(snapshot).has(questId) || isReplacedQuest(questId)) {
    return false;
  }
  if (folder.questie === null) {
    return true;
  }
  const quest = questieQuest(questId, folder);
  if (quest === null) {
    return carriedQuestIds(snapshot).has(questId);
  }
  return canTakeQuest(quest, snapshot, folder.questie);
}

export function isEliteQuest(questId: number): boolean {
  const eliteQuestIds = entriesFor(eliteQuestIndex, [window.FOREVER_ELITE_QUEST_IDS]);
  if (eliteQuestIds.size === 0) {
    for (const eliteQuestId of window.FOREVER_ELITE_QUEST_IDS) {
      eliteQuestIds.set(eliteQuestId, true);
    }
  }
  return eliteQuestIds.has(questId);
}

const carriedQuestIndex = keyedCache<Set<number>>();

function carriedQuestIds(snapshot: Snapshot): Set<number> {
  const entries = entriesFor(carriedQuestIndex, [snapshot.questLog]);
  let carried = entries.get(0);
  if (carried === undefined) {
    carried = new Set((snapshot.questLog || []).map(questIdOfEntry));
    entries.set(0, carried);
  }
  return carried;
}

export function questLogQuests(sources: ItemSource[], snapshot: Snapshot): ItemSource[] {
  const carried = carriedQuestIds(snapshot);
  if (carried.size === 0) {
    return [];
  }
  return sources.filter(function isCarried(source) {
    return source.type === "quest" && source.questId !== undefined && carried.has(source.questId);
  });
}

function questIdOfEntry(entry: QuestLogEntry): number {
  return entry.questId;
}
