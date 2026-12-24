import "./legacy.ts";
import { dungeonForArea, dungeonOfSource, dungeonPartsForArea, dungeonStartLevel, guideZone, partOfCreature, questParts } from "./route.ts";
import type { Character, CraftSource, FolderData, GuideDungeon, Item, ItemScan, ItemSource, QuestItem, QuestLogEntry, QuestieItemDetail, QuestieQuest, RandomSuffix, ReputationRequirement, Snapshot, SourceType, UnmetNeed } from "./types.ts";
import { COPPER_PER_GOLD, discountedVendorPrice, factionLetterOf, isGoldVendor, isListed, isVendorSourceFor, unitCost } from "./prices.ts";
import { INVENTORY_PLACES, canBeMailed, craftingAndPatternItemIds, itemIdsThatCantBeHad, marketCost } from "./crafting-plan.ts";
import type { InventoryCharacter, Recipe, Supply } from "./crafting-plan.ts";
import { auctionLearning, favorLearning, goldLearning, trainerLearning } from "./craft-learning.ts";
import { patternOf, recipeById } from "./profession-recipes.ts";
import type { CraftLearning } from "./craft-learning.ts";
import { knowsRecipe, perkRank, professionOf } from "./state.ts";
import { entriesFor, forgetEntries, keyedCache } from "./keyed-cache.ts";
import { allowsRace, availableStepsAfter, isPartnerDone, questById, questChain, questPrerequisitesOf, questRequiredItems, questSpawnSets, REPUTATION_TIER_NAMES } from "./questie.ts";
import type { ChainStep, QuestieDetails } from "./questie.ts";

const CLASS_BITS: Record<string, number> = { Warrior: 1, Paladin: 2, Hunter: 4, Rogue: 8, Priest: 16, Shaman: 64, Mage: 128, Warlock: 256, Druid: 1024 };
const NEUTRAL_REPUTATION_TIER = 3;
const REPUTATION_TIERS_WITHIN_REACH = 1;
const FARMABLE_DROP_CREATURE_LIMIT = 3;
const QUEST_OR_DROP_TYPES: SourceType[] = ["quest", "drop"];
const ACCESSORY_SLOTS = ["CLOAK", "NECK", "FINGER", "TRINKET"];

interface CharacterSources {
  all: ItemSource[];
  obtainable: ItemSource[];
}

const completedQuestIndex = keyedCache<Set<number>, Snapshot>();
const sourceCache = keyedCache<CharacterSources>();
const itemIndex = keyedCache<Item>();
const eliteQuestIndex = keyedCache<boolean>();
const questBlockCache = keyedCache<QuestBlock>();
const questItemIndex = keyedCache<QuestItem[]>();

export function resetSourceCaches(): void {
  forgetEntries(completedQuestIndex);
  forgetEntries(sourceCache);
  forgetEntries(itemIndex);
  forgetEntries(eliteQuestIndex);
  forgetEntries(questBlockCache);
  forgetEntries(questItemIndex);
  forgetEntries(carriedQuestIndex);
}

export function itemById(itemId: number): Item | null {
  const items = entriesFor(itemIndex, [window.FOREVER_ITEMS]);
  if (items.size === 0) {
    for (const item of window.FOREVER_ITEMS) {
      items.set(item.id, item);
    }
  }
  return items.get(itemId) || null;
}

export function itemName(itemId: number): string {
  const item = itemById(itemId);
  if (item === null) {
    return "item " + itemId;
  }
  return item.name;
}

export function completedQuests(snapshot: Snapshot): Set<number> {
  const entries = entriesFor(completedQuestIndex, [snapshot.completedQuestIds]);
  let questIds = entries.get(snapshot);
  if (questIds === undefined) {
    questIds = new Set(snapshot.completedQuestIds || []);
    entries.set(snapshot, questIds);
  }
  return questIds;
}

function reputationTier(snapshot: Snapshot, factionId: number): number {
  if (snapshot.reputations && snapshot.reputations[factionId] !== undefined) {
    return snapshot.reputations[factionId];
  }
  return NEUTRAL_REPUTATION_TIER;
}

export function gearQuestieQuestIds(): number[] {
  const questIds = new Set<number>();
  for (const item of window.FOREVER_ITEMS) {
    for (const source of item.sources || []) {
      if (source.type === "quest") {
        questIds.add(source.questId as number);
      }
    }
  }
  for (const dungeon of window.FOREVER_DUNGEONS) {
    for (const questId of dungeon.questIds) {
      questIds.add(questId);
    }
  }
  return Array.from(questIds);
}

export function gearQuestieItemIds(): number[] {
  const itemIds = new Set<number>(craftingAndPatternItemIds());
  for (const item of window.FOREVER_ITEMS) {
    itemIds.add(item.id);
    for (const source of item.sources || []) {
      for (const reagent of (source.reagents || []) as { id: number }[]) {
        itemIds.add(reagent.id);
      }
    }
  }
  return Array.from(itemIds);
}

export function itemsInGame(items: Item[], scan: ItemScan | undefined, laterItemIds: number[] | undefined): Item[] {
  const leftOut = new Set(itemIdsThatCantBeHad(scan, laterItemIds));
  return items.filter(function isInGame(item) {
    return !leftOut.has(item.id);
  });
}

