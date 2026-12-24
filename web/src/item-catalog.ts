import "./legacy.ts";
import { craftingAndPatternItemIds, itemIdsThatCantBeHad } from "./crafting-plan.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import type { FolderData, Item, ItemScan, QuestieItemDetail } from "./types.ts";

const itemIndex = keyedCache<Item>();

export function itemById(itemId: number): Item | null {
  const items = entriesFor(itemIndex, [window.FOREVER_ITEMS]);
  if (items.size === 0) {
    for (const item of window.FOREVER_ITEMS) {
      items.set(item.id, item);
    }
  }
  return items.get(itemId) || null;
}

export function itemName(itemId: number): string {
  const item = itemById(itemId);
  if (item === null) {
    return "item " + itemId;
  }
  return item.name;
}

export function gearQuestieQuestIds(): number[] {
  const questIds = new Set<number>();
  for (const item of window.FOREVER_ITEMS) {
    for (const source of item.sources || []) {
      if (source.type === "quest") {
        questIds.add(source.questId as number);
      }
    }
  }
  for (const dungeon of window.FOREVER_DUNGEONS) {
    for (const questId of dungeon.questIds) {
      questIds.add(questId);
    }
  }
  return Array.from(questIds);
}

export function gearQuestieItemIds(): number[] {
  const itemIds = new Set<number>(craftingAndPatternItemIds());
  for (const item of window.FOREVER_ITEMS) {
    itemIds.add(item.id);
    for (const source of item.sources || []) {
      for (const reagent of (source.reagents || []) as { id: number }[]) {
        itemIds.add(reagent.id);
      }
    }
  }
  return Array.from(itemIds);
}

export function itemsInGame(items: Item[], scan: ItemScan | undefined, laterItemIds: number[] | undefined): Item[] {
  const leftOut = new Set(itemIdsThatCantBeHad(scan, laterItemIds));
  return items.filter(function isInGame(item) {
    return !leftOut.has(item.id);
  });
}

export function questieDetail(item: Item, folder: FolderData): QuestieItemDetail | null {
  if (folder.questie === null) {
    return null;
  }
  return folder.questie.items[item.id] || null;
}
