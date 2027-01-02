import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import { INVENTORY_PLACES } from "./crafting-plan.ts";
import { ownedVariants, withoutEnchant } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { usableLevelIn } from "./item-levels.ts";
import { inventoryInScope, sourceOfEachCopy } from "./owned-gear.ts";
import { isSamePick, pickedItem, slotPicks } from "./plan-picks.ts";
import { bestSuffixVariant, gainOverBaseline, pairedSlotOf, pairKeys } from "./scoring.ts";
import { cheapestAtAnyPrice } from "./source-costs.ts";
import { isWithinGoldLimit, withAnySuffix } from "./sources.ts";
import type { FolderData, Item, ItemSource, PlanPick, Snapshot } from "./types.ts";
import { reachProblem, wearRejection, whenAvailable } from "./upgrades.ts";
import type { SlotSearch } from "./upgrades.ts";

type Holding = "auction" | "owned" | "planned" | "worn";

export interface Piece {
  item: Item;
  holding: Holding;
  isPlanned: boolean;
  isBound: boolean;
  itemCost: number | null;
  source: ItemSource | null;
  copy: OwnedVariant | null;
  wornFrom: number;
  value: number;
}

export interface Stock {
  itemIds: Set<string>;
  copies: Map<number, OwnedVariant[]>;
}

interface Holds {
  holding: Holding;
  isBound: boolean;
  itemCost: number | null;
  source: ItemSource | null;
  copy?: OwnedVariant;
  level: number;
}

function pieceOf(search: SlotSearch, item: Item, holds: Holds): Piece {
  return {
    item: item,
    holding: holds.holding,
    isPlanned: false,
    isBound: holds.isBound,
    itemCost: holds.itemCost,
    source: holds.source,
    copy: holds.copy || null,
    wornFrom: Math.max(search.snapshot.level, holds.level),
    value: gainOverBaseline(search.slotDefinition, search.snapshot, item, search.weights, 0)
  };
}

export function stockOf(snapshot: Snapshot, folder: FolderData): Stock {
  const itemIds = new Set<string>();
  for (const holder of inventoryInScope(snapshot, folder)) {
    for (const place of INVENTORY_PLACES) {
      for (const itemId of Object.keys(holder[place])) {
        itemIds.add(itemId);
      }
    }
  }
  return { itemIds: itemIds, copies: new Map() };
}

function readCopies(search: SlotSearch, item: Item): OwnedVariant[] {
  const copies = ownedVariants(item, search.snapshot, search.character, search.folder);
  if (copies.length > 0) {
    return copies;
  }
  return sourceOfEachCopy(item, search.snapshot, search.character, search.folder).map(function unreadCopy(source): OwnedVariant {
    return { item: item, isBound: isBoundWhenGot(item), source: source };
  });
}

function copiesOf(search: SlotSearch, item: Item, stock: Stock): OwnedVariant[] {
  if (!stock.itemIds.has(String(item.id))) {
    return [];
  }
  let copies = stock.copies.get(item.id);
  if (copies === undefined) {
    copies = readCopies(search, item);
    stock.copies.set(item.id, copies);
  }
  return copies;
}

function versionOf(search: SlotSearch, copy: OwnedVariant): Item {
  if (copy.item.suffix) {
    return copy.item;
  }
  return bestSuffixVariant(copy.item, search.weights, search.slotDefinition.key);
}

function ownedPieces(search: SlotSearch, copies: OwnedVariant[]): Piece[] {
  return copies.map(function ownedPiece(copy): Piece {
    return pieceOf(search, versionOf(search, copy), { holding: "owned", isBound: copy.isBound, itemCost: null, source: copy.source, copy: copy, level: usableLevelIn(search.slotDefinition, copy.item, search.snapshot, search.folder) });
  });
}

function auctionPieces(search: SlotSearch, item: Item): Piece[] {
  const buy = cheapestAtAnyPrice(item, search.snapshot, search.character, search.folder);
  if (buy === null) {
    return [];
  }
  return [pieceOf(search, bestSuffixVariant(item, search.weights, search.slotDefinition.key), { holding: "auction", isBound: false, itemCost: buy.cost, source: buy.source, level: usableLevelIn(search.slotDefinition, item, search.snapshot, search.folder) })];
}

function searchesOf(search: SlotSearch): SlotSearch[] {
  const beside = pairedSlotOf(search.slotDefinition);
  if (beside === null) {
    return [search];
  }
  return [search, Object.assign({}, search, { slotDefinition: beside })];
}

function canBeWorn(searches: SlotSearch[], item: Item): boolean {
  return searches.some(function fitsSlot(search) {
    return wearRejection(search, item) === null;
  });
}

function gettablePieces(search: SlotSearch, stock: Stock): Piece[] {
  const searches = searchesOf(search);
  return window.FOREVER_ITEMS.filter(function isWearable(item) {
    return canBeWorn(searches, item);
  }).flatMap(function piecesOf(item) {
    const copies = copiesOf(search, item, stock);
    if (copies.length > 0) {
      return ownedPieces(search, copies);
    }
    return auctionPieces(search, item);
  });
}

function levelOfPick(search: SlotSearch, pick: Item): number | null {
  const item = withAnySuffix(pick);
  if (reachProblem(item, search.snapshot, search.character, search.folder) !== null) {
    return null;
  }
  const available = whenAvailable(search, item, item);
  if (available === null) {
    return null;
  }
  return available.level;
}

function plannedPicks(search: SlotSearch): PlanPick[] {
  const plan = (search.character.plans || {})[search.specKey] || {};
  return pairKeys(search.slotDefinition.key).flatMap(function picksIn(slotKey) {
    return slotPicks(plan, slotKey);
  });
}

function addPlannedPiece(search: SlotSearch, pieces: Piece[], pick: PlanPick): void {
  const picked = pickedItem(pick);
  if (picked === null || !canBeWorn(searchesOf(search), picked)) {
    return;
  }
  const gettable = pieces.filter(function isThisPick(piece) {
    return isSamePick(pick, piece.item) && isWithinGoldLimit(piece.itemCost, search.character);
  });
  for (const piece of gettable) {
    piece.isPlanned = true;
  }
  if (gettable.length > 0) {
    return;
  }
  const item = withoutEnchant(picked);
  const level = levelOfPick(search, item);
  if (level !== null) {
    pieces.push(pieceOf(search, item, { holding: "planned", isBound: isBoundWhenGot(item), itemCost: null, source: null, level: level }));
  }
}

function wornPiece(search: SlotSearch, slotKey: string): Piece[] {
  const item = search.snapshot.equipment[slotKey];
  if (!item) {
    return [];
  }
  return [pieceOf(search, item, { holding: "worn", isBound: true, itemCost: null, source: null, level: search.snapshot.level })];
}

function wornPieces(search: SlotSearch): Piece[] {
  return pairKeys(search.slotDefinition.key).flatMap(function wornIn(slotKey) {
    return wornPiece(search, slotKey);
  });
}

export function piecesFor(search: SlotSearch, stock: Stock): Piece[] {
  const pieces = gettablePieces(search, stock);
  for (const pick of plannedPicks(search)) {
    addPlannedPiece(search, pieces, pick);
  }
  return pieces.concat(wornPieces(search));
}