function vendorReputation(item: Item, snapshot: Snapshot, folder: FolderData): ReputationRequirement | null {
  const reputations = window.FOREVER_VENDOR_REPUTATIONS;
  const detail = questieDetail(item, folder);
  if (reputations === undefined || reputations.items[item.id] === undefined || detail === null) {
    return null;
  }
  const tier = reputations.items[item.id];
  const letter = factionLetterOf(snapshot.factionType);
  for (const source of detail.sources) {
    const faction = reputations.templates[source.factionTemplate as number];
    if (faction !== undefined && isVendorSourceFor(source, letter)) {
      return { factionId: faction[0], tier: tier, text: "Requires " + faction[1] + " - " + REPUTATION_TIER_NAMES[tier] };
    }
  }
  return null;
}

function itemReputationRequirement(item: Item, snapshot: Snapshot, folder: FolderData): ReputationRequirement | null {
  if (item.reputationRequirement) {
    return { factionId: item.reputationRequirement.factionId, tier: item.reputationRequirement.tier, text: item.reputation };
  }
  return vendorReputation(item, snapshot, folder);
}

export function meetsReputation(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return true;
  }
  return reputationTier(snapshot, requirement.factionId) >= requirement.tier;
}

function isTierWithinReach(snapshot: Snapshot, factionId: number, tier: number): boolean {
  return reputationTier(snapshot, factionId) >= tier - REPUTATION_TIERS_WITHIN_REACH;
}

export function isReputationWithinReach(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return true;
  }
  return isTierWithinReach(snapshot, requirement.factionId, requirement.tier);
}

export function reputationRequirementText(item: Item, snapshot: Snapshot, folder: FolderData): string {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return "";
  }
  const current = REPUTATION_TIER_NAMES[reputationTier(snapshot, requirement.factionId)];
  if (meetsReputation(item, snapshot, folder)) {
    return requirement.text + " (you have it)";
  }
  return requirement.text + " (you're " + current + ")";
}

function questieDetail(item: Item, folder: FolderData): QuestieItemDetail | null {
  if (folder.questie === null) {
    return null;
  }
  return folder.questie.items[item.id] || null;
}

function isForClass(classes: number, snapshot: Snapshot): boolean {
  const classBit = CLASS_BITS[snapshot.className];
  return !classes || !classBit || Boolean(classes & classBit);
}

