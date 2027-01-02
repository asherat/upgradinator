import "./legacy.ts";
import { isLimitWorn } from "./item-limits.ts";
import { HANDS, settledPicks } from "./plan-copies.ts";
import type { PlanOwner, SettledPick } from "./plan-copies.ts";
import { addPick, holdsPick, isWornAs, pickedItem, plannedPicks, setSlotPicks, slotPicks } from "./plan-picks.ts";
import type { PlannedPick, SpecPlans } from "./plan-picks.ts";
import { activeSpec, beatsWornItem, exactSlotGain, isKnownSpec, isTwoHanded, NO_WEAPON_PARTNERS, pairKeys, partnerGainOf, slotDefinitionByKey, specWithoutTalents, talentSpecsOf, weightsForSpec } from "./scoring.ts";
import type { WeaponPartners } from "./scoring.ts";
import type { Character, FolderData, Item, PlanPick, Snapshot } from "./types.ts";
import { weaponPartners } from "./upgrades.ts";

function itemAsOwned(pick: PlanPick, settled: SettledPick[]): Item | null {
  const found = settled.find(function isThisPick(other) {
    return other.planned.pick === pick;
  });
  return found?.item || pickedItem(pick);
}

function bestOneHandedPickGain(settled: SettledPick[], slotKey: string, owner: PlanOwner): number | null {
  let best: number | null = null;
  for (const { planned, item } of settled) {
    if (planned.slotDefinition.key === slotKey && !isTwoHanded(item)) {
      const gain = exactSlotGain(planned.slotDefinition, owner.snapshot, item, owner.weights);
      if (best === null || gain > best) {
        best = gain;
      }
    }
  }
  return best;
}

function higherGain(planned: number | null, suggested: number | null): number | null {
  if (planned === null || suggested === null) {
    return planned ?? suggested;
  }
  return Math.max(planned, suggested);
}

function isForOneHand(settled: SettledPick): boolean {
  return HANDS.indexOf(settled.planned.slotDefinition.key) !== -1 && !isTwoHanded(settled.item);
}

function partnersToWear(settled: SettledPick[], specKey: string, lookaheadLevels: number, owner: PlanOwner): WeaponPartners {
  if (!isTwoHanded(owner.snapshot.equipment.MAIN_HAND) || !settled.some(isForOneHand)) {
    return NO_WEAPON_PARTNERS;
  }
  const suggested = weaponPartners(owner.character, owner.snapshot, specKey, lookaheadLevels, owner.folder);
  return {
    mainHand: Math.max(0, higherGain(bestOneHandedPickGain(settled, "OFF_HAND", owner), suggested.mainHand) || 0),
    offHand: higherGain(bestOneHandedPickGain(settled, "MAIN_HAND", owner), suggested.offHand)
  };
}

interface PruneContext extends PlanOwner {
  partners: WeaponPartners;
  wornPicks: Set<PlanPick>;
}

function wornPicksOf(picks: PlannedPick[], snapshot: Snapshot): Set<PlanPick> {
  const worn = new Set<PlanPick>();
  for (const [slotKey, item] of Object.entries(snapshot.equipment)) {
    const ofItem = picks.filter(function isThisItem({ pick, slotDefinition }) {
      return item !== undefined && !worn.has(pick) && isWornAs(pick, item) && (!pick.secondCopy || slotDefinition.key === slotKey);
    });
    const planned = ofItem.find(function isInThisSlot(other) {
      return other.slotDefinition.key === slotKey;
    }) || ofItem[0];
    if (planned !== undefined) {
      worn.add(planned.pick);
    }
  }
  return worn;
}

function keptSlot(slotKey: string, pick: PlanPick, item: Item, context: PruneContext): string | null {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (context.wornPicks.has(pick) || slotDefinition === null) {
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

export function prunePlans(character: Character, snapshot: Snapshot, folder: FolderData, lookaheadLevels: number, usesOtherEnchanters: boolean): string[] {
  const plans: SpecPlans = character.plans || {};
  startFromPlanWithoutTalents(plans, character, snapshot);
  const removedNames: string[] = [];
  for (const specKey of Object.keys(plans).filter(isKnownSpec)) {
    const plan = plans[specKey];
    const owner: PlanOwner = { weights: weightsForSpec(character, snapshot, specKey), snapshot: snapshot, character: character, folder: folder, usesOtherEnchanters: usesOtherEnchanters };
    const planned = plannedPicks(plan);
    const settled = settledPicks(planned, owner);
    const context: PruneContext = Object.assign({ partners: partnersToWear(settled, specKey, lookaheadLevels, owner), wornPicks: wornPicksOf(planned, snapshot) }, owner);
    const moved: MovedPick[] = [];
    for (const slotKey of Object.keys(plan)) {
      const kept: PlanPick[] = [];
      for (const pick of slotPicks(plan, slotKey)) {
        const item = itemAsOwned(pick, settled);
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
