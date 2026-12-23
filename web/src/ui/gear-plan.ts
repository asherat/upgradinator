import { ref } from "vue";
import "../legacy.ts";
import { activeRouteLegs, dungeonOfSource, routeLegs } from "../route.ts";
import { activeSpec, beatsWornItem, exactSlotGain, isKnownSpec, isTwoHanded, itemWithSuffix, NO_WEAPON_PARTNERS, pairKeys, partnerGainOf, slotDefinitionByKey, weightsForSpec } from "../scoring.ts";
import type { WeaponPartners } from "../scoring.ts";
import { equippedItemIds, firstCraftSource, isBuyableOnAuctionHouse, isFreeSource, itemById, obtainableSources, questLogQuests, questsThenDrops, sourceCost } from "../sources.ts";
import { isAuctionPreferred, moneyWhenShort, unitCost } from "../prices.ts";
import { findCharacter, saveSettings, selectedCharacter, selectedPlayer, snapshotOf, state } from "../state.ts";
import type { Character, CraftSource, Item, ItemSource, PairedUpgradeOptions, PlanPick, RouteLeg, Snapshot, UpgradeOptions, Weights } from "../types.ts";
import { countsOnlyPathSources, freeSourceOnPath, ownClassQuests, reachProblem, sourceOnPath } from "../upgrades.ts";
import type { PathSource } from "../upgrades.ts";
import { dungeonZone } from "./map-popover.ts";
import { patternReputationText, reachNote, weaponTrainingText } from "./upgrade-card.ts";

export type PlanKind = "owned" | "quest" | "drop" | "vendor" | "craft" | "auction" | "unknown";

export interface PlanEntry {
  key: string;
  slotKey: string;
  slotLabel: string;
  item: Item;
  kind: PlanKind;
  source: ItemSource | null;
  price: number | null;
  offPathNote: string;
  trainingNote: string;
  patternNote: string;
}

export interface PlanGroup {
  key: string;
  title: string;
  entries: PlanEntry[];
}

export interface PlanCost {
  total: number;
  moneyWhenShort: number | null;
}

function addEntryPrice(total: number, entry: PlanEntry): number {
  if (entry.price === null) {
    return total;
  }
  return total + entry.price;
}

function addGroupPrices(total: number, group: PlanGroup): number {
  return group.entries.reduce(addEntryPrice, total);
}

export function planCost(groups: PlanGroup[], snapshot: Snapshot): PlanCost | null {
  const total = groups.reduce(addGroupPrices, 0);
  if (total <= 0) {
    return null;
  }
  return { total: total, moneyWhenShort: moneyWhenShort(total, snapshot.money) };
}

interface Placement {
  key: string;
  title: string;
  order: number;
  sortName: string;
  kind: PlanKind;
  source: ItemSource | null;
}

const OWNED_ORDER = -1;
const BUY_ORDER = 0;
const CRAFT_ORDER = 1;
const ROUTE_ORDER = 1000;
const ELSEWHERE_ORDER = 2000;
const OTHER_ORDER = 4000;
const DUNGEON_AFTER_ZONE = 0.5;

type StoredPlan = Record<string, PlanPick[] | PlanPick>;

type SpecPlans = Record<string, Record<string, PlanPick[]>>;

function planSpec(character: Character): string | null {
  const snapshot = snapshotOf(character);
  if (snapshot === null) {
    return null;
  }
  return activeSpec(character, snapshot);
}

function specPlans(character: Character): SpecPlans {
  return character.plans || {};
}

export function characterPlan(character: Character): Record<string, PlanPick[]> {
  const specKey = planSpec(character);
  if (specKey === null) {
    return {};
  }
  return specPlans(character)[specKey] || {};
}

function editablePlan(character: Character): Record<string, PlanPick[]> {
  return editableSpecPlan(character, planSpec(character) as string);
}

function editableSpecPlan(character: Character, specKey: string): Record<string, PlanPick[]> {
  if (!character.plans) {
    character.plans = {};
  }
  const plans = character.plans;
  if (!plans[specKey]) {
    plans[specKey] = {};
  }
  return plans[specKey];
}