function questSuitsCharacter(quest: QuestieQuest, snapshot: Snapshot): boolean {
  return (quest.faction === null || quest.faction === snapshot.factionType) && isForClass(quest.classes, snapshot) && allowsRace(quest.races, snapshot.raceId);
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

function unmetQuestNeed(item: Item, snapshot: Snapshot, questie: QuestieDetails | null): UnmetNeed | null {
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

function factionName(factionId: number): string | null {
  const reputations = window.FOREVER_REPUTATIONS || {};
  for (const name of Object.keys(reputations)) {
    if (reputations[name].id === factionId) {
      return name;
    }
  }
  return null;
}

export function reputationNeedText(factionId: number, tier: number, snapshot: Snapshot): string {
  const current = REPUTATION_TIER_NAMES[reputationTier(snapshot, factionId)];
  const name = factionName(factionId);
  if (name === null) {
    return "Requires " + REPUTATION_TIER_NAMES[tier] + " reputation (you're " + current + ")";
  }
  return "Requires " + name + " - " + REPUTATION_TIER_NAMES[tier] + " (you're " + current + ")";
}

export function isQuestieConnected(questie: QuestieDetails | null): boolean {
  return questie !== null && Boolean((questie as { reader?: unknown }).reader);
}

export function characterChainSteps(questie: QuestieDetails | null, questId: number, snapshot: Snapshot): ChainStep[] {
  if (questie === null || !isQuestieConnected(questie)) {
    return [];
  }
  return questChain(questie, questId, factionLetterOf(snapshot.factionType)).filter(function isForCharacter(step) {
    return questSuitsCharacter(step, snapshot);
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

function questieQuestsForCharacter(detail: QuestieItemDetail, snapshot: Snapshot, questie: QuestieDetails): QuestieQuest[] {
  const quests: QuestieQuest[] = [];
  for (const quest of detail.quests) {
    if (canTakeQuest(quest, snapshot, questie)) {
      quests.push(quest);
    }
  }
  return quests;
}

export function itemFaction(item: Item, folder: FolderData): string | null {
  if (item.faction) {
    return item.faction;
  }
  const detail = questieDetail(item, folder);
  if (detail === null || detail.vendorFaction === null) {
    return null;
  }
  for (const source of item.sources || []) {
    if (source.type === "craft" || source.type === "quest") {
      return null;
    }
  }
  if (detail.quests.length > 0) {
    return null;
  }
  for (const source of detail.sources) {
    if (source.type !== "vendor") {
      return null;
    }
  }
  return detail.vendorFaction;
}

export function armorTrainingLevel(className: string, armorType: string): number {
  const proficiencies = window.GAME_RULES.classProficiencies[className];
  if (!proficiencies || !proficiencies.armorFromLevel) {
    return 0;
  }
  return proficiencies.armorFromLevel[armorType] || 0;
}

export function isAccessory(item: Item): boolean {
  return ACCESSORY_SLOTS.indexOf(item.slot) !== -1;
}

export function armorTypeOf(item: Item): string | null {
  if (item.itemClass !== "Armor" || isAccessory(item)) {
    return null;
  }
  return item.itemSubclass;
}

export function itemUsableLevel(item: Item, snapshot: Snapshot, folder: FolderData): number {
  let level = itemRequiredLevel(item, snapshot, folder);
  const armorType = armorTypeOf(item);
  if (armorType !== null) {
    level = Math.max(level, armorTrainingLevel(snapshot.className, armorType));
  }
  return level;
}

export function questPickUpLevel(quest: { questLevel: number; requiredLevel: number }): number {
  if (quest.requiredLevel > 0) {
    return quest.requiredLevel;
  }
  return quest.questLevel;
}

function itemRequiredLevel(item: Item, snapshot: Snapshot, folder: FolderData): number {
  const usableLevel = item.usableLevel || 1;
  if (!item.levelEstimated) {
    return usableLevel;
  }
  const detail = questieDetail(item, folder);
  if (detail === null || folder.questie === null) {
    return usableLevel;
  }
  let lowestQuestLevel = 0;
  for (const quest of questieQuestsForCharacter(detail, snapshot, folder.questie)) {
    const pickUpLevel = questPickUpLevel(quest);
    if (pickUpLevel > 0 && (lowestQuestLevel === 0 || pickUpLevel < lowestQuestLevel)) {
      lowestQuestLevel = pickUpLevel;
    }
  }
  if (lowestQuestLevel > 0) {
    return lowestQuestLevel;
  }
  return usableLevel;
}

export function isLevelEstimated(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  return Boolean(item.levelEstimated) && itemRequiredLevel(item, snapshot, folder) === item.usableLevel && itemUsableLevel(item, snapshot, folder) === item.usableLevel;
}

export function questieQuest(questId: number, folder: FolderData): QuestieQuest | null {
  if (folder.questie === null) {
    return null;
  }
  return folder.questie.quests[questId] || null;
}

function isQuestForCharacter(questId: number, snapshot: Snapshot, folder: FolderData): boolean {
  if (completedQuests(snapshot).has(questId)) {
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

function sourceInputs(snapshot: Snapshot, character: Character, folder: FolderData): unknown[] {
  return [snapshot, folder.questie, folder.tsm, folder.inventory, character, character.displayName, goldLimitInCopper(character), skippedDungeons(character).join("|"), perkRank(snapshot, "Bartering"), window.FOREVER_DUNGEONS, window.FOREVER_ELITE_QUEST_IDS, window.FOREVER_RECIPES, window.FOREVER_RECIPE_LEVELS, window.FOREVER_TRAINING_COSTS, window.FOREVER_FAVOR_ITEMS, window.FOREVER_CRAFTING_ITEMS, window.FOREVER_VENDOR_REPUTATIONS];
}

function characterSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): CharacterSources {
  const entries = entriesFor(sourceCache, sourceInputs(snapshot, character, folder));
  let sources = entries.get(item.id);
  if (sources === undefined) {
    const all = collectSourcesForCharacter(item, snapshot, character, folder);
    sources = { all: all, obtainable: withoutSkippedDungeons(all, character).filter(isObtainableSource) };
    entries.set(item.id, sources);
  }
  return sources;
}

export function sourcesForCharacter(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return characterSources(item, snapshot, character, folder).all;
}

const OWNED_PLACE_NAMES: Record<string, string> = { bags: "bags", bank: "bank", mail: "mailbox" };
const ALT_GEAR_PLACES: ("bags" | "bank")[] = ["bags", "bank"];

function inventoryInScope(snapshot: Snapshot, folder: FolderData) {
  if (folder.inventory === null) {
    return [];
  }
  const characters = folder.inventory.characters;
  return Object.keys(characters).map(function characterOf(name) {
    return characters[name];
  }).filter(function isSameRealmAndFaction(character) {
    return character.ruleset === snapshot.ruleset && character.faction === snapshot.faction;
  });
}

export function suffixesOfBonusIds(item: Item, bonusIds: number[]): RandomSuffix[] {
  return (item.randomSuffixes || []).filter(function isInLink(suffix) {
    return bonusIds.indexOf(suffix.bonusId) !== -1;
  });
}

function ownHolders(snapshot: Snapshot, character: Character, folder: FolderData) {
  const ownName = character.displayName || "";
  return inventoryInScope(snapshot, folder).filter(function isOwn(holder) {
    return holder.name === ownName;
  });
}

interface AltCopies {
  holder: string;
  place: "bags" | "bank";
  copies: number[][];
}

function altUnboundCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): AltCopies[] {
  const ownName = character.displayName || "";
  const found: AltCopies[] = [];
  for (const holder of inventoryInScope(snapshot, folder)) {
    const unbound = holder.unboundGear;
    if (holder.name === ownName || unbound === undefined) {
      continue;
    }
    for (const place of ALT_GEAR_PLACES) {
      const copies = unbound[place][item.id];
      if (copies) {
        found.push({ holder: holder.name, place: place, copies: copies });
      }
    }
  }
  return found;
}

function addSuffixes(suffixes: RandomSuffix[], item: Item, copies: number[][]): void {
  for (const bonusIds of copies) {
    for (const suffix of suffixesOfBonusIds(item, bonusIds)) {
      if (suffixes.indexOf(suffix) === -1) {
        suffixes.push(suffix);
      }
    }
  }
}

export function ownedSuffixes(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): RandomSuffix[] {
  const suffixes: RandomSuffix[] = [];
  if (!item.randomSuffixes) {
    return suffixes;
  }
  for (const holder of ownHolders(snapshot, character, folder)) {
    addSuffixes(suffixes, item, (holder.gearBonusIds || {})[item.id] || []);
  }
  if (suffixes.length === 0) {
    for (const found of altUnboundCopies(item, snapshot, character, folder)) {
      addSuffixes(suffixes, item, found.copies);
    }
  }
  return suffixes;
}

function altGearSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return altUnboundCopies(item, snapshot, character, folder).map(function sourceOf(found): ItemSource {
    return { type: "owned", place: OWNED_PLACE_NAMES[found.place], holder: found.holder };
  });
}

function ownedSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const sources: ItemSource[] = [];
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      if (holder[place][item.id]) {
        sources.push({ type: "owned", place: OWNED_PLACE_NAMES[place] });
      }
    }
  }
  if (sources.length > 0) {
    return sources;
  }
  return altGearSources(item, snapshot, character, folder);
}

function ownedCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number {
  let copies = 0;
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      copies += holder[place][item.id] || 0;
    }
  }
  if (copies > 0) {
    return copies;
  }
  for (const found of altUnboundCopies(item, snapshot, character, folder)) {
    copies += found.copies.length;
  }
  return copies;
}

