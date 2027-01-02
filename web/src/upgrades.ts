import "./legacy.ts";
import { activeRouteLegs, defaultLegEnd, dungeonByName, earliestStart, isRouteActive, legsForSource, LEVELS_PAST_LEG_END, MAX_CHARACTER_LEVEL, pathSuggestions, routeEndLevel } from "./route.ts";
import { activeSpec, bestOwnedVariant, canUseItem, characterSpecs, characterWeights, exactSlotGain, gainOverBaseline, gainsInEverySlot, hasSlotShare, isClosedOffHand, isTwoHanded, isWeaponPairPart, isWeaponSlot, NO_WEAPON_PARTNERS, partnerGainOf, shareBaseline, isWorthwhileGain, isWorthwhileOnPath, itemScore, levelsInDungeons, lowestCountedShare, oneDecimal, slotBaseline, slotDefinitionByKey, slotItemTypes, slotsForItem, suitsSpec, wearsTwoHander, weightsForSpec } from "./scoring.ts";
import type { SlotGain, WeaponPartners } from "./scoring.ts";
import { isLimitWorn, isWornOnce, pairKeyOf } from "./item-limits.ts";
import { CREATURE_RANK } from "./questie.ts";
import { itemById } from "./item-catalog.ts";
import { itemUsableLevel, usableLevelIn } from "./item-levels.ts";
import { ownedItems } from "./enchants.ts";
import { questLogQuests } from "./quest-access.ts";
import { isReputationWithinReach, meetsReputation } from "./reputations.ts";
import { cheapestCost, isFreeSource, sourceCost } from "./source-costs.ts";
import { dungeonEntryLevel, dungeonsNeeded, earliestSourceLevel, equippedItemIds, hasKnownSource, hasNoSourceLeft, hasOwnProfessionCraft, isOnlyCopy, isOwnedSource, isBuyableOnAuctionHouse, isEasySource, isGroupQuest, isQuestOrDrop, isWithinGoldLimit, obtainableSources, onlySkippedDungeons, sourcesForCharacter, unmetNeed, withAnySuffix } from "./sources.ts";
import type { BlockList, Candidate, Character, FolderData, GuideZone, Item, ItemSource, PairedUpgradeOptions, RouteLeg, SlotDefinition, Snapshot, SourceType, UnmetNeed, UpgradeOptions, Weights } from "./types.ts";

type QuickerPass = "easy-now" | "easy-soon" | "own-profession" | "usable-now";

const QUICKER_PASSES: QuickerPass[] = ["easy-now", "easy-soon", "own-profession", "usable-now"];
const ANYWHERE_TYPES: SourceType[] = ["vendor", "craft", "owned"];
const RARE_CREATURE_RANKS = [CREATURE_RANK.rareElite, CREATURE_RANK.rare];

export type ReachProblem = { kind: "reputation" } | { kind: "skipped"; dungeons: string[] } | UnmetNeed | { kind: "no-source" } | { kind: "off-path" } | { kind: "not-dungeon" };

export type Rejection = "other-slot" | "off-hand-behind-two-hander" | "worn" | "limit-worn" | "hidden" | "unusable" | "unsuited" | "reputation" | "small-gain" | "no-source" | "gold-limit" | "off-path" | "beyond-look-ahead";

export interface SlotRanking {
  optionsBySlot: Record<string, UpgradeOptions>;
  allOptions: (UpgradeOptions | PairedUpgradeOptions)[];
}

interface Availability {
  level: number;
  leg: RouteLeg | null;
  inQuestLog?: boolean;
}

export interface PathSource {
  level: number;
  leg: RouteLeg;
  source: ItemSource;
}

interface PathContext {
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  routeActive: boolean;
  pathLegs: RouteLeg[];
  countsLeg: (leg: RouteLeg) => boolean;
}

interface SpecScale {
  specKey: string;
  weights: Weights;
}

interface SpecPartners {
  scale: SpecScale;
  partners: WeaponPartners | null;
}

interface WeaponCandidates {
  partners: WeaponPartners;
  main: Candidate[];
  off: Candidate[];
}

function compareCandidates(first: Candidate, second: Candidate): number {
  return second.gain - first.gain;
}

export function countsOnlyPathSources(character: Character): boolean {
  return isRouteActive(character) || levelsInDungeons(character);
}

function pathContextWithLegs(snapshot: Snapshot, character: Character, folder: FolderData, routeActive: boolean, pathLegs: RouteLeg[]): PathContext {
  return { snapshot: snapshot, character: character, folder: folder, routeActive: routeActive, pathLegs: pathLegs, countsLeg: countedLegs(character, pathLegs) };
}

function pathContext(snapshot: Snapshot, character: Character, folder: FolderData): PathContext {
  return pathContextWithLegs(snapshot, character, folder, isRouteActive(character), activeRouteLegs(character, snapshot));
}

function isAnywhereSource(source: ItemSource, context: PathContext): boolean {
  return ANYWHERE_TYPES.indexOf(source.type) !== -1 && isWithinGoldLimit(sourceCost(source, context.snapshot, context.folder), context.character);
}

function availabilityOnPath(item: Item, context: PathContext): Availability | null {
  const sources = obtainableSources(item, context.snapshot, context.character, context.folder);
  const usableLevel = itemUsableLevel(item, context.snapshot, context.folder);
  const onPath = bestSourceOnPath(sources.filter(isQuestOrDrop), usableLevel, context.pathLegs, context.countsLeg);
  const carried = questLogQuests(sources, context.snapshot).length > 0;
  const countsAnywhere = sources.some(function countsOffPath(source) {
    return isAnywhereSource(source, context);
  });
  if (carried || countsAnywhere || !sources.some(isQuestOrDrop) || isBuyableOnAuctionHouse(item, context.character, context.folder)) {
    return withQuestLog({ level: usableLevel, leg: legOf(onPath) }, carried && onPath === null);
  }
  const classQuestLevel = ownClassQuestLevel(sources, usableLevel, context);
  if (onPath === null) {
    if (classQuestLevel === null) {
      return null;
    }
    return { level: classQuestLevel, leg: null };
  }
  if (classQuestLevel !== null && classQuestLevel < onPath.level) {
    return { level: classQuestLevel, leg: onPath.leg };
  }
  return { level: onPath.level, leg: onPath.leg };
}

function withQuestLog(availability: Availability, carried: boolean): Availability {
  if (carried) {
    availability.inQuestLog = true;
  }
  return availability;
}

