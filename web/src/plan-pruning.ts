import "./legacy.ts";
import { isLimitWorn } from "./item-limits.ts";
import { itemOfPick } from "./plan-copies.ts";
import type { PlanOwner } from "./plan-copies.ts";
import { addPick, holdsPick, isSamePick, pickedItem, plannedPicks, setSlotPicks, slotPicks } from "./plan-picks.ts";
import type { PlannedPick, SpecPlans } from "./plan-picks.ts";
import { activeSpec, beatsWornItem, exactSlotGain, isKnownSpec, isTwoHanded, NO_WEAPON_PARTNERS, pairKeys, partnerGainOf, slotDefinitionByKey, specWithoutTalents, talentSpecsOf, weightsForSpec } from "./scoring.ts";
import type { WeaponPartners } from "./scoring.ts";
import type { Character, FolderData, Item, PlanPick, Snapshot } from "./types.ts";

type ItemsOfPicks = Map<PlanPick, Item>;

function itemsAsOwned(picks: PlannedPick[], owner: PlanOwner): ItemsOfPicks {
  return new Map(picks.map(function withItem(planned): [PlanPick, Item] {
    return [planned.pick, itemOfPick(planned, picks, owner)];
  }));
}

function bestOneHandedPickGain(picks: PlannedPick[], items: ItemsOfPicks, slotKey: string, owner: PlanOwner): number | null {
  let best: number | null = null;
  for (const { slotDefinition, pick } of picks) {
    const item = items.get(pick) as Item;
    if (slotDefinition.key === slotKey && !isTwoHanded(item)) {
      const gain = exactSlotGain(slotDefinition, owner.snapshot, item, owner.weights);
      if (best === null || gain > best) {
        best = gain;
      }
    }
  }
  return best;
}

function plannedPartners(picks: PlannedPick[], items: ItemsOfPicks, owner: PlanOwner): WeaponPartners {
  if (!isTwoHanded(owner.snapshot.equipment.MAIN_HAND)) {
    return NO_WEAPON_PARTNERS;
  }
  return { mainHand: Math.max(0, bestOneHandedPickGain(picks, items, "OFF_HAND", owner) || 0), offHand: bestOneHandedPickGain(picks, items, "MAIN_HAND", owner) };
}

interface PruneContext extends PlanOwner {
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

export function prunePlans(character: Character, snapshot: Snapshot, folder: FolderData, usesOtherEnchanters: boolean): string[] {
  const plans: SpecPlans = character.plans || {};
  startFromPlanWithoutTalents(plans, character, snapshot);
  const removedNames: string[] = [];
  for (const specKey of Object.keys(plans).filter(isKnownSpec)) {
    const plan = plans[specKey];
    const owner: PlanOwner = { weights: weightsForSpec(character, snapshot, specKey), snapshot: snapshot, character: character, folder: folder, usesOtherEnchanters: usesOtherEnchanters };
    const picks = plannedPicks(plan);
    const items = itemsAsOwned(picks, owner);
    const context: PruneContext = Object.assign({ partners: plannedPartners(picks, items, owner) }, owner);
    const moved: MovedPick[] = [];
    for (const slotKey of Object.keys(plan)) {
      const kept: PlanPick[] = [];
      for (const pick of slotPicks(plan, slotKey)) {
        const item = items.get(pick) || pickedItem(pick);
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