export function isOnlyCopy(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return !isBuyableOnAuctionHouse(item, character, folder) && obtainableSources(item, snapshot, character, folder).every(isOwnedSource) && ownedCopies(item, snapshot, character, folder) === 1;
}

interface QuestContext {
  questieQuests: Map<number, QuestieQuest>;
  otherFactionQuestIds: Set<number>;
}

function questContext(detail: QuestieItemDetail | null, snapshot: Snapshot, questie: QuestieDetails | null): QuestContext {
  const context: QuestContext = { questieQuests: new Map(), otherFactionQuestIds: new Set() };
  if (detail === null || questie === null) {
    return context;
  }
  for (const quest of questieQuestsForCharacter(detail, snapshot, questie)) {
    context.questieQuests.set(quest.id, quest);
  }
  for (const quest of detail.quests) {
    if (quest.faction !== null && quest.faction !== snapshot.factionType) {
      context.otherFactionQuestIds.add(quest.id);
    }
  }
  return context;
}

function isEliteQuest(questId: number): boolean {
  const eliteQuestIds = entriesFor(eliteQuestIndex, [window.FOREVER_ELITE_QUEST_IDS]);
  if (eliteQuestIds.size === 0) {
    for (const eliteQuestId of window.FOREVER_ELITE_QUEST_IDS) {
      eliteQuestIds.set(eliteQuestId, true);
    }
  }
  return eliteQuestIds.has(questId);
}

function questLevelFields(questId: number, quest: { questLevel: number; requiredLevel: number }, zone: string | undefined): Partial<ItemSource> {
  if (isEliteQuest(questId) && quest.requiredLevel > 0) {
    return { level: quest.requiredLevel, questLevel: quest.questLevel, elite: true };
  }
  if (dungeonForArea(zone) !== null) {
    return { level: questPickUpLevel(quest), questLevel: quest.questLevel };
  }
  return { level: quest.questLevel };
}

function withQuestLevel(source: ItemSource, questId: number, context: QuestContext, folder: FolderData): ItemSource {
  const characterQuest = context.questieQuests.get(questId);
  if (characterQuest !== undefined) {
    return Object.assign({}, source, questLevelFields(questId, characterQuest, source.zone));
  }
  const knownQuest = questieQuest(questId, folder);
  if (!source.level && knownQuest !== null) {
    return Object.assign({}, source, questLevelFields(questId, knownQuest, source.zone));
  }
  if (isEliteQuest(questId)) {
    return Object.assign({}, source, { elite: true });
  }
  return source;
}

function itemDataSources(item: Item, snapshot: Snapshot, character: Character, context: QuestContext, listedQuestIds: Set<number>, folder: FolderData): ItemSource[] {
  const sources: ItemSource[] = [];
  for (const source of item.sources || []) {
    if (source.faction && source.faction !== snapshot.factionType) {
      continue;
    }
    if (isCraftSource(source)) {
      const access = craftAccess(item, source, snapshot, character.displayName || "", folder);
      if (access.learning !== null) {
        sources.push(Object.assign({}, source, { learning: access.learning }));
      }
      continue;
    }
    if (source.type !== "quest" || source.questId === undefined) {
      sources.push(source);
      continue;
    }
    if (context.otherFactionQuestIds.has(source.questId) || !isQuestForCharacter(source.questId, snapshot, folder)) {
      continue;
    }
    listedQuestIds.add(source.questId);
    sources.push(withQuestLevel(source, source.questId, context, folder));
  }
  return sources;
}