export function slotPicks(plan: StoredPlan, slotKey: string): PlanPick[] {
  const picks = plan[slotKey];
  if (!picks) {
    return [];
  }
  if (Array.isArray(picks)) {
    return picks;
  }
  return [picks];
}

function entryKey(slotKey: string, item: Item): string {
  let suffixName = "";
  if (item.suffix) {
    suffixName = item.suffix.name;
  }
  return slotKey + ":" + item.id + ":" + suffixName;
}

function isSamePick(pick: PlanPick, item: Item): boolean {
  return pick.itemId === item.id && (pick.suffixName || "") === ((item.suffix && item.suffix.name) || "");
}

function pickOf(item: Item): PlanPick {
  if (item.suffix) {
    return { itemId: item.id, suffixName: item.suffix.name };
  }
  return { itemId: item.id };
}

function holdsPick(plan: StoredPlan, slotKey: string, item: Item): boolean {
  return slotPicks(plan, slotKey).some(function matches(pick) {
    return isSamePick(pick, item);
  });
}

export function isPicked(character: Character, slotKey: string, item: Item): boolean {
  return holdsPick(characterPlan(character), slotKey, item);
}

function addPick(plan: Record<string, PlanPick[]>, slotKey: string, pick: PlanPick): void {
  setSlotPicks(plan, slotKey, slotPicks(plan, slotKey).concat([pick]));
}

function setSlotPicks(plan: Record<string, PlanPick[]>, slotKey: string, picks: PlanPick[]): void {
  if (picks.length === 0) {
    delete plan[slotKey];
  } else {
    plan[slotKey] = picks;
  }
}

function withoutItem(picks: PlanPick[], item: Item): PlanPick[] {
  return picks.filter(function isOther(pick) {
    return !isSamePick(pick, item);
  });
}

interface EmptiedPlan {
  slug: string;
  specKey: string;
  picks: Record<string, PlanPick[]>;
}

export const emptiedPlan = ref<EmptiedPlan | null>(null);

function isPaired(options: UpgradeOptions | PairedUpgradeOptions): options is PairedUpgradeOptions {
  return "group" in options;
}

function optionParts(options: UpgradeOptions | PairedUpgradeOptions): UpgradeOptions[] {
  if (isPaired(options)) {
    return options.parts;
  }
  return [options];
}

export function addBestUpgrades(): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const plan = editablePlan(character);
  for (const options of state.upgradeOptions) {
    for (const part of optionParts(options)) {
      const slotKey = part.slotDefinition.key;
      if (!isPicked(character, slotKey, part.best.item)) {
        addPick(plan, slotKey, pickOf(part.best.item));
      }
    }
  }
  emptiedPlan.value = null;
  saveSettings();
}

export function emptyPlan(): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const plan = editablePlan(character);
  emptiedPlan.value = { slug: character.slug, specKey: planSpec(character) as string, picks: Object.assign({}, plan) };
  for (const slotKey of Object.keys(plan)) {
    delete plan[slotKey];
  }
  saveSettings();
}

export function canUndoEmptyPlan(): boolean {
  const emptied = emptiedPlan.value;
  const character = selectedCharacter();
  return emptied !== null && character !== null && character.slug === emptied.slug && planSpec(character) === emptied.specKey;
}

export function undoEmptyPlan(): void {
  const emptied = emptiedPlan.value;
  emptiedPlan.value = null;
  if (emptied === null) {
    return;
  }
  const character = findCharacter(emptied.slug);
  if (character === null) {
    return;
  }
  Object.assign(editableSpecPlan(character, emptied.specKey), emptied.picks);
  saveSettings();
}

export function togglePick(slotKey: string, item: Item): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  emptiedPlan.value = null;
  const plan = editablePlan(character);
  const picks = slotPicks(plan, slotKey);
  if (isPicked(character, slotKey, item)) {
    setSlotPicks(plan, slotKey, withoutItem(picks, item));
  } else {
    setSlotPicks(plan, slotKey, picks.concat([pickOf(item)]));
  }
  saveSettings();
}

export function removePick(slotKey: string, item: Item): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const plan = editablePlan(character);
  setSlotPicks(plan, slotKey, withoutItem(slotPicks(plan, slotKey), item));
  saveSettings();
}