export function ownClassQuests(sources: ItemSource[], snapshot: Snapshot, character: Character): ItemSource[] {
  if (levelsInDungeons(character)) {
    return [];
  }
  return sources.filter(function isOwnClassQuest(source) {
    return source.type === "quest" && source.zone === snapshot.className;
  });
}

function ownClassQuestLevel(sources: ItemSource[], usableLevel: number, context: PathContext): number | null {
  let earliest: number | null = null;
  for (const source of ownClassQuests(sources, context.snapshot, context.character)) {
    const level = Math.max(usableLevel, source.level || 0);
    if (earliest === null || level < earliest) {
      earliest = level;
    }
  }
  return earliest;
}

function legOf(onPath: PathSource | null): RouteLeg | null {
  if (onPath === null) {
    return null;
  }
  return onPath.leg;
}

function isBetterSourceOnPath(level: number, leg: RouteLeg, best: PathSource): boolean {
  if (Boolean(leg.anywhere) !== Boolean(best.leg.anywhere)) {
    return !leg.anywhere;
  }
  return level < best.level;
}

function bestSourceOnPath(sources: ItemSource[], usableLevel: number, pathLegs: RouteLeg[], countsLeg: (leg: RouteLeg) => boolean): PathSource | null {
  let best: PathSource | null = null;
  for (const source of sources) {
    if (!source.zone) {
      continue;
    }
    for (const leg of legsForSource(pathLegs, source).filter(countsLeg)) {
      const level = Math.max(usableLevel, leg.fromLevel, source.level || 0, dungeonEntryLevel(source));
      if (level > leg.toLevel + LEVELS_PAST_LEG_END) {
        continue;
      }
      if (best === null || isBetterSourceOnPath(level, leg, best)) {
        best = { level: level, leg: leg, source: source };
      }
    }
  }
  return best;
}

function pathSourceOf(item: Item, context: PathContext, countsLeg: (leg: RouteLeg) => boolean, countsSource: (source: ItemSource, context: PathContext) => boolean): PathSource | null {
  const sources = obtainableSources(item, context.snapshot, context.character, context.folder).filter(function isCountedSource(source) {
    return countsSource(source, context);
  });
  return bestSourceOnPath(sources, itemUsableLevel(item, context.snapshot, context.folder), context.pathLegs, countsLeg);
}