function unlistedQuestieQuests(context: QuestContext, listedQuestIds: Set<number>): ItemSource[] {
  const sources: ItemSource[] = [];
  for (const quest of context.questieQuests.values()) {
    if (!listedQuestIds.has(quest.id)) {
      sources.push(Object.assign({ type: "quest", questId: quest.id, quest: quest.name, zone: quest.zone }, questLevelFields(quest.id, quest, quest.zone)));
    }
  }
  return sources;
}

function needsPvpRank(item: Item): boolean {
  return (window.FOREVER_VENDOR_REPUTATIONS?.pvpRanked || []).indexOf(item.id) !== -1;
}

function goldVendorSource(item: Item, vendor: ItemSource, ownLetter: string, snapshot: Snapshot): ItemSource | null {
  if (!item.vendorPrice || !vendor.zone || !isGoldVendor(vendor) || needsPvpRank(item) || String(vendor.friendlyTo).indexOf(ownLetter) === -1) {
    return null;
  }
  return Object.assign({}, vendor, { price: discountedVendorPrice(item.vendorPrice, perkRank(snapshot, "Bartering")) });
}

function questieWorldSources(item: Item, detail: QuestieItemDetail, snapshot: Snapshot): ItemSource[] {
  const sources: ItemSource[] = [];
  const ownLetter = factionLetterOf(snapshot.factionType);
  const worldSources = detail.sources.filter(function canBeTaken(source) {
    return !isDropOfOwnSide(source, ownLetter);
  });
  const dropCreatures = dropCreatureCount(worldSources);
  const isWorldDrop = dropCreatures > FARMABLE_DROP_CREATURE_LIMIT;
  if (isWorldDrop) {
    sources.push({ type: "world-drop", count: dropCreatures });
  }
  for (const source of worldSources) {
    if (isWorldDrop && isDropSource(source)) {
      continue;
    }
    if (source.type !== "vendor") {
      sources.push(source);
      continue;
    }
    const sold = goldVendorSource(item, source, ownLetter, snapshot);
    if (sold !== null) {
      sources.push(sold);
    }
  }
  return sources;
}

function sourcePartName(source: ItemSource, parts: GuideDungeon[], folder: FolderData): string {
  if (source.type === "drop" && typeof source.npcId === "number") {
    return partOfCreature(parts, source.npcId).name;
  }
  if (source.type === "quest" && source.questId !== undefined && folder.questie !== null) {
    return questParts(parts, questSpawnSets(folder.questie, source.questId)).doneIn.name;
  }
  return parts[0].name;
}

function withDungeonPart(source: ItemSource, folder: FolderData): ItemSource {
  if (source.type !== "drop" && source.type !== "quest") {
    return source;
  }
  const parts = dungeonPartsForArea(source.zone);
  if (parts.length < 2) {
    return source;
  }
  return Object.assign({}, source, { dungeon: sourcePartName(source, parts, folder) });
}

function withDungeonParts(sources: ItemSource[], folder: FolderData): ItemSource[] {
  return sources.map(function partOfSource(source) {
    return withDungeonPart(source, folder);
  });
}

function isInOtherSidesDungeon(source: ItemSource, snapshot: Snapshot): boolean {
  const dungeon = dungeonOfSource(source);
  return dungeon !== null && dungeon.faction !== undefined && dungeon.faction !== snapshot.factionType.toLowerCase();
}

function collectSourcesForCharacter(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const detail = questieDetail(item, folder);
  const context = questContext(detail, snapshot, folder.questie);
  const listedQuestIds = new Set<number>();
  let sources = ownedSources(item, snapshot, character, folder).concat(itemDataSources(item, snapshot, character, context, listedQuestIds, folder));
  if (detail !== null) {
    sources = sources.concat(unlistedQuestieQuests(context, listedQuestIds), questieWorldSources(item, detail, snapshot));
  }
  return withDungeonParts(sources, folder).filter(function isOpenToSide(source) {
    return !isInOtherSidesDungeon(source, snapshot);
  });
}

export function isDropOfOwnSide(source: ItemSource, ownLetter: string): boolean {
  return source.type === "drop" && source.friendlyTo === ownLetter;
}

function isDropSource(source: ItemSource): boolean {
  return source.type === "drop" || source.type === "more-drops" || source.type === "world-drop";
}

function dropCreatureCount(sources: ItemSource[]): number {
  let count = 0;
  for (const source of sources) {
    if (source.type === "drop") {
      count += 1;
    }
    if (source.type === "more-drops" || source.type === "world-drop") {
      count += source.count || 0;
    }
  }
  return count;
}

function isObtainableSource(source: ItemSource): boolean {
  return source.type !== "world-drop" && source.type !== "object";
}

function gettableSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return sourcesForCharacter(item, snapshot, character, folder).filter(isObtainableSource);
}

