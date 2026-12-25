import "./legacy.ts";
import { isTwoHanded, replacedSlotKeys } from "./scoring.ts";
import type { Item, SlotDefinition, Snapshot } from "./types.ts";

export interface ItemLimits {
  categories: Record<string, number>;
  unique: number[];
}

function itemLimits(): ItemLimits {
  return window.FOREVER_ITEM_LIMITS || { categories: {}, unique: [] };
}

function limitCategoryOf(item: Item): number | null {
  return itemLimits().categories[item.id] || null;
}

export function pairKeyOf(item: Item): string {
  const category = limitCategoryOf(item);
  if (category === null) {
    return item.name;
  }
  return "limit category " + category;
}

export function isWornOnce(item: Item): boolean {
  return limitCategoryOf(item) !== null || itemLimits().unique.indexOf(item.id) !== -1;
}

export function isLimitWorn(item: Item, slotDefinition: SlotDefinition, snapshot: Snapshot): boolean {
  const category = limitCategoryOf(item);
  if (category === null) {
    return false;
  }
  const replaced = replacedSlotKeys(slotDefinition, isTwoHanded(item));
  return Object.keys(snapshot.equipment).some(function isWornElsewhere(slotKey) {
    const worn = snapshot.equipment[slotKey];
    return Boolean(worn) && replaced.indexOf(slotKey) === -1 && limitCategoryOf(worn as Item) === category;
  });
}
