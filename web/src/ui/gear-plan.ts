import { ref } from "vue";
import "../legacy.ts";
import { activeSpec, itemWithSuffix, slotDefinitionByKey } from "../scoring.ts";
import { itemById, sourceCost } from "../sources.ts";
import { moneyWhenShort, unitCost } from "../prices.ts";
import { findCharacter, saveSettings, selectedCharacter, selectedPlayer, snapshotOf, state } from "../state.ts";
import type { Character, CraftSource, Item, ItemSource, PairedUpgradeOptions, PlanPick, Snapshot, UpgradeOptions } from "../types.ts";
import { reachProblem } from "../upgrades.ts";
import { placement } from "../plan-placement.ts";
import { addPick, holdsPick, isSamePick, prunePlans, setSlotPicks, slotPicks } from "../plan-pruning.ts";
import type { SpecPlans } from "../plan-pruning.ts";
import type { PlanKind } from "../plan-placement.ts";
import { patternReputationText, reachNote, weaponTrainingText } from "./upgrade-card.ts";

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

function entryKey(slotKey: string, item: Item): string {
  let suffixName = "";
  if (item.suffix) {
    suffixName = item.suffix.name;
  }
  return slotKey + ":" + item.id + ":" + suffixName;
}

function pickOf(item: Item): PlanPick {
  if (item.suffix) {
    return { itemId: item.id, suffixName: item.suffix.name };
  }
  return { itemId: item.id };
}

export function isPicked(character: Character, slotKey: string, item: Item): boolean {
  return holdsPick(characterPlan(character), slotKey, item);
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
      const place = placement(item, snapshot, character, state);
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

export function pruneGearPlan(character: Character, snapshot: Snapshot): string[] {
  const removedNames = prunePlans(specPlans(character), character, snapshot, pickedItem);
  saveSettings();
  return removedNames;
}