export function itemDungeons(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Set<string> {
  const names = new Set<string>();
  for (const source of gettableSources(item, snapshot, character, folder)) {
    if (source.type !== "drop" && source.type !== "quest") {
      continue;
    }
    const dungeon = dungeonOfSource(source);
    if (dungeon !== null) {
      names.add(dungeon.name);
    }
  }
  return names;
}

function skippedDungeons(character: Character): string[] {
  return character.skippedDungeons || [];
}

function isFromSkippedDungeon(source: ItemSource, character: Character): boolean {
  const dungeon = dungeonOfSource(source);
  return dungeon !== null && skippedDungeons(character).indexOf(dungeon.name) !== -1;
}

function withoutSkippedDungeons(sources: ItemSource[], character: Character): ItemSource[] {
  return sources.filter(function isNotSkipped(source) {
    return !isFromSkippedDungeon(source, character);
  });
}

export function unskippedSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return withoutSkippedDungeons(sourcesForCharacter(item, snapshot, character, folder), character);
}

export function isOwnedSource(source: ItemSource): boolean {
  return source.type === "owned";
}

export function skippableDungeons(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): string[] {
  if (sourcesForCharacter(item, snapshot, character, folder).some(isOwnedSource)) {
    return [];
  }
  const skipped = skippedDungeons(character);
  return Array.from(itemDungeons(item, snapshot, character, folder)).filter(function isNotSkipped(dungeonName) {
    return skipped.indexOf(dungeonName) === -1;
  });
}

export function obtainableSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return characterSources(item, snapshot, character, folder).obtainable;
}

export function isQuestOrDrop(source: ItemSource): boolean {
  return QUEST_OR_DROP_TYPES.indexOf(source.type) !== -1;
}

export function questsThenDrops(sources: ItemSource[]): ItemSource[] {
  const ordered: ItemSource[] = [];
  for (const type of QUEST_OR_DROP_TYPES) {
    for (const source of sources) {
      if (source.type === type) {
        ordered.push(source);
      }
    }
  }
  return ordered;
}

function skippedDungeonOf(source: ItemSource): string {
  const dungeon = dungeonOfSource(source);
  if (dungeon === null) {
    return "";
  }
  return dungeon.name;
}

export function onlySkippedDungeons(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): string[] {
  if (isBuyableOnAuctionHouse(item, character, folder) || obtainableSources(item, snapshot, character, folder).length > 0) {
    return [];
  }
  return Array.from(new Set(gettableSources(item, snapshot, character, folder).map(skippedDungeonOf)));
}

function goldLimitInCopper(character: Character): number | null {
  if (character.maxGoldPerUpgrade === undefined || character.maxGoldPerUpgrade === null) {
    return null;
  }
  return character.maxGoldPerUpgrade * COPPER_PER_GOLD;
}

export function isWithinGoldLimit(price: number | null | undefined, character: Character): boolean {
  const limit = goldLimitInCopper(character);
  if (limit === null || price === null || price === undefined) {
    return true;
  }
  return price <= limit;
}

const BOUND_WHEN_GOT = ["ON_ACQUIRE", "QUEST"];

function isBoundWhenGot(item: Item): boolean {
  return BOUND_WHEN_GOT.indexOf(item.binding || "") !== -1;
}

function canBeOnAuctionHouse(item: Item): boolean {
  return !item.suffix && !isBoundWhenGot(item);
}

function canCraftForSelf(item: Item, source: CraftSource, snapshot: Snapshot): boolean {
  return !isBoundWhenGot(item) || professionOf(snapshot, source.profession) !== null;
}

const KNOWN_CRAFT: CraftLearning = { way: "known", price: 0 };

interface CraftAccess {
  learning: CraftLearning | null;
  need: UnmetNeed | null;
}

function knowsCraft(item: Item, source: CraftSource, snapshot: Snapshot, holders: InventoryCharacter[]): boolean {
  if (knowsRecipe(snapshot, source.profession, source.recipeId)) {
    return true;
  }
  if (isBoundWhenGot(item)) {
    return false;
  }
  return holders.some(function holderKnows(holder) {
    return knowsRecipe(holder, source.profession, source.recipeId);
  });
}

function holdsItem(holder: InventoryCharacter, itemId: number): boolean {
  return INVENTORY_PLACES.some(function holdsThere(place) {
    return Boolean(holder[place][itemId]);
  });
}

function heldLearning(item: Item, patternId: number, ownName: string, holders: InventoryCharacter[], folder: FolderData): CraftLearning | null {
  const held = holders.some(function holdsIt(holder) {
    return (canBeMailed(patternId, holder.name, ownName) || !isBoundWhenGot(item)) && holdsItem(holder, patternId);
  });
  if (!held) {
    return null;
  }
  return { way: "held", price: unitCost(folder.tsm, patternId) || 0 };
}

function patternQuests(item: Item, detail: QuestieItemDetail, snapshot: Snapshot, questie: QuestieDetails): QuestieQuest[] {
  if (isBoundWhenGot(item)) {
    return questieQuestsForCharacter(detail, snapshot, questie);
  }
  return detail.quests.filter(function isOwnSide(quest) {
    return quest.faction === null || quest.faction === snapshot.factionType;
  });
}