export function routeAvailability(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Availability | null {
  return availabilityOnPath(item, pathContext(snapshot, character, folder));
}

function countedSourceOnPath(item: Item, snapshot: Snapshot, character: Character, folder: FolderData, countsSource: (source: ItemSource, context: PathContext) => boolean): PathSource | null {
  if (!countsOnlyPathSources(character)) {
    return null;
  }
  const context = pathContext(snapshot, character, folder);
  return pathSourceOf(item, context, context.countsLeg, countsSource);
}

export function freeSourceOnPath(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): PathSource | null {
  return countedSourceOnPath(item, snapshot, character, folder, isFreeInContext);
}

export function sourceOnPath(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): PathSource | null {
  return countedSourceOnPath(item, snapshot, character, folder, isQuestOrDrop);
}

function isFreeInContext(source: ItemSource, context: PathContext): boolean {
  return isFreeSource(source, context.snapshot, context.folder);
}

function isRareDrop(source: ItemSource): boolean {
  return source.type === "drop" && RARE_CREATURE_RANKS.indexOf(Number(source.rank)) !== -1;
}

function isOnTheWaySource(source: ItemSource, context: PathContext): boolean {
  return isFreeInContext(source, context) && !isRareDrop(source);
}

function isAnyLeg(): boolean {
  return true;
}

function isPathLeg(leg: RouteLeg): boolean {
  return !leg.anywhere;
}

function isDungeonLeg(leg: RouteLeg): boolean {
  return leg.zone !== null && dungeonByName(leg.zone) !== null;
}

function countsEveryDungeon(character: Character, pathLegs: RouteLeg[]): boolean {
  return !levelsInDungeons(character) || !pathLegs.some(isDungeonLeg);
}

function countedLegs(character: Character, pathLegs: RouteLeg[]): (leg: RouteLeg) => boolean {
  if (countsEveryDungeon(character, pathLegs)) {
    return isAnyLeg;
  }
  return isPathLeg;
}

export function isCountedDungeon(dungeonName: string, snapshot: Snapshot, character: Character): boolean {
  const pathLegs = activeRouteLegs(character, snapshot);
  return countsEveryDungeon(character, pathLegs) || pathLegs.some(function isThisDungeon(leg) {
    return leg.zone === dungeonName;
  });
}

export function isOffPath(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return countsOnlyPathSources(character) && routeAvailability(item, snapshot, character, folder) === null;
}

function noSourceProblem(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ReachProblem | null {
  const need = unmetNeed(item, snapshot, character, folder);
  if (need !== null || folder.questie === null) {
    return need;
  }
  return { kind: "no-source" };
}

export function reachProblem(pick: Item, snapshot: Snapshot, character: Character, folder: FolderData): ReachProblem | null {
  const item = withAnySuffix(pick);
  if (!isReputationWithinReach(item, snapshot, folder)) {
    return { kind: "reputation" };
  }
  const skipped = onlySkippedDungeons(item, snapshot, character, folder);
  if (skipped.length > 0) {
    return { kind: "skipped", dungeons: skipped };
  }
  if (hasNoSourceLeft(item, snapshot, character, folder)) {
    return noSourceProblem(item, snapshot, character, folder);
  }
  if (isOffPath(item, snapshot, character, folder) && !isRouteActive(character)) {
    return { kind: "not-dungeon" };
  }
  if (isOffPath(item, snapshot, character, folder)) {
    return { kind: "off-path" };
  }
  return null;
}

function isOutOfReach(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return reachProblem(item, snapshot, character, folder) !== null;
}

export function offPathCandidates(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, plannedItems: Item[], folder: FolderData): Candidate[] {
  const weights = characterWeights(character, snapshot);
  const candidates: Candidate[] = [];
  for (const item of plannedItems) {
    if (isOutOfReach(item, snapshot, character, folder)) {
      candidates.push({ item: item, availableLevel: usableLevelIn(slotDefinition, item, snapshot, folder), routeLeg: null, gain: exactSlotGain(slotDefinition, snapshot, item, weights) });
    }
  }
  return candidates.sort(compareCandidates);
}

function onTheWaySource(item: Item, context: PathContext): PathSource | null {
  return pathSourceOf(item, context, isPathLeg, isOnTheWaySource);
}

function isFreeOnPath(item: Item, context: PathContext): boolean {
  return onTheWaySource(item, context) !== null;
}

function isFreeOnPathBy(item: Item, context: PathContext, level: number): boolean {
  const free = onTheWaySource(item, context);
  return free !== null && free.level <= level;
}

function countsAsUpgrade(gain: number, baseline: number, item: Item, context: PathContext): boolean {
  return isWorthwhileGain(gain, baseline) || (context.routeActive && isWorthwhileOnPath(gain, baseline) && isFreeOnPath(item, context));
}

export interface SlotSearch extends PathContext {
  slotDefinition: SlotDefinition;
  itemTypes: string[];
  maximumLevel: number;
  weights: Weights;
  baseline: number;
  twoHandedBaseline: number;
  pairBaseline: number;
  partners: WeaponPartners;
  equippedIds: Set<number>;
  hiddenIds: Set<number>;
  mainHandItems: Item[];
  specKey: string;
}

function specScale(character: Character, snapshot: Snapshot, specKey: string): SpecScale {
  return { specKey: specKey, weights: weightsForSpec(character, snapshot, specKey) };
}

function activeScale(context: PathContext): SpecScale {
  return specScale(context.character, context.snapshot, activeSpec(context.character, context.snapshot));
}

function slotSearchIn(context: PathContext, slotDefinition: SlotDefinition, lookaheadLevels: number, partners: WeaponPartners, scale: SpecScale): SlotSearch {
  const snapshot = context.snapshot;
  const character = context.character;
  const weights = scale.weights;
  return Object.assign({}, context, {
    slotDefinition: slotDefinition,
    itemTypes: slotItemTypes(slotDefinition, snapshot),
    maximumLevel: snapshot.level + lookaheadLevels,
    weights: weights,
    baseline: slotBaseline(slotDefinition, snapshot, false, weights),
    twoHandedBaseline: slotBaseline(slotDefinition, snapshot, true, weights),
    pairBaseline: shareBaseline(slotDefinition, snapshot, false, weights),
    partners: partners,
    equippedIds: equippedItemIds(snapshot),
    hiddenIds: new Set(character.hiddenItemIds || []),
    mainHandItems: [],
    specKey: scale.specKey
  });
}

export function slotSearch(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, specKey: string, lookaheadLevels: number, folder: FolderData): SlotSearch {
  return slotSearchIn(pathContext(snapshot, character, folder), slotDefinition, lookaheadLevels, NO_WEAPON_PARTNERS, specScale(character, snapshot, specKey));
}

export function suffixNameOf(item: Item): string {
  return item.suffix?.name || "";
}

function wornCopies(search: SlotSearch, item: Item): Item[] {
  return Object.values(search.snapshot.equipment).filter(function isThisItem(worn): worn is Item {
    return worn !== undefined && worn.id === item.id;
  });
}

function hasSpareWithOtherSuffix(search: SlotSearch, item: Item): boolean {
  if (ownedItems(item, search.snapshot, search.character, search.folder).length === 0) {
    return false;
  }
  return !wornCopies(search, item).map(suffixNameOf).includes(suffixNameOf(searchVariant(search, item)));
}

function isSecondForOffHand(search: SlotSearch, item: Item): boolean {
  return search.slotDefinition.key === "OFF_HAND" && search.snapshot.equipment.OFF_HAND?.id !== item.id;
}

function isAlreadyWorn(search: SlotSearch, item: Item): boolean {
  if (!search.equippedIds.has(item.id)) {
    return false;
  }
  if (isSecondForOffHand(search, item)) {
    return isWornOnce(item);
  }
  return !hasSpareWithOtherSuffix(search, item);
}

export function wearRejection(search: SlotSearch, item: Item): Rejection | null {
  if (search.itemTypes.indexOf(item.slot) === -1) {
    return "other-slot";
  }
  if (isAlreadyWorn(search, item)) {
    return "worn";
  }
  if (isLimitWorn(item, search.slotDefinition, search.snapshot)) {
    return "limit-worn";
  }
  if (search.hiddenIds.has(item.id)) {
    return "hidden";
  }
  if (!canUseItem(item, search.snapshot, search.folder)) {
    return "unusable";
  }
  if (!suitsSpec(item, search.specKey, search.snapshot, search.folder)) {
    return "unsuited";
  }
  if (!isReputationWithinReach(item, search.snapshot, search.folder)) {
    return "reputation";
  }
  if (usableLevelIn(search.slotDefinition, item, search.snapshot, search.folder) > search.maximumLevel) {
    return "beyond-look-ahead";
  }
  return null;
}

export function wornBaseline(search: SlotSearch, item: Item): number {
  if (isTwoHanded(item)) {
    return search.twoHandedBaseline;
  }
  return search.baseline;
}

function sharedBaseline(search: SlotSearch, item: Item): number {
  if (isTwoHanded(item)) {
    return search.twoHandedBaseline;
  }
  return search.pairBaseline;
}

function gainOverWorn(search: SlotSearch, variant: Item): number {
  return gainOverBaseline(search.slotDefinition, search.snapshot, variant, search.weights, wornBaseline(search, variant)) + (partnerGainOf(search.slotDefinition, search.snapshot, variant, search.partners) || 0);
}

function valueRejection(search: SlotSearch, variant: Item, gain: number, baseline: number): Rejection | null {
  if (!hasSlotShare(gain, baseline, lowestCountedShare(search.routeActive))) {
    return "small-gain";
  }
  if (!hasKnownSource(variant, search.snapshot, search.character, search.folder)) {
    return "no-source";
  }
  if (!isWithinGoldLimit(cheapestCost(variant, search.snapshot, search.character, search.folder), search.character)) {
    return "gold-limit";
  }
  return null;
}

export function whenAvailable(search: SlotSearch, item: Item, variant: Item): Availability | null {
  const usableLevel = usableLevelIn(search.slotDefinition, item, search.snapshot, search.folder);
  if (search.routeActive || levelsInDungeons(search.character)) {
    const onPath = availabilityOnPath(variant, search);
    if (onPath !== null) {
      onPath.level = Math.max(onPath.level, usableLevel);
    }
    return onPath;
  }
  return { level: Math.max(usableLevel, earliestSourceLevel(variant, search.snapshot, search.character, search.folder)), leg: null };
}

function isSameVariant(first: Item, second: Item): boolean {
  return first.id === second.id && first.suffix?.name === second.suffix?.name && first.enchantId === second.enchantId;
}

function searchVariant(search: SlotSearch, item: Item): Item {
  const copies = ownedItems(item, search.snapshot, search.character, search.folder);
  const inMainHand = copies.findIndex(function isInMainHand(copy) {
    return search.mainHandItems.some(function isThatCopy(mainHand) {
      return isSameVariant(mainHand, copy);
    });
  });
  return bestOwnedVariant(item, copies.filter(function isLeft(_copy, position) {
    return position !== inMainHand;
  }), search.weights, search.slotDefinition.key);
}

interface ValuedUpgrade {
  variant: Item;
  gain: number;
  baseline: number;
}

function valuedUpgrade(search: SlotSearch, item: Item): ValuedUpgrade | Rejection {
  const wearProblem = wearRejection(search, item);
  if (wearProblem !== null) {
    return wearProblem;
  }
  const variant = searchVariant(search, item);
  const gain = gainOverWorn(search, variant);
  const baseline = sharedBaseline(search, variant);
  const valueProblem = valueRejection(search, variant, gain, baseline);
  if (valueProblem !== null) {
    return valueProblem;
  }
  return { variant: variant, gain: gain, baseline: baseline };
}

function placedCandidate(search: SlotSearch, item: Item, upgrade: ValuedUpgrade): Candidate | Rejection {
  if (!countsAsUpgrade(upgrade.gain, upgrade.baseline, upgrade.variant, search)) {
    return "small-gain";
  }
  const available = whenAvailable(search, item, upgrade.variant);
  if (available === null) {
    return "off-path";
  }
  if (available.level > search.maximumLevel) {
    return "beyond-look-ahead";
  }
  if (!isWorthwhileGain(upgrade.gain, upgrade.baseline) && !isFreeOnPathBy(upgrade.variant, search, search.maximumLevel)) {
    return "small-gain";
  }
  const candidate: Candidate = { item: upgrade.variant, availableLevel: available.level, routeLeg: available.leg, gain: oneDecimal(upgrade.gain) };
  if (available.inQuestLog) {
    candidate.inQuestLog = true;
  }
  return candidate;
}

function rankedCandidate(search: SlotSearch, item: Item): Candidate | Rejection {
  const upgrade = valuedUpgrade(search, item);
  if (typeof upgrade === "string") {
    return upgrade;
  }
  return placedCandidate(search, item, upgrade);
}

function isRanked(verdict: Candidate | Rejection): verdict is Candidate {
  return typeof verdict !== "string";
}

function rankedIn(search: SlotSearch): Candidate[] {
  const candidates: Candidate[] = [];
  for (const item of window.FOREVER_ITEMS) {
    const verdict = rankedCandidate(search, item);
    if (isRanked(verdict)) {
      candidates.push(verdict);
    }
  }
  candidates.sort(compareCandidates);
  return candidates;
}

function bestGainAmong(candidates: Candidate[]): number {
  if (candidates.length === 0) {
    return 0;
  }
  return candidates[0].gain;
}

function weaponSlotDefinition(slotKey: string): SlotDefinition {
  return slotDefinitionByKey(slotKey) as SlotDefinition;
}

function fitsOneHandOnly(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  return isWornOnce(item) || isOnlyCopy(item, snapshot, character, folder);
}

function itemOfCandidate(candidate: Candidate): Item {
  return candidate.item;
}

function hasItem(candidates: Candidate[], itemId: number): boolean {
  return candidates.some(function isThatItem(candidate) {
    return candidate.item.id === itemId;
  });
}

function offHandsBeside(mainHands: Candidate[], offHands: Candidate[], search: SlotSearch): Candidate[] {
  const besideMainHand: SlotSearch = Object.assign({}, search, { mainHandItems: mainHands.map(itemOfCandidate) });
  return offHands.map(function withCopyLeft(offHand): Candidate | Rejection {
    if (!hasItem(mainHands, offHand.item.id)) {
      return offHand;
    }
    return rankedCandidate(besideMainHand, itemById(offHand.item.id) as Item);
  }).filter(isRanked).sort(compareCandidates);
}

function bestOffHandGainBeside(mainHand: Candidate | undefined, offHands: Candidate[], search: SlotSearch): number {
  if (mainHand === undefined) {
    return bestGainAmong(offHands);
  }
  if (!fitsOneHandOnly(mainHand.item, search.snapshot, search.character, search.folder)) {
    return bestGainAmong(offHandsBeside([mainHand], offHands, search));
  }
  return bestGainAmong(offHands.filter(function isOtherItem(offHand) {
    return pairKeyOf(offHand.item) !== pairKeyOf(mainHand.item);
  }));
}

function weaponCandidates(context: PathContext, lookaheadLevels: number, scale: SpecScale): WeaponCandidates {
  const mainHand = weaponSlotDefinition("MAIN_HAND");
  const offHand = weaponSlotDefinition("OFF_HAND");
  if (!wearsTwoHander(context.snapshot)) {
    return { partners: NO_WEAPON_PARTNERS, main: rankedIn(slotSearchIn(context, mainHand, lookaheadLevels, NO_WEAPON_PARTNERS, scale)), off: rankedIn(slotSearchIn(context, offHand, lookaheadLevels, NO_WEAPON_PARTNERS, scale)) };
  }
  const offHandSearch = slotSearchIn(context, offHand, lookaheadLevels, NO_WEAPON_PARTNERS, scale);
  const offHands = rankedIn(offHandSearch);
  const anyOffHand = bestGainAmong(offHands);
  let main = rankedIn(slotSearchIn(context, mainHand, lookaheadLevels, { mainHand: anyOffHand, offHand: null }, scale));
  const bestOffHand = bestOffHandGainBeside(main.find(isOneHanded), offHands, offHandSearch);
  if (bestOffHand !== anyOffHand) {
    main = rankedIn(slotSearchIn(context, mainHand, lookaheadLevels, { mainHand: bestOffHand, offHand: null }, scale));
  }
  const oneHanders = main.filter(isOneHanded);
  if (oneHanders.length === 0) {
    return { partners: { mainHand: bestOffHand, offHand: null }, main: main, off: [] };
  }
  const partners: WeaponPartners = { mainHand: bestOffHand, offHand: oneHanders[0].gain - bestOffHand };
  return { partners: partners, main: main, off: rankedIn(slotSearchIn(context, offHand, lookaheadLevels, partners, scale)) };
}

function weaponPartnersIn(context: PathContext, lookaheadLevels: number, scale: SpecScale): WeaponPartners {
  if (!wearsTwoHander(context.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  return weaponCandidates(context, lookaheadLevels, scale).partners;
}

const TWO_HANDER_STYLE: WeaponPartners = { mainHand: 0, offHand: null };

function listedStylePartners(context: PathContext, lookaheadLevels: number, scale: SpecScale): WeaponPartners {
  if (!wearsTwoHander(context.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  const found = weaponCandidates(context, lookaheadLevels, scale);
  if (found.main.length > 0 && isTwoHanded(found.main[0].item)) {
    return TWO_HANDER_STYLE;
  }
  return found.partners;
}

export function weaponPartners(character: Character, snapshot: Snapshot, specKey: string, lookaheadLevels: number, folder: FolderData): WeaponPartners {
  return weaponPartnersIn(pathContext(snapshot, character, folder), lookaheadLevels, specScale(character, snapshot, specKey));
}

function partnersForSlot(slotDefinition: SlotDefinition, context: PathContext, lookaheadLevels: number): WeaponPartners {
  if (!isWeaponSlot(slotDefinition)) {
    return NO_WEAPON_PARTNERS;
  }
  return weaponPartnersIn(context, lookaheadLevels, activeScale(context));
}

export function candidateVerdict(slotDefinition: SlotDefinition, item: Item, snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): Candidate | Rejection {
  const context = pathContext(snapshot, character, folder);
  const partners = partnersForSlot(slotDefinition, context, lookaheadLevels);
  if (isClosedOffHand(slotDefinition, snapshot, partners)) {
    return "off-hand-behind-two-hander";
  }
  return rankedCandidate(slotSearchIn(context, slotDefinition, lookaheadLevels, partners, activeScale(context)), item);
}

export function rankedCandidatesForSlot(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): Candidate[] {
  const context = pathContext(snapshot, character, folder);
  if (isWeaponSlot(slotDefinition) && wearsTwoHander(snapshot)) {
    const found = weaponCandidates(context, lookaheadLevels, activeScale(context));
    if (slotDefinition.key === "MAIN_HAND") {
      return found.main;
    }
    return found.off;
  }
  return rankedIn(slotSearchIn(context, slotDefinition, lookaheadLevels, NO_WEAPON_PARTNERS, activeScale(context)));
}

interface PlaceSlotGroup {
  size: number;
  pairKeys: Set<string>;
}

type PlaceUpgrades = Map<string, Map<string, PlaceSlotGroup>>;

interface NextLeg {
  leg: RouteLeg;
  context: PathContext;
}

interface NextLegSearch {
  leg: RouteLeg;
  search: SlotSearch;
}

interface CountedSlot {
  search: SlotSearch;
  nextLegs: NextLegSearch[];
}

function placeLeg(place: GuideZone, fromLevel: number): RouteLeg {
  const start = Math.max(fromLevel, earliestStart(place));
  return { zone: place.name, fromLevel: start, toLevel: defaultLegEnd(place, start) };
}

function nextLegsOf(places: GuideZone[], fromLevel: number, current: PathContext): NextLeg[] {
  return places.map(function nextLegOf(place): NextLeg {
    const leg = placeLeg(place, fromLevel);
    return { leg: leg, context: pathContextWithLegs(current.snapshot, current.character, current.folder, true, current.pathLegs.concat([leg])) };
  });
}

function countedSlots(current: PathContext, nextLegs: NextLeg[], lookaheadLevels: number): CountedSlot[] {
  const slots: CountedSlot[] = [];
  const scale = activeScale(current);
  const partners = listedStylePartners(current, lookaheadLevels, scale);
  for (const slotDefinition of window.GAME_RULES.equipmentSlots) {
    if (!slotDefinition.cosmetic && !isClosedOffHand(slotDefinition, current.snapshot, partners)) {
      const search = slotSearchIn(current, slotDefinition, lookaheadLevels, partners, scale);
      slots.push({
        search: search,
        nextLegs: nextLegs.map(function asNextLeg(nextLeg): NextLegSearch {
          return { leg: nextLeg.leg, search: Object.assign({}, search, nextLeg.context) };
        })
      });
    }
  }
  return slots;
}

function slotGroupKey(slotDefinition: SlotDefinition): string {
  if (!slotDefinition.pairedWith) {
    return slotDefinition.key;
  }
  return [slotDefinition.key, slotDefinition.pairedWith].sort().join("+");
}

function addPlaceUpgrade(found: PlaceUpgrades, placeName: string, slotDefinition: SlotDefinition, item: Item): void {
  const groups = found.get(placeName) || new Map<string, PlaceSlotGroup>();
  const key = slotGroupKey(slotDefinition);
  let size = 1;
  if (slotDefinition.pairedWith) {
    size = 2;
  }
  const group = groups.get(key) || { size: size, pairKeys: new Set<string>() };
  group.pairKeys.add(pairKeyOf(item));
  groups.set(key, group);
  found.set(placeName, groups);
}

function canComeFromNextLeg(item: Item, search: SlotSearch): boolean {
  const sources = obtainableSources(item, search.snapshot, search.character, search.folder);
  return !sources.some(isOwnedSource) && sources.some(isQuestOrDrop) && questLogQuests(sources, search.snapshot).length === 0;
}

function addItemUpgrades(found: PlaceUpgrades, item: Item, slots: CountedSlot[]): void {
  const fitting = slots.filter(function fitsSlot(slot) {
    return wearRejection(slot.search, item) === null;
  });
  if (fitting.length === 0 || !canComeFromNextLeg(item, fitting[0].search)) {
    return;
  }
  for (const slot of fitting) {
    const upgrade = valuedUpgrade(slot.search, item);
    if (typeof upgrade === "string") {
      continue;
    }
    for (const nextLeg of slot.nextLegs) {
      const candidate = placedCandidate(nextLeg.search, item, upgrade);
      if (isRanked(candidate) && candidate.routeLeg === nextLeg.leg) {
        addPlaceUpgrade(found, String(nextLeg.leg.zone), slot.search.slotDefinition, item);
      }
    }
  }
}

function slotCount(groups: Map<string, PlaceSlotGroup>): number {
  let count = 0;
  for (const group of groups.values()) {
    count += Math.min(group.size, group.pairKeys.size);
  }
  return count;
}

export function placeUpgradeCounts(places: GuideZone[], fromLevel: number, snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): Record<string, number> {
  const current = pathContextWithLegs(snapshot, character, folder, true, activeRouteLegs(character, snapshot));
  const slots = countedSlots(current, nextLegsOf(places, fromLevel, current), lookaheadLevels);
  const found: PlaceUpgrades = new Map();
  for (const item of window.FOREVER_ITEMS) {
    addItemUpgrades(found, item, slots);
  }
  const counts: Record<string, number> = {};
  for (const [placeName, groups] of found) {
    counts[placeName] = slotCount(groups);
  }
  return counts;
}

export function suggestionUpgradeCounts(snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): Record<string, number> {
  const endLevel = routeEndLevel(character, snapshot);
  if (endLevel >= MAX_CHARACTER_LEVEL) {
    return {};
  }
  const suggestions = pathSuggestions(character, snapshot, levelsInDungeons(character));
  return placeUpgradeCounts(suggestions.ready.concat(suggestions.later), endLevel, snapshot, character, lookaheadLevels, folder);
}

function isUsableNow(candidate: Candidate, snapshot: Snapshot): boolean {
  return candidate.availableLevel <= snapshot.level;
}

function isEasyQuest(source: ItemSource, usableLevel: number, context: PathContext): boolean {
  if (!levelsInDungeons(context.character) && isGroupQuest(source, context.snapshot, context.folder)) {
    return false;
  }
  if (!countsOnlyPathSources(context.character)) {
    return true;
  }
  return bestSourceOnPath([source], usableLevel, context.pathLegs, context.countsLeg) !== null || ownClassQuests([source], context.snapshot, context.character).length > 0 || questLogQuests([source], context.snapshot).length > 0;
}

function isEasyIn(source: ItemSource, usableLevel: number, context: PathContext): boolean {
  if (source.type === "quest") {
    return isEasyQuest(source, usableLevel, context);
  }
  return isEasySource(source, context.snapshot, context.character);
}

function hasEasySource(item: Item, context: PathContext): boolean {
  if (!meetsReputation(item, context.snapshot, context.folder)) {
    return false;
  }
  if (isBuyableOnAuctionHouse(item, context.character, context.folder)) {
    return true;
  }
  const usableLevel = itemUsableLevel(item, context.snapshot, context.folder);
  for (const source of obtainableSources(item, context.snapshot, context.character, context.folder)) {
    if (isEasyIn(source, usableLevel, context)) {
      return true;
    }
  }
  return false;
}

function quickerPassMatches(pass: QuickerPass, candidate: Candidate, context: PathContext): boolean {
  if (pass === "easy-now") {
    return isUsableNow(candidate, context.snapshot) && hasEasySource(candidate.item, context);
  }
  if (pass === "easy-soon") {
    return hasEasySource(candidate.item, context);
  }
  if (pass === "own-profession") {
    return hasOwnProfessionCraft(candidate.item, context.snapshot, context.character, context.folder);
  }
  return isUsableNow(candidate, context.snapshot);
}

export function quickerOption(best: Candidate, candidates: Candidate[], snapshot: Snapshot, character: Character, folder: FolderData): Candidate | null {
  return quickerOptionIn(best, candidates, pathContext(snapshot, character, folder));
}

function quickerOptionIn(best: Candidate, candidates: Candidate[], context: PathContext): Candidate | null {
  for (const pass of QUICKER_PASSES) {
    if (quickerPassMatches(pass, best, context)) {
      return null;
    }
    for (const candidate of candidates) {
      if (candidate.item.name !== best.item.name && quickerPassMatches(pass, candidate, context)) {
        return candidate;
      }
    }
  }
  return null;
}

function questOnlyIds(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number[] | null {
  if (isBuyableOnAuctionHouse(item, character, folder)) {
    return null;
  }
  const questIds: number[] = [];
  for (const source of obtainableSources(item, snapshot, character, folder)) {
    if (source.type !== "quest" || source.questId === undefined) {
      return null;
    }
    questIds.push(source.questId);
  }
  return questIds;
}

function isBlockedByPartner(item: Item, snapshot: Snapshot, character: Character, blocked: BlockList, folder: FolderData): boolean {
  if (blocked.pairKeys.has(pairKeyOf(item))) {
    return true;
  }
  if (blocked.questIds.size === 0) {
    return false;
  }
  const questIds = questOnlyIds(item, snapshot, character, folder);
  if (questIds === null || questIds.length === 0) {
    return false;
  }
  for (const questId of questIds) {
    if (!blocked.questIds.has(questId)) {
      return false;
    }
  }
  return true;
}

function picksOf(options: UpgradeOptions): Candidate[] {
  const picks = [options.best];
  if (options.quicker !== null) {
    picks.push(options.quicker);
  }
  if (options.onTheWay !== null) {
    picks.push(options.onTheWay);
  }
  return picks;
}

function blockQuestsOf(pick: Candidate, snapshot: Snapshot, character: Character, blocked: BlockList, folder: FolderData): void {
  for (const source of sourcesForCharacter(pick.item, snapshot, character, folder)) {
    if (source.type === "quest" && source.questId !== undefined) {
      blocked.questIds.add(source.questId);
    }
  }
}

function blockPicks(options: UpgradeOptions, snapshot: Snapshot, character: Character, blocked: BlockList, folder: FolderData): void {
  for (const pick of picksOf(options)) {
    blocked.pairKeys.add(pairKeyOf(pick.item));
    blockQuestsOf(pick, snapshot, character, blocked, folder);
  }
}

function blockMainHandPicks(options: UpgradeOptions, snapshot: Snapshot, character: Character, blocked: BlockList, folder: FolderData): void {
  for (const pick of picksOf(options)) {
    if (fitsOneHandOnly(pick.item, snapshot, character, folder)) {
      blocked.pairKeys.add(pairKeyOf(pick.item));
    }
    blockQuestsOf(pick, snapshot, character, blocked, folder);
  }
}

export function emptyBlockList(): BlockList {
  return { pairKeys: new Set(), questIds: new Set() };
}

export function upgradeOptions(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, blocked: BlockList, lookaheadLevels: number, folder: FolderData): UpgradeOptions | null {
  return optionsAmong(slotDefinition, rankedCandidatesForSlot(slotDefinition, snapshot, character, lookaheadLevels, folder), snapshot, character, blocked, folder);
}

function optionsAmong(slotDefinition: SlotDefinition, ranked: Candidate[], snapshot: Snapshot, character: Character, blocked: BlockList, folder: FolderData): UpgradeOptions | null {
  const candidates: Candidate[] = [];
  for (const candidate of ranked) {
    if (!isBlockedByPartner(candidate.item, snapshot, character, blocked, folder)) {
      candidates.push(candidate);
    }
  }
  if (candidates.length === 0) {
    return null;
  }
  const best = candidates[0];
  const context = pathContext(snapshot, character, folder);
  const quicker = quickerOptionIn(best, candidates, context);
  return { slotDefinition: slotDefinition, best: best, quicker: quicker, onTheWay: onTheWayOption(best, quicker, candidates, context), priority: best.gain };
}

function onTheWayOption(best: Candidate, quicker: Candidate | null, candidates: Candidate[], context: PathContext): Candidate | null {
  if (!context.routeActive || isFreeOnPath(best.item, context) || (quicker !== null && isFreeOnPath(quicker.item, context))) {
    return null;
  }
  for (const candidate of candidates) {
    if (candidate !== best && candidate !== quicker && isFreeOnPath(candidate.item, context)) {
      return candidate;
    }
  }
  return null;
}

export function pairedUpgradeOptions(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): PairedUpgradeOptions {
  const weights = characterWeights(character, snapshot);
  const keys = [slotDefinition.key, slotDefinition.pairedWith || slotDefinition.key];
  if (itemScore(snapshot.equipment[keys[1]], weights, keys[1]) < itemScore(snapshot.equipment[keys[0]], weights, keys[0])) {
    keys.reverse();
  }
  const blocked = emptyBlockList();
  const parts: UpgradeOptions[] = [];
  let priority = 0;
  for (const key of keys) {
    const definition = slotDefinitionByKey(key);
    if (definition === null) {
      continue;
    }
    const options = upgradeOptions(definition, snapshot, character, blocked, lookaheadLevels, folder);
    if (options === null) {
      continue;
    }
    parts.push(options);
    blockPicks(options, snapshot, character, blocked, folder);
    priority = Math.max(priority, options.priority);
  }
  return { group: true, slotDefinition: slotDefinition, parts: parts, priority: priority };
}

export function compareUpgradeOptions(first: { priority: number }, second: { priority: number }): number {
  return second.priority - first.priority;
}

interface RankingRun extends SlotRanking {
  character: Character;
  snapshot: Snapshot;
  lookaheadLevels: number;
  folder: FolderData;
  handledPairs: Set<string>;
}

interface WeaponOptions {
  main: UpgradeOptions | null;
  off: UpgradeOptions | null;
}

interface WeaponSlots {
  mainHand: SlotDefinition;
  offHand: SlotDefinition;
  offCandidates: Candidate[];
  offSearch: SlotSearch;
}

function rankPairedSlots(ranking: RankingRun, slotDefinition: SlotDefinition, pairedWith: string): void {
  ranking.handledPairs.add(slotDefinition.key);
  ranking.handledPairs.add(pairedWith);
  const group = pairedUpgradeOptions(slotDefinition, ranking.snapshot, ranking.character, ranking.lookaheadLevels, ranking.folder);
  for (const part of group.parts) {
    ranking.optionsBySlot[part.slotDefinition.key] = part;
  }
  if (group.parts.length > 0) {
    ranking.allOptions.push(group);
  }
}

function addOptions(ranking: RankingRun, options: UpgradeOptions | null): void {
  if (options === null) {
    return;
  }
  ranking.optionsBySlot[options.slotDefinition.key] = options;
  ranking.allOptions.push(options);
}

function singleSlotOptions(ranking: RankingRun, slotDefinition: SlotDefinition, blocked: BlockList): UpgradeOptions | null {
  return upgradeOptions(slotDefinition, ranking.snapshot, ranking.character, blocked, ranking.lookaheadLevels, ranking.folder);
}

function holdsBlockedPick(options: UpgradeOptions, blocked: BlockList): boolean {
  return picksOf(options).some(function isBlocked(pick) {
    return blocked.pairKeys.has(pairKeyOf(pick.item));
  });
}

function blockWornOnce(options: UpgradeOptions, blocked: BlockList): void {
  for (const pick of picksOf(options)) {
    if (isWornOnce(pick.item)) {
      blocked.pairKeys.add(pairKeyOf(pick.item));
    }
  }
}

function compareWornOnceFirst(first: UpgradeOptions, second: UpgradeOptions): number {
  return Number(isWornOnce(second.best.item)) - Number(isWornOnce(first.best.item)) || compareUpgradeOptions(first, second);
}

function rankSingleSlots(ranking: RankingRun, slotDefinitions: SlotDefinition[]): void {
  const blocked = emptyBlockList();
  const wornOnceFirst: UpgradeOptions[] = [];
  for (const slotDefinition of slotDefinitions) {
    const options = singleSlotOptions(ranking, slotDefinition, blocked);
    if (options !== null) {
      wornOnceFirst.push(options);
    }
  }
  for (const options of wornOnceFirst.sort(compareWornOnceFirst)) {
    let kept: UpgradeOptions | null = options;
    if (holdsBlockedPick(options, blocked)) {
      kept = singleSlotOptions(ranking, options.slotDefinition, blocked);
    }
    if (kept !== null) {
      blockWornOnce(kept, blocked);
    }
    addOptions(ranking, kept);
  }
}

function isOneHanded(candidate: Candidate): boolean {
  return !isTwoHanded(candidate.item);
}

function withoutWornMainHand(offHands: Candidate[], snapshot: Snapshot): Candidate[] {
  return offHands.filter(function isOtherWeapon(offHand) {
    return offHand.item.id !== snapshot.equipment.MAIN_HAND?.id;
  });
}

function weaponOptions(ranking: RankingRun, slots: WeaponSlots, mainCandidates: Candidate[]): WeaponOptions {
  const blocked = emptyBlockList();
  const main = optionsAmong(slots.mainHand, mainCandidates, ranking.snapshot, ranking.character, blocked, ranking.folder);
  let offCandidates = slots.offCandidates;
  if (main !== null) {
    blockMainHandPicks(main, ranking.snapshot, ranking.character, blocked, ranking.folder);
    offCandidates = offHandsBeside(picksOf(main), withoutWornMainHand(offCandidates, ranking.snapshot), slots.offSearch);
  }
  return { main: main, off: optionsAmong(slots.offHand, offCandidates, ranking.snapshot, ranking.character, blocked, ranking.folder) };
}

function bestGainOf(options: UpgradeOptions | null): number {
  if (options === null) {
    return 0;
  }
  return options.best.gain;
}

function weaponStyle(ranking: RankingRun, mainHand: SlotDefinition, offHand: SlotDefinition): WeaponOptions {
  const context = pathContext(ranking.snapshot, ranking.character, ranking.folder);
  const scale = activeScale(context);
  const found = weaponCandidates(context, ranking.lookaheadLevels, scale);
  const slots: WeaponSlots = { mainHand: mainHand, offHand: offHand, offCandidates: found.off, offSearch: slotSearchIn(context, offHand, ranking.lookaheadLevels, found.partners, scale) };
  const anyStyle = weaponOptions(ranking, slots, found.main);
  if (anyStyle.main === null || anyStyle.off === null) {
    return anyStyle;
  }
  const isBestTwoHanded = isTwoHanded(anyStyle.main.best.item);
  if (isBestTwoHanded && wearsTwoHander(ranking.snapshot)) {
    return { main: optionsAmong(mainHand, found.main.filter(isTwoHandedCandidate), ranking.snapshot, ranking.character, emptyBlockList(), ranking.folder), off: null };
  }
  const oneHanded = weaponOptions(ranking, slots, found.main.filter(isOneHanded));
  if (!isBestTwoHanded || bestGainOf(oneHanded.main) + bestGainOf(oneHanded.off) > anyStyle.main.best.gain) {
    return oneHanded;
  }
  return { main: anyStyle.main, off: null };
}

function isTwoHandedCandidate(candidate: Candidate): boolean {
  return isTwoHanded(candidate.item);
}

function rankWeapons(ranking: RankingRun, mainHand: SlotDefinition): void {
  const offHand = slotDefinitionByKey("OFF_HAND");
  if (offHand === null) {
    rankSingleSlots(ranking, [mainHand]);
    return;
  }
  ranking.handledPairs.add(offHand.key);
  const weapons = weaponStyle(ranking, mainHand, offHand);
  addOptions(ranking, weapons.main);
  addOptions(ranking, weapons.off);
}

export function rankEverySlot(snapshot: Snapshot, character: Character, lookaheadLevels: number, folder: FolderData): SlotRanking {
  const ranking: RankingRun = { character: character, snapshot: snapshot, lookaheadLevels: lookaheadLevels, folder: folder, optionsBySlot: {}, allOptions: [], handledPairs: new Set<string>() };
  const singleSlots: SlotDefinition[] = [];
  for (const slotDefinition of window.GAME_RULES.equipmentSlots) {
    if (slotDefinition.cosmetic || ranking.handledPairs.has(slotDefinition.key)) {
      continue;
    }
    if (slotDefinition.pairedWith) {
      rankPairedSlots(ranking, slotDefinition, slotDefinition.pairedWith);
    } else if (slotDefinition.key === "MAIN_HAND") {
      rankWeapons(ranking, slotDefinition);
    } else {
      singleSlots.push(slotDefinition);
    }
  }
  rankSingleSlots(ranking, singleSlots);
  ranking.allOptions.sort(compareUpgradeOptions);
  return { optionsBySlot: ranking.optionsBySlot, allOptions: ranking.allOptions };
}

function specPartners(context: PathContext): SpecPartners[] {
  return characterSpecs(context.character, context.snapshot).map(function withoutPartners(specKey): SpecPartners {
    return { scale: specScale(context.character, context.snapshot, specKey), partners: null };
  });
}

function mayBeFreeOnPath(gain: number, baseline: number, context: PathContext): boolean {
  return context.folder.questie === null && context.routeActive && isWorthwhileOnPath(gain, baseline);
}

function countsInSomeSlot(item: Item, gains: SlotGain[], context: PathContext): boolean {
  for (const slot of gains) {
    if (countsAsUpgrade(slot.gain, slot.baseline, item, context) || mayBeFreeOnPath(slot.gain, slot.baseline, context)) {
      return true;
    }
  }
  return false;
}

export function isPairPart(item: Item, snapshot: Snapshot): boolean {
  return slotsForItem(item, snapshot).some(function holdsPairPart(slotDefinition) {
    return isWeaponPairPart(slotDefinition, snapshot, item);
  });
}

function partnersFor(item: Item, spec: SpecPartners, context: PathContext, lookaheadLevels: number): WeaponPartners {
  if (!isPairPart(item, context.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  if (spec.partners === null) {
    spec.partners = weaponPartnersIn(context, lookaheadLevels, spec.scale);
  }
  return spec.partners;
}

function upgradesAnySpec(item: Item, specs: SpecPartners[], context: PathContext, lookaheadLevels: number): boolean {
  for (const spec of specs) {
    if (suitsSpec(item, spec.scale.specKey, context.snapshot, context.folder) && countsInSomeSlot(item, gainsInEverySlot(item, context.snapshot, spec.scale.weights, ownedItems(item, context.snapshot, context.character, context.folder), partnersFor(item, spec, context, lookaheadLevels)), context)) {
      return true;
    }
  }
  return false;
}

export function upgradesForAnySpec(items: Item[], character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): Set<number> {
  const context = pathContext(snapshot, character, folder);
  const specs = specPartners(context);
  const found = new Set<number>();
  for (const item of items) {
    if (upgradesAnySpec(item, specs, context, lookaheadLevels)) {
      found.add(item.id);
    }
  }
  return found;
}

export function isUpgradeForAnySpec(item: Item, character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): boolean {
  return upgradesForAnySpec([item], character, snapshot, lookaheadLevels, folder).has(item.id);
}

function pendingDungeonsOf(item: Item, pending: Set<string>, context: PathContext): string[] {
  const reached: string[] = [];
  for (const dungeonName of dungeonsNeeded(item, context.snapshot, context.character, context.folder)) {
    if (pending.has(dungeonName)) {
      reached.push(dungeonName);
    }
  }
  return reached;
}

export function dungeonsWithUpgrades(dungeonNames: string[], character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): Set<string> {
  const pending = new Set(dungeonNames);
  const found = new Set<string>();
  const context = pathContext(snapshot, character, folder);
  const specs = specPartners(context);
  for (const item of window.FOREVER_ITEMS) {
    if (pending.size === 0) {
      break;
    }
    if (!canUseItem(item, snapshot, folder)) {
      continue;
    }
    const reached = pendingDungeonsOf(item, pending, context);
    if (reached.length > 0 && upgradesAnySpec(item, specs, context, lookaheadLevels)) {
      for (const dungeonName of reached) {
        pending.delete(dungeonName);
        found.add(dungeonName);
      }
    }
  }
  return found;
}
