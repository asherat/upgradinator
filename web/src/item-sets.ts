import "./legacy.ts";
import { exactSlotGain, isTwoHanded, slotDefinitionByKey } from "./scoring.ts";
import type { Equipment, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";

export interface BrokenSet {
  name: string;
  worn: number;
}

const TWO_HANDED_SLOTS = ["MAIN_HAND", "OFF_HAND"];

function setIdOf(itemId: number): number | null {
  const setId = ((window.FOREVER_ITEM_SETS || { items: {} }).items || {})[String(itemId)];
  if (setId === undefined) {
    return null;
  }
  return setId;
}

function setFacts(setId: number): [string, number[]] | null {
  return ((window.FOREVER_ITEM_SETS || { sets: {} }).sets || {})[String(setId)] || null;
}

function wornIds(equipment: Equipment, slotKeys: string[]): Set<number> {
  const ids = new Set<number>();
  for (const slotKey of slotKeys) {
    const worn = equipment[slotKey];
    if (worn) {
      ids.add(worn.id);
    }
  }
  return ids;
}

export function wornSetCounts(equipment: Equipment): Map<number, number> {
  const counts = new Map<number, number>();
  for (const itemId of wornIds(equipment, Object.keys(equipment))) {
    const setId = setIdOf(itemId);
    if (setId !== null) {
      counts.set(setId, (counts.get(setId) || 0) + 1);
    }
  }
  return counts;
}

function losesBonus(thresholds: number[], worn: number, removed: number): boolean {
  return thresholds.some(function isLost(threshold) {
    return threshold <= worn && threshold > worn - removed;
  });
}

export function brokenSet(item: Item, replacedSlotKeys: string[], equipment: Equipment): BrokenSet | null {
  const ownSet = setIdOf(item.id);
  const removed = new Map<number, number>();
  for (const itemId of wornIds(equipment, replacedSlotKeys)) {
    const setId = setIdOf(itemId);
    if (setId !== null && setId !== ownSet) {
      removed.set(setId, (removed.get(setId) || 0) + 1);
    }
  }
  const counts = wornSetCounts(equipment);
  for (const [setId, count] of removed) {
    const facts = setFacts(setId);
    const worn = counts.get(setId) || 0;
    if (facts !== null && losesBonus(facts[1], worn, count)) {
      return { name: facts[0], worn: worn };
    }
  }
  return null;
}

function beatsWornItem(slotKey: string, item: Item, snapshot: Snapshot, weights: Weights): boolean {
  const slotDefinition = slotDefinitionByKey(slotKey);
  return slotDefinition !== null && exactSlotGain(slotDefinition, snapshot, item, weights) > 0;
}

function replaceableSlots(item: Item, slotDefinition: SlotDefinition, snapshot: Snapshot, weights: Weights): string[][] {
  if (isTwoHanded(item)) {
    return [TWO_HANDED_SLOTS];
  }
  if (!slotDefinition.pairedWith) {
    return [[slotDefinition.key]];
  }
  const beaten = [slotDefinition.key, slotDefinition.pairedWith].filter(function isBeaten(slotKey) {
    return beatsWornItem(slotKey, item, snapshot, weights);
  });
  if (beaten.length === 0) {
    return [[slotDefinition.key]];
  }
  return beaten.map(function alone(slotKey) {
    return [slotKey];
  });
}

export function setBreakOf(item: Item, slotDefinition: SlotDefinition, snapshot: Snapshot, weights: Weights): BrokenSet | null {
  let first: BrokenSet | null = null;
  for (const slotKeys of replaceableSlots(item, slotDefinition, snapshot, weights)) {
    const broken = brokenSet(item, slotKeys, snapshot.equipment);
    if (broken === null) {
      return null;
    }
    if (first === null) {
      first = broken;
    }
  }
  return first;
}
