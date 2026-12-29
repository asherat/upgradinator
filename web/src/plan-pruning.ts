import "./legacy.ts";
import { ownedItems, withEnchant } from "./enchants.ts";
import { isLimitWorn } from "./item-limits.ts";
import { activeSpec, beatsWornItem, bestOwnedVariant, exactSlotGain, isKnownSpec, isTwoHanded, itemWithSuffix, NO_WEAPON_PARTNERS, pairKeys, partnerGainOf, slotDefinitionByKey, specWithoutTalents, talentSpecsOf, weightsForSpec } from "./scoring.ts";
import type { WeaponPartners } from "./scoring.ts";
import { itemById } from "./item-catalog.ts";
import type { Character, FolderData, Item, PlanPick, Snapshot, Weights } from "./types.ts";

export type StoredPlan = Record<string, PlanPick[] | PlanPick>;

export type SpecPlans = Record<string, Record<string, PlanPick[]>>;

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

export function isSamePick(pick: PlanPick, item: Item): boolean {
  return pick.itemId === item.id && (pick.suffixName || "") === ((item.suffix && item.suffix.name) || "");
}

export function holdsPick(plan: StoredPlan, slotKey: string, item: Item): boolean {
  return slotPicks(plan, slotKey).some(function matches(pick) {
    return isSamePick(pick, item);
  });
}

export function addPick(plan: Record<string, PlanPick[]>, slotKey: string, pick: PlanPick): void {
  setSlotPicks(plan, slotKey, slotPicks(plan, slotKey).concat([pick]));
}

export function setSlotPicks(plan: Record<string, PlanPick[]>, slotKey: string, picks: PlanPick[]): void {
  if (picks.length === 0) {
    delete plan[slotKey];
  } else {
    plan[slotKey] = picks;
  }
}

function pickedVariant(pick: PlanPick): Item | null {
  const item = itemById(pick.itemId);
  if (item === null || !pick.suffixName) {
    return item;
  }
  for (const suffix of item.randomSuffixes || []) {
    if (suffix.name === pick.suffixName) {
      return itemWithSuffix(item, suffix);
    }
  }
  return null;
}

export interface PickOwner {
  weights: Weights;
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
}

export function pickedItem(pick: PlanPick): Item | null {
  const item = pickedVariant(pick);
  if (item === null) {
    return null;
  }
  return withEnchant(item, pick.enchantId || 0);
}

export function pickAsOwned(pick: PlanPick, slotKey: string, owner: PickOwner): Item | null {
  const item = pickedItem(pick);
  if (item === null || pick.enchantId !== undefined) {
    return item;
  }
  const copies = ownedItems(itemById(pick.itemId) as Item, owner.snapshot, owner.character, owner.folder).filter(function isPicked(copy) {
    return isSamePick(pick, copy);
  });
  return bestOwnedVariant(item, [item].concat(copies), owner.weights, slotKey);
}

function bestOneHandedPickGain(plan: Record<string, PlanPick[]>, slotKey: string, owner: PickOwner): number | null {
  const slotDefinition = slotDefinitionByKey(slotKey);
  let best: number | null = null;
  for (const pick of slotPicks(plan, slotKey)) {
    const item = pickAsOwned(pick, slotKey, owner);
    if (slotDefinition !== null && item !== null && !isTwoHanded(item)) {
      const gain = exactSlotGain(slotDefinition, owner.snapshot, item, owner.weights);
      if (best === null || gain > best) {
        best = gain;
      }
    }
  }
  return best;
}

function plannedPartners(plan: Record<string, PlanPick[]>, owner: PickOwner): WeaponPartners {
  if (!isTwoHanded(owner.snapshot.equipment.MAIN_HAND)) {
    return NO_WEAPON_PARTNERS;
  }
  return { mainHand: Math.max(0, bestOneHandedPickGain(plan, "OFF_HAND", owner) || 0), offHand: bestOneHandedPickGain(plan, "MAIN_HAND", owner) };
}

interface PruneContext extends PickOwner {
  partners: WeaponPartners;
}

function isWorn(pick: PlanPick, snapshot: Snapshot): boolean {
  return Object.values(snapshot.equipment).some(function isThisPick(worn) {
    return worn !== undefined && worn.id === pick.itemId && (!pick.suffixName || isSamePick(pick, worn));
  });
}

function keptSlot(slotKey: string, pick: PlanPick, item: Item, context: PruneContext): string | null {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (isWorn(pick, context.snapshot) || slotDefinition === null) {
    return null;
  }
  const partnerGain = partnerGainOf(slotDefinition, context.snapshot, item, context.partners);
  if (partnerGain === null) {
    return null;
  }
  return upgradedSlot(slotKey, item, context, partnerGain);
}

function canBeWornIn(slotKey: string, item: Item, snapshot: Snapshot): boolean {
  const slotDefinition = slotDefinitionByKey(slotKey);
  return slotDefinition !== null && !isLimitWorn(item, slotDefinition, snapshot);
}

function upgradedSlot(slotKey: string, item: Item, context: PruneContext, partnerGain: number): string | null {
  for (const key of pairKeys(slotKey)) {
    if (canBeWornIn(key, item, context.snapshot) && beatsWornItem(key, item, context.weights, context.snapshot, partnerGain)) {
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

function startFromPlanWithoutTalents(plans: SpecPlans, character: Character, snapshot: Snapshot): void {
  const earlierPlan = plans[specWithoutTalents(snapshot.className)];
  const hasOwnPlan = talentSpecsOf(snapshot).some(function hasPlan(specKey) {
    return plans[specKey] !== undefined;
  });
  if (earlierPlan !== undefined && !hasOwnPlan) {
    plans[activeSpec(character, snapshot)] = Object.assign({}, earlierPlan);
  }
}

export function prunePlans(character: Character, snapshot: Snapshot, folder: FolderData): string[] {
  const plans: SpecPlans = character.plans || {};
  startFromPlanWithoutTalents(plans, character, snapshot);
  const removedNames: string[] = [];
  for (const specKey of Object.keys(plans).filter(isKnownSpec)) {
    const plan = plans[specKey];
    const owner: PickOwner = { weights: weightsForSpec(character, snapshot, specKey), snapshot: snapshot, character: character, folder: folder };
    const context: PruneContext = Object.assign({ partners: plannedPartners(plan, owner) }, owner);
    const moved: MovedPick[] = [];
    for (const slotKey of Object.keys(plan)) {
      const kept: PlanPick[] = [];
      for (const pick of slotPicks(plan, slotKey)) {
        const item = pickAsOwned(pick, slotKey, owner);
        if (item === null) {
          kept.push(pick);
          continue;
        }
        const slot = keptSlot(slotKey, pick, item, context);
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
  return removedNames;
}