function questLearning(item: Item, patternId: number, snapshot: Snapshot, folder: FolderData): CraftLearning | null {
  if (folder.questie === null || !folder.questie.items[patternId]) {
    return null;
  }
  const quests = patternQuests(item, folder.questie.items[patternId], snapshot, folder.questie);
  if (quests.length === 0) {
    return null;
  }
  return { way: "quest", price: 0, quest: quests[0].name };
}

function learningWays(item: Item, recipe: Recipe, snapshot: Snapshot, ownName: string, holders: InventoryCharacter[], folder: FolderData): (CraftLearning | null)[] {
  const patternId = patternOf(recipe);
  if (patternId === null) {
    return [trainerLearning(recipe)];
  }
  const supply = materialSupply(snapshot, folder);
  return [heldLearning(item, patternId, ownName, holders, folder), goldLearning(patternId, supply), auctionLearning(patternId, supply), favorLearning(patternId, snapshot.factionType), questLearning(item, patternId, snapshot, folder)];
}

function isLearningWithinReach(learning: CraftLearning, snapshot: Snapshot): boolean {
  return learning.reputation === undefined || isTierWithinReach(snapshot, learning.reputation.factionId, learning.reputation.tier);
}

function firstReachable(ways: (CraftLearning | null)[], snapshot: Snapshot, patternId: number | null): CraftAccess {
  let need: UnmetNeed | null = null;
  for (const learning of ways) {
    if (learning === null) {
      continue;
    }
    if (isLearningWithinReach(learning, snapshot)) {
      return { learning: learning, need: null };
    }
    if (need === null && learning.reputation !== undefined) {
      need = { kind: "source-reputation", factionId: learning.reputation.factionId, tier: learning.reputation.tier };
    }
  }
  if (need === null && patternId !== null) {
    need = { kind: "pattern", itemId: patternId };
  }
  return { learning: null, need: need };
}

function craftAccess(item: Item, source: CraftSource, snapshot: Snapshot, ownName: string, folder: FolderData): CraftAccess {
  if (!canCraftForSelf(item, source, snapshot)) {
    return { learning: null, need: { kind: "profession", profession: source.profession, level: 0 } };
  }
  const holders = inventoryInScope(snapshot, folder);
  if (knowsCraft(item, source, snapshot, holders)) {
    return { learning: KNOWN_CRAFT, need: null };
  }
  const recipe = recipeById(source.profession, source.recipeId);
  if (recipe === null) {
    return { learning: null, need: null };
  }
  return firstReachable(learningWays(item, recipe, snapshot, ownName, holders, folder), snapshot, patternOf(recipe));
}

export function unmetLearningReputation(source: CraftSource, snapshot: Snapshot): ReputationRequirement | null {
  const learning = source.learning;
  if (learning === undefined || learning.reputation === undefined || reputationTier(snapshot, learning.reputation.factionId) >= learning.reputation.tier) {
    return null;
  }
  return learning.reputation;
}

export function unmetNeed(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): UnmetNeed | null {
  for (const source of item.sources || []) {
    if (!isCraftSource(source)) {
      continue;
    }
    const need = craftAccess(item, source, snapshot, character.displayName || "", folder).need;
    if (need !== null) {
      return need;
    }
  }
  return unmetQuestNeed(item, snapshot, folder.questie);
}

export function isBuyableOnAuctionHouse(item: Item, character: Character, folder: FolderData): boolean {
  return canBeOnAuctionHouse(item) && isListed(folder.tsm, item.id) && isWithinGoldLimit(unitCost(folder.tsm, item.id), character);
}

export function hasNoSourceLeft(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return !canBeOnAuctionHouse(item) && obtainableSources(item, snapshot, character, folder).length === 0;
}

function isCraftSource(source: ItemSource): source is CraftSource {
  return source.type === "craft";
}

function questItemsOf(questId: number, folder: FolderData): QuestItem[] {
  if (!isQuestieConnected(folder.questie)) {
    return [];
  }
  const questie = folder.questie as QuestieDetails;
  const entries = entriesFor(questItemIndex, [questie]);
  let items = entries.get(questId);
  if (items === undefined) {
    items = questRequiredItems(questie, questId);
    entries.set(questId, items);
  }
  return items;
}

function questMaterialsCost(source: ItemSource, snapshot: Snapshot, folder: FolderData): number {
  if (source.questId === undefined) {
    return 0;
  }
  const supply = materialSupply(snapshot, folder);
  let total = 0;
  for (const required of questItemsOf(source.questId, folder)) {
    const price = marketCost(required.itemId, supply);
    if (price !== null) {
      total += price * required.count;
    }
  }
  return total;
}

function isQuestSource(source: ItemSource): boolean {
  return source.type === "quest";
}

function cheapestSourceCost(sources: ItemSource[], snapshot: Snapshot, folder: FolderData, cheapest: number | null): number | null {
  for (const source of sources) {
    const cost = sourceCost(source, snapshot, folder);
    if (cost !== null && (cheapest === null || cost < cheapest)) {
      cheapest = cost;
    }
  }
  return cheapest;
}

