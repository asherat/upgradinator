import "./legacy.ts";
import { withEnchant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { itemWithSuffix, slotDefinitionByKey } from "./scoring.ts";
import type { Item, PlanPick, SlotDefinition } from "./types.ts";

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

export function isVersionOfPick(pick: PlanPick, item: Item): boolean {
  return pick.itemId === item.id && (!pick.suffixName || isSamePick(pick, item));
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

export function pickedItem(pick: PlanPick): Item | null {
  const item = pickedVariant(pick);
  if (item === null) {
    return null;
  }
  return withEnchant(item, pick.enchantId || 0);
}

export interface PlannedPick {
  slotDefinition: SlotDefinition;
  pick: PlanPick;
  item: Item;
}

export function plannedPicks(plan: StoredPlan): PlannedPick[] {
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
