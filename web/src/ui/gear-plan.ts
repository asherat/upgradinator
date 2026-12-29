import { ref } from "vue";
import "../legacy.ts";
import { activeSpec, pairKeys, slotDefinitionByKey } from "../scoring.ts";
import { sourceCost } from "../source-costs.ts";
import { countedOffers, enchantOffers, offersLeft } from "../enchant-options.ts";
import type { EnchantOffer } from "../enchant-options.ts";
import type { OwnedVariant } from "../enchants.ts";
import { moneyWhenShort, unitCost } from "../prices.ts";
import { findCharacter, saveSettings, selectedCharacter, selectedPlayer, snapshotOf, state } from "../state.ts";
import type { Candidate, Character, CraftSource, EnchantChoice, Item, ItemSource, PairedUpgradeOptions, PlanPick, SlotDefinition, Snapshot, UpgradeOptions } from "../types.ts";
import { reachProblem } from "../upgrades.ts";
import { redrawBuys } from "./gear-view.ts";
import { copyOfPick, itemOfPick } from "../plan-copies.ts";
import { plannedEnchant } from "../plan-enchants.ts";
import type { PlannedEnchant, PlannedPick } from "../plan-enchants.ts";
import { placement } from "../plan-placement.ts";
import { addPick, holdsPick, isSamePick, pickedItem, prunePlans, setSlotPicks, slotPicks } from "../plan-pruning.ts";
import type { SpecPlans } from "../plan-pruning.ts";
import type { Placement, PlanKind } from "../plan-placement.ts";
import { missingReputationText, patternReputationText, reachNote, weaponTrainingText } from "./upgrade-card.ts";

const NO_OFFERS: EnchantOffer[] = [];

export interface PlanEntry {
  key: string;
  slotKey: string;
  slotLabel: string;
  item: Item;
  kind: PlanKind;
  source: ItemSource | null;
  price: number | null;
  enchant: PlannedEnchant | null;
  offPathNote: string;
  trainingNote: string;
  reputationNote: string;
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

function enchantCost(entry: PlanEntry): number {
  if (entry.enchant === null || entry.enchant.choice === null) {
    return 0;
  }
  return entry.enchant.choice.cost;
}

function addEntryPrice(total: number, entry: PlanEntry): number {
  return total + (entry.price || 0) + enchantCost(entry);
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
  const pick: PlanPick = { itemId: item.id };
  if (item.suffix) {
    pick.suffixName = item.suffix.name;
  }
  return pick;
}

function isForSale(candidate: Candidate): boolean {
  return candidate.buy !== undefined && candidate.buy.itemCost !== null;
}

function pickOfCandidate(candidate: Candidate): PlanPick {
  const pick = pickOf(candidate.item);
  if (candidate.buy && candidate.buy.enchant !== null) {
    pick.enchantId = candidate.buy.enchant.enchantId;
  }
  if (isForSale(candidate)) {
    pick.toBuy = true;
  }
  return pick;
}

function slotOfPick(character: Character, slotKey: string, item: Item): string | undefined {
  const plan = characterPlan(character);
  return pairKeys(slotKey).find(function holdsIt(key) {
    return holdsPick(plan, key, item);
  });
}

export function isPicked(character: Character, slotKey: string, item: Item): boolean {
  return slotOfPick(character, slotKey, item) !== undefined;
}

function waitsForEnchant(pick: PlanPick, item: Item, slotKey: string, character: Character): boolean {
  const snapshot = snapshotOf(character);
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (snapshot === null || slotDefinition === null) {
    return false;
  }
  const planned: PlannedPick = { slotDefinition: slotDefinition, pick: pick, item: item };
  return plannedEnchant(planned, copyOfPick(planned, NO_OFFERS, snapshot, character, state), NO_OFFERS, snapshot, state) !== null;
}

export function lacksEnchant(character: Character, slotKey: string, candidate: Candidate): boolean {
  if (!candidate.buy || candidate.buy.enchant === null) {
    return false;
  }
  const suggestedId = candidate.buy.enchant.enchantId;
  const pickedKey = slotOfPick(character, slotKey, candidate.item) || slotKey;
  return slotPicks(characterPlan(character), pickedKey).some(function isPickWithoutIt(pick) {
    return isSamePick(pick, candidate.item) && pick.enchantId !== suggestedId && !waitsForEnchant(pick, candidate.item, pickedKey, character);
  });
}

function withEnchantOf(picks: PlanPick[], candidate: Candidate): PlanPick[] {
  return picks.map(function enchantedPick(pick) {
    if (isSamePick(pick, candidate.item)) {
      return pickOfCandidate(candidate);
    }
    return pick;
  });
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

export function isPaired(options: UpgradeOptions | PairedUpgradeOptions): options is PairedUpgradeOptions {
  return "group" in options;
}

export function optionParts(options: UpgradeOptions | PairedUpgradeOptions): UpgradeOptions[] {
  if (isPaired(options)) {
    return options.parts;
  }
  return [options];
}

function isPickable(part: UpgradeOptions): boolean {
  return part.best.buy === undefined || !part.best.buy.worn;
}

function pickableParts(): UpgradeOptions[] {
  return state.upgradeOptions.flatMap(optionParts).filter(isPickable);
}

function savePlan(): void {
  saveSettings();
  redrawBuys();
}

export function addBestUpgrades(): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const plan = editablePlan(character);
  for (const part of pickableParts()) {
    const slotKey = part.slotDefinition.key;
    if (!isPicked(character, slotKey, part.best.item)) {
      addPick(plan, slotKey, pickOfCandidate(part.best));
    }
  }
  emptiedPlan.value = null;
  savePlan();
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
  savePlan();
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
  savePlan();
}

function changePicks(character: Character, slotKey: string, picks: PlanPick[]): void {
  emptiedPlan.value = null;
  setSlotPicks(editablePlan(character), slotKey, picks);
  savePlan();
}

function changePick(character: Character, slotKey: string, item: Item, pick: PlanPick): void {
  const plan = characterPlan(character);
  const pickedKey = slotOfPick(character, slotKey, item);
  if (pickedKey === undefined) {
    changePicks(character, slotKey, slotPicks(plan, slotKey).concat([pick]));
    return;
  }
  changePicks(character, pickedKey, withoutItem(slotPicks(plan, pickedKey), item));
}

export function togglePick(slotKey: string, item: Item): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  changePick(character, slotKey, item, pickOf(item));
}