export function pickedItem(pick: PlanPick): Item | null {
  const item = itemById(pick.itemId);
  if (item === null || !pick.suffixName) {
    return item;
  }
  for (const suffix of item.randomSuffixes || []) {
    if (suffix.name === pick.suffixName) {
      return itemWithSuffix(item, suffix);
    }
  }
  return item;
}

function isKnownItem(item: Item | null): item is Item {
  return item !== null;
}

export function plannedItemsBySlot(character: Character): Record<string, Item[]> {
  const plan = characterPlan(character);
  const planned: Record<string, Item[]> = {};
  for (const slotKey of Object.keys(plan)) {
    planned[slotKey] = slotPicks(plan, slotKey).map(pickedItem).filter(isKnownItem);
  }
  return planned;
}

function offPathPlanNote(item: Item, snapshot: Snapshot, character: Character): string {
  return reachNote(reachProblem(item, snapshot, character, state), item, snapshot);
}

function routeLegIndex(character: Character, snapshot: Snapshot, leg: RouteLeg): number {
  const legs = routeLegs(character, snapshot);
  for (let index = 0; index < legs.length; index += 1) {
    if (legs[index].zone === leg.zone && legs[index].fromLevel === leg.fromLevel) {
      return index;
    }
  }
  return 0;
}

function firstOfType(sources: ItemSource[], type: string): ItemSource | null {
  for (const source of sources) {
    if (source.type === type) {
      return source;
    }
  }
  return null;
}

function pathPlacement(item: Item, snapshot: Snapshot, character: Character): Placement | null {
  return placementOnPath(freeSourceOnPath(item, snapshot, character, state), snapshot, character);
}

function paidPathPlacement(item: Item, snapshot: Snapshot, character: Character): Placement | null {
  return placementOnPath(sourceOnPath(item, snapshot, character, state), snapshot, character);
}

function placementOnPath(onPath: PathSource | null, snapshot: Snapshot, character: Character): Placement | null {
  if (onPath === null) {
    return null;
  }
  if (onPath.leg.anywhere) {
    return dungeonPlacement(String(onPath.leg.zone), onPath.source, snapshot, character);
  }
  return legPlacement(onPath.leg, character, snapshot, onPath.source);
}

function legPlacement(leg: RouteLeg, character: Character, snapshot: Snapshot, source: ItemSource): Placement {
  return {
    key: "route:" + leg.zone + ":" + leg.fromLevel,
    title: leg.zone + " (" + leg.fromLevel + "–" + leg.toLevel + ")",
    order: ROUTE_ORDER + routeLegIndex(character, snapshot, leg),
    sortName: leg.zone as string,
    kind: source.type as PlanKind,
    source: source
  };
}

function zonePlacement(zoneName: string, source: ItemSource, snapshot: Snapshot, character: Character): Placement {
  const leg = routeLegOfZone(character, snapshot, zoneName);
  if (leg !== null) {
    return legPlacement(leg, character, snapshot, source);
  }
  return { key: "place:" + zoneName, title: zoneName, order: ELSEWHERE_ORDER, sortName: zoneName, kind: source.type as PlanKind, source: source };
}

function vendorPlacement(vendor: ItemSource, snapshot: Snapshot, character: Character): Placement {
  if (!vendor.zone) {
    return { key: "vendors", title: "Vendors", order: ELSEWHERE_ORDER, sortName: "~Vendors", kind: "vendor", source: vendor };
  }
  return zonePlacement(vendor.zone, vendor, snapshot, character);
}

function routeLegOfZone(character: Character, snapshot: Snapshot, zoneName: string): RouteLeg | null {
  for (const leg of activeRouteLegs(character, snapshot)) {
    if (leg.zone === zoneName) {
      return leg;
    }
  }
  return null;
}

