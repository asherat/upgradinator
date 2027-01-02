import "./legacy.ts";
import { craftAccess, isBoundWhenGot, isCraftSource } from "./craft-access.ts";
import { questieDetail } from "./item-catalog.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import { ownedCopies, ownedSources } from "./owned-gear.ts";
import { COPPER_PER_GOLD, discountedVendorPrice, factionLetterOf, isGoldVendor, isListed, unitCost } from "./prices.ts";
import { dungeonStepsLeft, isEliteQuest, isOtherClassQuest, isQuestForCharacter, isReadyToHandIn, needsGroup, questieQuest, questieQuestsForCharacter, questLogQuests, questPickUpLevel, unmetQuestNeed } from "./quest-access.ts";
import type { DungeonStep } from "./quest-access.ts";
import { questSpawnSets } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { dungeonForArea, dungeonOfSource, dungeonPartsForArea, dungeonStartLevel, guideZone, partOfCreature, questParts } from "./route.ts";
import { knowsRecipe, perkRank, professionOf } from "./state.ts";
import type { Character, FolderData, GuideDungeon, Item, ItemSource, QuestieItemDetail, QuestieQuest, Snapshot, SourceType, UnmetNeed } from "./types.ts";

const FARMABLE_DROP_CREATURE_LIMIT = 3;
const QUEST_OR_DROP_TYPES: SourceType[] = ["quest", "drop"];

interface CharacterSources {
  all: ItemSource[];
  obtainable: ItemSource[];
}

const sourceCache = keyedCache<CharacterSources>();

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

function sourceInputs(snapshot: Snapshot, character: Character, folder: FolderData): unknown[] {
  return [snapshot, folder.questie, folder.tsm, folder.inventory, character, character.displayName, goldLimitInCopper(character), skippedDungeons(character).join("|"), perkRank(snapshot, "Bartering"), window.FOREVER_DUNGEONS, window.FOREVER_ELITE_QUEST_IDS, window.FOREVER_RECIPES, window.FOREVER_RECIPE_LEVELS, window.FOREVER_TRAINING_COSTS, window.FOREVER_FAVOR_ITEMS, window.FOREVER_CRAFTING_ITEMS, window.FOREVER_VENDOR_REPUTATIONS];
}

function characterSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): CharacterSources {
  const entries = entriesFor(sourceCache, sourceInputs(snapshot, character, folder));
  let sources = entries.get(item.id);
  if (sources === undefined) {
    const all = collectSourcesForCharacter(item, snapshot, character, folder);
    sources = { all: all, obtainable: withoutSkippedDungeons(all, snapshot, character, folder).filter(isObtainableSource) };
    entries.set(item.id, sources);
  }
  return sources;
}