export function questMaterialsPrice(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  const cheapest = cheapestSourceCost(obtainableSources(item, snapshot, character, folder).filter(isQuestSource), snapshot, folder, null);
  if (cheapest === null || cheapest === 0) {
    return null;
  }
  return cheapest;
}

export function isFreeSource(source: ItemSource, snapshot: Snapshot, folder: FolderData): boolean {
  if (source.type === "quest") {
    return sourceCost(source, snapshot, folder) === 0;
  }
  return source.type === "drop";
}

export function sourceCost(source: ItemSource, snapshot: Snapshot, folder: FolderData): number | null {
  if (source.type === "quest") {
    return questMaterialsCost(source, snapshot, folder);
  }
  if (source.type === "vendor") {
    return source.price as number;
  }
  if (isCraftSource(source)) {
    const cost = averageMaterialCost(source, snapshot, folder);
    if (cost.missing > 0) {
      return null;
    }
    return cost.total + learningPrice(source);
  }
  return 0;
}

export function learningPrice(source: CraftSource): number {
  if (source.learning === undefined) {
    return 0;
  }
  return source.learning.price;
}

export function cheapestCost(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  let cheapest: number | null = null;
  if (!item.suffix && isListed(folder.tsm, item.id)) {
    cheapest = unitCost(folder.tsm, item.id);
  }
  return cheapestSourceCost(obtainableSources(item, snapshot, character, folder), snapshot, folder, cheapest);
}

export function isGroupQuest(source: ItemSource): boolean {
  if (source.elite === true || dungeonOfSource(source) !== null) {
    return true;
  }
  return source.questId !== undefined && isEliteQuest(source.questId);
}

export function isEasySource(source: ItemSource, snapshot: Snapshot, character: Character): boolean {
  if (source.type === "owned") {
    return true;
  }
  if (source.type === "vendor") {
    return isWithinGoldLimit(source.price, character);
  }
  if (isCraftSource(source)) {
    return knowsRecipe(snapshot, source.profession, source.recipeId);
  }
  return false;
}

export function dungeonEntryLevel(source: ItemSource): number {
  const dungeon = dungeonOfSource(source);
  if (dungeon === null) {
    return 0;
  }
  return dungeonStartLevel(dungeon);
}

function questOrDropLevel(source: ItemSource, usableLevel: number): number {
  if (source.type === "quest" && source.level) {
    return source.level;
  }
  const zone = guideZone(source.zone);
  if (zone !== null) {
    return Math.max(usableLevel, zone.minLevel);
  }
  return usableLevel;
}

function sourceLevel(source: ItemSource, usableLevel: number): number {
  if (!isQuestOrDrop(source)) {
    return usableLevel;
  }
  return Math.max(questOrDropLevel(source, usableLevel), dungeonEntryLevel(source));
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

export function earliestSourceLevel(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number {
  const usableLevel = itemUsableLevel(item, snapshot, folder);
  const sources = obtainableSources(item, snapshot, character, folder);
  if (isBuyableOnAuctionHouse(item, character, folder) || questLogQuests(sources, snapshot).length > 0) {
    return usableLevel;
  }
  let earliest: number | null = null;
  for (const source of sources) {
    const level = sourceLevel(source, usableLevel);
    if (earliest === null || level < earliest) {
      earliest = level;
    }
  }
  if (earliest === null) {
    return usableLevel;
  }
  return earliest;
}

export function hasKnownSource(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return obtainableSources(item, snapshot, character, folder).length > 0 || isBuyableOnAuctionHouse(item, character, folder);
}

export function hasOwnProfessionCraft(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  for (const source of sourcesForCharacter(item, snapshot, character, folder)) {
    if (isCraftSource(source) && professionOf(snapshot, source.profession) !== null) {
      return true;
    }
  }
  return false;
}

export function firstCraftSource(sources: ItemSource[]): CraftSource | null {
  for (const source of sources) {
    if (isCraftSource(source)) {
      return source;
    }
  }
  return null;
}

export function equippedItemIds(snapshot: Snapshot): Set<number> {
  const itemIds = new Set<number>();
  for (const equipped of Object.values(snapshot.equipment)) {
    if (equipped !== undefined) {
      itemIds.add(equipped.id);
    }
  }
  return itemIds;
}

function materialSupply(snapshot: Snapshot, folder: FolderData): Supply {
  return { tsm: folder.tsm, questie: folder.questie, factionLetter: factionLetterOf(snapshot.factionType), barteringRank: perkRank(snapshot, "Bartering"), stock: [], disenchant: null, hasEnchanter: false, usesCooldowns: false };
}

export function averageMaterialCost(source: CraftSource, snapshot: Snapshot, folder: FolderData): { total: number; missing: number } {
  let total = 0;
  let missing = 0;
  const supply = materialSupply(snapshot, folder);
  for (const reagent of source.reagents) {
    const price = marketCost(reagent.id, supply);
    if (price === null) {
      missing += 1;
    } else {
      total += price * reagent.quantity;
    }
  }
  return { total: total, missing: missing };
}