function dungeonPlacement(dungeonName: string, source: ItemSource, snapshot: Snapshot, character: Character): Placement {
  const dungeonLeg = routeLegOfZone(character, snapshot, dungeonName);
  if (dungeonLeg !== null) {
    return legPlacement(dungeonLeg, character, snapshot, source);
  }
  const zoneName = dungeonZone(dungeonName);
  const key = "dungeon:" + dungeonName;
  if (zoneName === null) {
    return { key: key, title: dungeonName + " (dungeon)", order: ELSEWHERE_ORDER, sortName: dungeonName, kind: source.type as PlanKind, source: source };
  }
  const title = dungeonName + " (dungeon in " + zoneName + ")";
  const leg = routeLegOfZone(character, snapshot, zoneName);
  if (leg === null) {
    return { key: key, title: title, order: ELSEWHERE_ORDER, sortName: zoneName + " ~" + dungeonName, kind: source.type as PlanKind, source: source };
  }
  return { key: key, title: title, order: ROUTE_ORDER + routeLegIndex(character, snapshot, leg) + DUNGEON_AFTER_ZONE, sortName: title, kind: source.type as PlanKind, source: source };
}

function questOrDropPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character): Placement | null {
  const source = questsThenDrops(sources)[0];
  if (source === undefined || !source.zone) {
    return null;
  }
  const dungeon = dungeonOfSource(source);
  if (dungeon !== null) {
    return dungeonPlacement(dungeon.name, source, snapshot, character);
  }
  return zonePlacement(source.zone, source, snapshot, character);
}

function isAuctionHouseMuchCheaper(item: Item, vendor: ItemSource, snapshot: Snapshot, character: Character): boolean {
  if (!isBuyableOnAuctionHouse(item, character, state)) {
    return false;
  }
  const vendorPrice = sourceCost(vendor, snapshot, state);
  const auctionPrice = unitCost(state.tsm, item.id);
  return vendorPrice !== null && auctionPrice !== null && isAuctionPreferred(vendorPrice, auctionPrice);
}

function auctionPlacement(): Placement {
  return { key: "buy", title: "Buy on the auction house", order: BUY_ORDER, sortName: "Buy", kind: "auction", source: null };
}

function vendorOrAuctionPlacement(item: Item, vendor: ItemSource, snapshot: Snapshot, character: Character): Placement {
  if (isAuctionHouseMuchCheaper(item, vendor, snapshot, character)) {
    return auctionPlacement();
  }
  return vendorPlacement(vendor, snapshot, character);
}

function placement(item: Item, snapshot: Snapshot, character: Character): Placement {
  const sources = obtainableSources(item, snapshot, character, state);
  const owned = firstOfType(sources, "owned");
  if (owned !== null) {
    return { key: "owned", title: "You have it", order: OWNED_ORDER, sortName: "Owned", kind: "owned", source: owned };
  }
  const ordered = questLogFirst(sources, snapshot);
  if (countsOnlyPathSources(character)) {
    return pathPlacement(item, snapshot, character) || questLogPlacement(sources, snapshot, character) || otherWayPlacement(item, sources, snapshot, character) || classQuestPlacement(sources, snapshot, character) || paidPathPlacement(item, snapshot, character) || questOrDropPlacement(ordered, snapshot, character) || otherPlacement();
  }
  return questOrDropPlacement(freeSources(ordered, snapshot), snapshot, character) || otherWayPlacement(item, sources, snapshot, character) || questOrDropPlacement(ordered, snapshot, character) || otherPlacement();
}

function questLogFirst(sources: ItemSource[], snapshot: Snapshot): ItemSource[] {
  const carried = questLogQuests(sources, snapshot);
  return carried.concat(sources.filter(function isNotCarried(source) {
    return carried.indexOf(source) === -1;
  }));
}

function questLogPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character): Placement | null {
  return questOrDropPlacement(freeSources(questLogQuests(sources, snapshot), snapshot), snapshot, character);
}

function freeSources(sources: ItemSource[], snapshot: Snapshot): ItemSource[] {
  return sources.filter(function isFree(source) {
    return isFreeSource(source, snapshot, state);
  });
}

function classQuestPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character): Placement | null {
  const quest = ownClassQuests(sources, snapshot, character)[0];
  if (quest === undefined) {
    return null;
  }
  return zonePlacement(String(quest.zone), quest, snapshot, character);
}