export function toggleBuy(slotKey: string, candidate: Candidate): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  if (lacksEnchant(character, slotKey, candidate)) {
    const pickedKey = slotOfPick(character, slotKey, candidate.item) as string;
    changePicks(character, pickedKey, withEnchantOf(slotPicks(characterPlan(character), pickedKey), candidate));
    return;
  }
  changePick(character, slotKey, candidate.item, pickOfCandidate(candidate));
}

export function removePick(slotKey: string, item: Item): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const plan = editablePlan(character);
  setSlotPicks(plan, slotKey, withoutItem(slotPicks(plan, slotKey), item));
  savePlan();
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

function planEntry(slotDefinition: SlotDefinition, item: Item, place: Placement, enchant: PlannedEnchant | null, character: Character, snapshot: Snapshot): PlanEntry {
  const problem = reachProblem(item, snapshot, character, state);
  return {
    key: entryKey(slotDefinition.key, item),
    slotKey: slotDefinition.key,
    slotLabel: slotDefinition.label,
    item: item,
    kind: place.kind,
    source: place.source,
    price: entryPrice(place.kind, item, place.source, snapshot),
    enchant: enchant,
    offPathNote: reachNote(problem, item, snapshot),
    trainingNote: weaponTrainingText(item, snapshot),
    reputationNote: missingReputationText(item, snapshot, problem) || patternPlanNote(place.kind, place.source, snapshot)
  };
}

type SortedGroup = PlanGroup & { order: number; sortName: string };

function compareGroups(first: SortedGroup, second: SortedGroup): number {
  if (first.order !== second.order) {
    return first.order - second.order;
  }
  return first.sortName.localeCompare(second.sortName);
}

function plannedPicks(plan: Record<string, PlanPick[]>): PlannedPick[] {
  const planned: PlannedPick[] = [];
  for (const slotKey of Object.keys(plan)) {
    const slotDefinition = slotDefinitionByKey(slotKey);
    for (const pick of slotPicks(plan, slotKey)) {
      const item = pickedItem(pick);
      if (slotDefinition !== null && item !== null) {
        planned.push({ slotDefinition: slotDefinition, pick: pick, item: item });
      }
    }
  }
  return planned;
}

function isEnchanted(planned: PlannedPick): boolean {
  return planned.pick.enchantId !== undefined;
}

function offersForPicks(planned: PlannedPick[], character: Character, snapshot: Snapshot): EnchantOffer[] {
  if (!planned.some(isEnchanted)) {
    return [];
  }
  return enchantOffers(snapshot, character, state);
}

interface PickFinish {
  copy: OwnedVariant | null;
  enchant: PlannedEnchant | null;
}

function finishWith(planned: PlannedPick, offers: EnchantOffer[], character: Character, snapshot: Snapshot): PickFinish {
  const copy = copyOfPick(planned, offers, snapshot, character, state);
  return { copy: copy, enchant: plannedEnchant(planned, copy, offers, snapshot, state) };
}

function easiestFinish(planned: PlannedPick, offers: EnchantOffer[], character: Character, snapshot: Snapshot): PickFinish {
  const finish = finishWith(planned, countedOffers(offers, state.settings.usesOtherEnchanters), character, snapshot);
  if (finish.enchant === null || finish.enchant.choice !== null) {
    return finish;
  }
  return finishWith(planned, offers, character, snapshot);
}

export function planGroups(character: Character, snapshot: Snapshot): PlanGroup[] {
  const groups = new Map<string, SortedGroup>();
  const picks = plannedPicks(characterPlan(character));
  const allOffers = offersForPicks(picks, character, snapshot);
  const taken: EnchantChoice[] = [];
  for (const planned of picks) {
    const { copy, enchant } = easiestFinish(planned, offersLeft(allOffers, taken), character, snapshot);
    if (enchant !== null && enchant.choice !== null) {
      taken.push(enchant.choice);
    }
    const place = placement(planned.pick, planned.item, copy, snapshot, character, state);
    const group = groups.get(place.key) || { key: place.key, title: place.title, order: place.order, sortName: place.sortName, entries: [] };
    group.entries.push(planEntry(planned.slotDefinition, itemOfPick(planned, copy), place, enchant, character, snapshot));
    groups.set(place.key, group);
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

function craftAllHref(itemIds: number[]): string {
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
    hasUpgrades: pickableParts().length > 0,
    cost: planCost(groups, snapshot),
    groups: groups.map(function withCraftLink(group): PlanGroupView {
      return { key: group.key, title: group.title, entries: group.entries, showsCraftAll: group.key === "craft", craftAll: craftAll };
    })
  };
}

export function pruneGearPlan(character: Character, snapshot: Snapshot): string[] {
  const removedNames = prunePlans(character, snapshot, state);
  saveSettings();
  return removedNames;
}