export function sourcesForCharacter(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return characterSources(item, snapshot, character, folder).all;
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

function withQuestZone(source: ItemSource, questId: number, folder: FolderData): ItemSource {
  const knownQuest = questieQuest(questId, folder);
  if (source.zone || knownQuest === null || !knownQuest.zone) {
    return source;
  }
  return Object.assign({}, source, { zone: knownQuest.zone });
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
    if (isOtherClassQuest(source, snapshot)) {
      listedQuestIds.add(source.questId);
      continue;
    }
    if (context.otherFactionQuestIds.has(source.questId) || !isQuestForCharacter(source.questId, snapshot, folder)) {
      continue;
    }
    listedQuestIds.add(source.questId);
    sources.push(withQuestLevel(withQuestZone(source, source.questId, folder), source.questId, context, folder));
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

function dungeonOfArea(area: string, questId: number, questie: QuestieDetails): string {
  const parts = dungeonPartsForArea(area);
  if (parts.length < 2) {
    return parts[0].name;
  }
  return questParts(parts, questSpawnSets(questie, questId)).doneIn.name;
}

function dungeonChoicesOf(step: DungeonStep, questie: QuestieDetails): string[][] {
  return step.areas.map(function dungeonsForOne(areas) {
    return areas.map(function dungeonName(area) {
      return dungeonOfArea(area, step.questId, questie);
    });
  });
}

function chainDungeons(source: ItemSource, snapshot: Snapshot, folder: FolderData): string[][] {
  const questie = folder.questie;
  if (source.type !== "quest" || source.questId === undefined || questie === null) {
    return [];
  }
  return dungeonStepsLeft(questie, source.questId, snapshot).flatMap(function choicesOfStep(step) {
    return dungeonChoicesOf(step, questie);
  });
}

function dungeonsNeededFor(source: ItemSource, snapshot: Snapshot, folder: FolderData): string[][] {
  const dungeon = dungeonOfSource(source);
  if (dungeon === null) {
    return chainDungeons(source, snapshot, folder);
  }
  return [[dungeon.name]].concat(chainDungeons(source, snapshot, folder));
}

function skippedNeeds(source: ItemSource, skipped: string[], snapshot: Snapshot, folder: FolderData): string[] {
  const blocking: string[] = [];
  for (const choices of dungeonsNeededFor(source, snapshot, folder)) {
    const left = choices.filter(function isNotSkipped(dungeonName) {
      return skipped.indexOf(dungeonName) === -1;
    });
    if (left.length === 0) {
      blocking.push(...choices);
    }
  }
  return blocking;
}

export function dungeonsNeeded(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Set<string> {
  return new Set(gettableSources(item, snapshot, character, folder).filter(isQuestOrDrop).flatMap(function neededFor(source) {
    return dungeonsNeededFor(source, snapshot, folder).flat();
  }));
}

function withoutSkippedDungeons(sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const skipped = skippedDungeons(character);
  if (skipped.length === 0) {
    return sources;
  }
  return sources.filter(function isNotSkipped(source) {
    return skippedNeeds(source, skipped, snapshot, folder).length === 0;
  });
}

export function unskippedSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return withoutSkippedDungeons(sourcesForCharacter(item, snapshot, character, folder), snapshot, character, folder);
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

export function onlySkippedDungeons(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): string[] {
  if (isBuyableOnAuctionHouse(item, character, folder) || obtainableSources(item, snapshot, character, folder).length > 0) {
    return [];
  }
  const skipped = skippedDungeons(character);
  return Array.from(new Set(gettableSources(item, snapshot, character, folder).flatMap(function needsOf(source) {
    return skippedNeeds(source, skipped, snapshot, folder);
  })));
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

function canBeOnAuctionHouse(item: Item): boolean {
  return !item.suffix && !isBoundWhenGot(item);
}

export function withAnySuffix(item: Item): Item {
  if (!item.suffix) {
    return item;
  }
  return Object.assign({}, item, { suffix: undefined });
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

export function isOnAuctionHouse(item: Item, folder: FolderData): boolean {
  return canBeOnAuctionHouse(item) && isListed(folder.tsm, item.id);
}

export function isBuyableOnAuctionHouse(item: Item, character: Character, folder: FolderData): boolean {
  return isOnAuctionHouse(item, folder) && isWithinGoldLimit(unitCost(folder.tsm, item.id), character);
}

export function hasNoSourceLeft(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return !canBeOnAuctionHouse(item) && obtainableSources(item, snapshot, character, folder).length === 0;
}

export function isGroupQuest(source: ItemSource, snapshot: Snapshot, folder: FolderData): boolean {
  const isReady = source.questId !== undefined && isReadyToHandIn(source.questId, snapshot);
  if (!isReady && (source.elite === true || dungeonOfSource(source) !== null)) {
    return true;
  }
  return source.questId !== undefined && needsGroup(folder.questie, source.questId, snapshot);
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

export function equippedItemIds(snapshot: Snapshot): Set<number> {
  const itemIds = new Set<number>();
  for (const equipped of Object.values(snapshot.equipment)) {
    if (equipped !== undefined) {
      itemIds.add(equipped.id);
    }
  }
  return itemIds;
}
