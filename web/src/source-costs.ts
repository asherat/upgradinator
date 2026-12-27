import { isCraftSource, materialSupply } from "./craft-access.ts";
import { marketCost } from "./crafting-plan.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import { isListed, unitCost } from "./prices.ts";
import { isQuestieConnected } from "./quest-access.ts";
import { questRequiredItems } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { meetsReputation } from "./reputations.ts";
import { isOnAuctionHouse, isWithinGoldLimit, obtainableSources } from "./sources.ts";
import { knowsRecipe } from "./state.ts";
import type { Character, CraftSource, FolderData, Item, ItemSource, QuestItem, Snapshot } from "./types.ts";

const questItemIndex = keyedCache<QuestItem[]>();

function questItemsOf(questId: number, folder: FolderData): QuestItem[] {
  if (!isQuestieConnected(folder.questie)) {
    return [];
  }
  const questie = folder.questie as QuestieDetails;
  const entries = entriesFor(questItemIndex, [questie]);
  let items = entries.get(questId);
  if (items === undefined) {
    items = questRequiredItems(questie, questId);
    entries.set(questId, items);
  }
  return items;
}

function questMaterialsCost(source: ItemSource, snapshot: Snapshot, folder: FolderData): number {
  if (source.questId === undefined) {
    return 0;
  }
  const supply = materialSupply(snapshot, folder);
  let total = 0;
  for (const required of questItemsOf(source.questId, folder)) {
    const price = marketCost(required.itemId, supply);
    if (price !== null) {
      total += price * required.count;
    }
  }
  return total;
}

function isQuestSource(source: ItemSource): boolean {
  return source.type === "quest";
}

function cheapestSourceCost(sources: ItemSource[], snapshot: Snapshot, folder: FolderData, cheapest: number | null): number | null {
  for (const source of sources) {
    const cost = sourceCost(source, snapshot, folder);
    if (cost !== null && (cheapest === null || cost < cheapest)) {
      cheapest = cost;
    }
  }
  return cheapest;
}

export function questMaterialsPrice(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  const cheapest = cheapestSourceCost(obtainableSources(item, snapshot, character, folder).filter(isQuestSource), snapshot, folder, null);
  if (cheapest === null || cheapest === 0) {
    return null;
  }
  return cheapest;
}

export function isFreeSource(source: ItemSource, snapshot: Snapshot, folder: FolderData): boolean {
  if (source.type === "quest") {
    return sourceCost(source, snapshot, folder) === 0;
  }
  return source.type === "drop";
}

export function sourceCost(source: ItemSource, snapshot: Snapshot, folder: FolderData): number | null {
  if (source.type === "quest") {
    return questMaterialsCost(source, snapshot, folder);
  }
  if (source.type === "vendor") {
    return source.price as number;
  }
  if (isCraftSource(source)) {
    const cost = averageMaterialCost(source, snapshot, folder);
    if (cost.missing > 0) {
      return null;
    }
    return cost.total + learningPrice(source);
  }
  return 0;
}

export function learningPrice(source: CraftSource): number {
  if (source.learning === undefined) {
    return 0;
  }
  return source.learning.price;
}

export function cheapestCost(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  let cheapest: number | null = null;
  if (!item.suffix && isListed(folder.tsm, item.id)) {
    cheapest = unitCost(folder.tsm, item.id);
  }
  return cheapestSourceCost(obtainableSources(item, snapshot, character, folder), snapshot, folder, cheapest);
}

interface Buy {
  source: ItemSource | null;
  cost: number;
}

function canBuyFrom(source: ItemSource, item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  if (isCraftSource(source)) {
    return knowsRecipe(snapshot, source.profession, source.recipeId);
  }
  return source.type === "vendor" && meetsReputation(item, snapshot, folder);
}

function otherWaysToBuy(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  if (item.randomSuffixes) {
    return [];
  }
  return obtainableSources(item, snapshot, character, folder).filter(function canBuyThere(source) {
    return canBuyFrom(source, item, snapshot, folder);
  });
}

export function cheapestAtAnyPrice(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Buy | null {
  const auctionPrice = unitCost(folder.tsm, item.id);
  if (auctionPrice === null || !isOnAuctionHouse(item, folder)) {
    return null;
  }
  let cheapest: Buy = { source: null, cost: auctionPrice };
  for (const source of otherWaysToBuy(item, snapshot, character, folder)) {
    const cost = sourceCost(source, snapshot, folder);
    if (cost !== null && cost < cheapest.cost) {
      cheapest = { source: source, cost: cost };
    }
  }
  return cheapest;
}

export function cheapestBuy(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Buy | null {
  const cheapest = cheapestAtAnyPrice(item, snapshot, character, folder);
  if (cheapest === null || !isWithinGoldLimit(cheapest.cost, character)) {
    return null;
  }
  return cheapest;
}

export function averageMaterialCost(source: CraftSource, snapshot: Snapshot, folder: FolderData): { total: number; missing: number } {
  let total = 0;
  let missing = 0;
  const supply = materialSupply(snapshot, folder);
  for (const reagent of source.reagents) {
    const price = marketCost(reagent.id, supply);
    if (price === null) {
      missing += 1;
    } else {
      total += price * reagent.quantity;
    }
  }
  return { total: total, missing: missing };
}