function otherWayPlacement(item: Item, sources: ItemSource[], snapshot: Snapshot, character: Character): Placement | null {
  const vendor = firstOfType(sources, "vendor");
  if (vendor !== null) {
    return vendorOrAuctionPlacement(item, vendor, snapshot, character);
  }
  const craft = firstCraftSource(sources);
  if (craft !== null) {
    return { key: "craft", title: "Craft", order: CRAFT_ORDER, sortName: "Craft", kind: "craft", source: craft };
  }
  if (isBuyableOnAuctionHouse(item, character, state)) {
    return auctionPlacement();
  }
  return null;
}

function otherPlacement(): Placement {
  return { key: "other", title: "Other", order: OTHER_ORDER, sortName: "Other", kind: "unknown", source: null };
}

function entryPrice(kind: PlanKind, item: Item, source: ItemSource | null, snapshot: Snapshot): number | null {
  if (kind === "auction") {
    return unitCost(state.tsm, item.id);
  }
  if ((kind === "vendor" || kind === "craft") && source !== null) {
    return sourceCost(source, snapshot, state);
  }
  if (kind === "quest" && source !== null) {
    return questMaterialsCost(source, snapshot);
  }
  return null;
}

function questMaterialsCost(quest: ItemSource, snapshot: Snapshot): number | null {
  const cost = sourceCost(quest, snapshot, state);
  if (cost === null || cost <= 0) {
    return null;
  }
  return cost;
}

function patternPlanNote(kind: PlanKind, source: ItemSource | null, snapshot: Snapshot): string {
  if (kind !== "craft") {
    return "";
  }
  return patternReputationText(source as CraftSource | null, snapshot);
}

type SortedGroup = PlanGroup & { order: number; sortName: string };

function compareGroups(first: SortedGroup, second: SortedGroup): number {
  if (first.order !== second.order) {
    return first.order - second.order;
  }
  return first.sortName.localeCompare(second.sortName);
}

export function planGroups(character: Character, snapshot: Snapshot): PlanGroup[] {
  const groups = new Map<string, SortedGroup>();
  const plan = characterPlan(character);
  for (const slotKey of Object.keys(plan)) {
    const slotDefinition = slotDefinitionByKey(slotKey);
    if (slotDefinition === null) {
      continue;
    }
    for (const pick of slotPicks(plan, slotKey)) {
      const item = pickedItem(pick);
      if (item === null) {
        continue;
      }
      const place = placement(item, snapshot, character);
      const group = groups.get(place.key) || { key: place.key, title: place.title, order: place.order, sortName: place.sortName, entries: [] };
      group.entries.push({ key: entryKey(slotKey, item), slotKey: slotKey, slotLabel: slotDefinition.label, item: item, kind: place.kind, source: place.source, price: entryPrice(place.kind, item, place.source, snapshot), offPathNote: offPathPlanNote(item, snapshot, character), trainingNote: weaponTrainingText(item, snapshot), patternNote: patternPlanNote(place.kind, place.source, snapshot) });
      groups.set(place.key, group);
    }
  }
  return Array.from(groups.values()).sort(compareGroups);
}

function craftedItemIds(groups: PlanGroup[]): number[] {
  const itemIds: number[] = [];
  for (const group of groups) {
    for (const entry of group.entries) {
      if (entry.kind === "craft") {
        itemIds.push(entry.item.id);
      }
    }
  }
  return itemIds;
}

export function craftAllHref(itemIds: number[]): string {
  return "crafting.html#items=" + itemIds.map(function withQuantity(itemId) {
    return itemId + ":1";
  }).join(",");
}

interface PlanGroupView {
  key: string;
  title: string;
  entries: PlanEntry[];
  showsCraftAll: boolean;
  craftAll: string;
}

interface GearPlanView {
  snapshot: Snapshot;
  hasPicks: boolean;
  hasUpgrades: boolean;
  cost: PlanCost | null;
  groups: PlanGroupView[];
}

export function gearPlanView(): GearPlanView | null {
  const player = selectedPlayer();
  if (player === null) {
    return null;
  }
  const snapshot = player.snapshot;
  const groups = planGroups(player.character, snapshot);
  const craftAll = craftAllHref(craftedItemIds(groups));
  return {
    snapshot: snapshot,
    hasPicks: groups.length > 0,
    hasUpgrades: state.upgradeOptions.length > 0,
    cost: planCost(groups, snapshot),
    groups: groups.map(function withCraftLink(group): PlanGroupView {
      return { key: group.key, title: group.title, entries: group.entries, showsCraftAll: group.key === "craft", craftAll: craftAll };
    })
  };
}

function bestOneHandedPickGain(plan: Record<string, PlanPick[]>, slotKey: string, weights: Weights, snapshot: Snapshot): number | null {
  const slotDefinition = slotDefinitionByKey(slotKey);
  let best: number | null = null;
  for (const pick of slotPicks(plan, slotKey)) {
    const item = pickedItem(pick);
    if (slotDefinition !== null && item !== null && !isTwoHanded(item)) {
      const gain = exactSlotGain(slotDefinition, snapshot, item, weights);
      if (best === null || gain > best) {
        best = gain;
      }
    }
  }
  return best;
}

function plannedPartners(plan: Record<string, PlanPick[]>, weights: Weights, snapshot: Snapshot): WeaponPartners {
  if (!isTwoHanded(snapshot.equipment.MAIN_HAND)) {
    return NO_WEAPON_PARTNERS;
  }
  return { mainHand: Math.max(0, bestOneHandedPickGain(plan, "OFF_HAND", weights, snapshot) || 0), offHand: bestOneHandedPickGain(plan, "MAIN_HAND", weights, snapshot) };
}

interface PruneContext {
  equipped: Set<number>;
  weights: Weights;
  snapshot: Snapshot;
  partners: WeaponPartners;
}

function keptSlot(slotKey: string, item: Item, context: PruneContext): string | null {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (context.equipped.has(item.id) || slotDefinition === null) {
    return null;
  }
  const partnerGain = partnerGainOf(slotDefinition, context.snapshot, item, context.partners);
  if (partnerGain === null) {
    return null;
  }
  return upgradedSlot(slotKey, item, context, partnerGain);
}

function upgradedSlot(slotKey: string, item: Item, context: PruneContext, partnerGain: number): string | null {
  for (const key of pairKeys(slotKey)) {
    if (beatsWornItem(key, item, context.weights, context.snapshot, partnerGain)) {
      return key;
    }
  }
  return null;
}

interface MovedPick {
  slotKey: string;
  pick: PlanPick;
  item: Item;
}

function addRemovedName(removedNames: string[], item: Item): void {
  if (removedNames.indexOf(item.name) === -1) {
    removedNames.push(item.name);
  }
}

function fileMovedPicks(plan: Record<string, PlanPick[]>, moved: MovedPick[], removedNames: string[]): void {
  for (const move of moved) {
    if (holdsPick(plan, move.slotKey, move.item)) {
      addRemovedName(removedNames, move.item);
    } else {
      addPick(plan, move.slotKey, move.pick);
    }
  }
}

export function pruneGearPlan(character: Character, snapshot: Snapshot): string[] {
  const plans = specPlans(character);
  const equipped = equippedItemIds(snapshot);
  const removedNames: string[] = [];
  for (const specKey of Object.keys(plans).filter(isKnownSpec)) {
    const plan = plans[specKey];
    const weights = weightsForSpec(character, snapshot, specKey);
    const context: PruneContext = { equipped: equipped, weights: weights, snapshot: snapshot, partners: plannedPartners(plan, weights, snapshot) };
    const moved: MovedPick[] = [];
    for (const slotKey of Object.keys(plan)) {
      const kept: PlanPick[] = [];
      for (const pick of slotPicks(plan, slotKey)) {
        const item = pickedItem(pick);
        if (item === null) {
          kept.push(pick);
          continue;
        }
        const slot = keptSlot(slotKey, item, context);
        if (slot === slotKey) {
          kept.push(pick);
        } else if (slot !== null) {
          moved.push({ slotKey: slot, pick: pick, item: item });
        } else {
          addRemovedName(removedNames, item);
        }
      }
      setSlotPicks(plan, slotKey, kept);
    }
    fileMovedPicks(plan, moved, removedNames);
  }
  saveSettings();
  return removedNames;
}
