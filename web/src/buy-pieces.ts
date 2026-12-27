import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import { INVENTORY_PLACES } from "./crafting-plan.ts";
import { ownedVariants, withoutEnchant } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { isWornOnce, pairKeyOf } from "./item-limits.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { inventoryInScope, sourceOfEachCopy } from "./owned-gear.ts";
import { isSamePick, pickedItem, slotPicks } from "./plan-pruning.ts";
import { unitCost } from "./prices.ts";
import { bestSuffixVariant, gainOverBaseline, itemScore, pairKeys } from "./scoring.ts";
import { isBuyableOnAuctionHouse, withAnySuffix } from "./sources.ts";
import type { FolderData, Item, ItemSource, PlanPick, Snapshot } from "./types.ts";
import { reachProblem, wearRejection, whenAvailable } from "./upgrades.ts";
import type { SlotSearch } from "./upgrades.ts";

export const PLACES_TO_FILL = 2;

type Holding = "auction" | "owned" | "planned" | "worn" | "worn-beside";

export interface Piece {
  item: Item;
  holding: Holding;
  isPlanned: boolean;
  isBound: boolean;
  itemCost: number | null;
  heldAt: ItemSource | null;
  wornFrom: number;
  value: number;
  bareValue: number;
  placesFilled: number;
}

export interface Stock {
  itemIds: Set<string>;
  copies: Map<number, OwnedVariant[]>;
}

interface Holds {
  holding: Holding;
  isBound: boolean;
  itemCost: number | null;
  heldAt: ItemSource | null;
  level: number;
}

export function valueOf(search: SlotSearch, item: Item): number {
  return gainOverBaseline(search.slotDefinition, search.snapshot, item, search.weights, 0);
}

function bareValueOf(search: SlotSearch, item: Item, value: number): number {
  const bare = withoutEnchant(item);
  if (bare === item) {
    return value;
  }
  return valueOf(search, bare);
}

function isOneOfTwoHands(item: Item, holding: Holding): boolean {
  return item.slot === "WEAPON" && (isWornOnce(item) || holding === "owned");
}

function placesFilledBy(search: SlotSearch, item: Item, holding: Holding): number {
  if (search.slotDefinition.pairedWith || (search.slotDefinition.key === "OFF_HAND" && isOneOfTwoHands(item, holding))) {
    return 1;
  }
  return PLACES_TO_FILL;
}

export function placeKeyOf(piece: Piece): string | Piece {
  if (isOneOfTwoHands(piece.item, piece.holding) && !isWornOnce(piece.item)) {
    return piece;
  }
  return pairKeyOf(piece.item);
}

function pieceOf(search: SlotSearch, item: Item, holds: Holds): Piece {
  const value = valueOf(search, item);
  return {
    item: item,
    holding: holds.holding,
    isPlanned: holds.holding === "planned",
    isBound: holds.isBound,
    itemCost: holds.itemCost,
    heldAt: holds.heldAt,
    wornFrom: Math.max(search.snapshot.level, holds.level),
    value: value,
    bareValue: bareValueOf(search, item, value),
    placesFilled: placesFilledBy(search, item, holds.holding)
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

function bestFirst(search: SlotSearch, copies: OwnedVariant[]): OwnedVariant[] {
  const slotKey = search.slotDefinition.key;
  function compareCopies(first: OwnedVariant, second: OwnedVariant): number {
    return itemScore(second.item, search.weights, slotKey) - itemScore(first.item, search.weights, slotKey) || Number(first.isBound) - Number(second.isBound);
  }
  return copies.slice().sort(compareCopies);
}

function wornCopies(search: SlotSearch, copies: OwnedVariant[]): OwnedVariant[] {
  const ordered = bestFirst(search, copies);
  if (search.slotDefinition.pairedWith || ordered[0].item.slot === "WEAPON") {
    return ordered;
  }
  return ordered.slice(0, 1);
}

function versionOf(search: SlotSearch, copy: OwnedVariant): Item {
  if (copy.item.suffix) {
    return copy.item;
  }
  return bestSuffixVariant(copy.item, search.weights, search.slotDefinition.key);
}

function ownedPieces(search: SlotSearch, copies: OwnedVariant[]): Piece[] {
  return wornCopies(search, copies).map(function ownedPiece(copy): Piece {
    return pieceOf(search, versionOf(search, copy), { holding: "owned", isBound: copy.isBound, itemCost: null, heldAt: copy.source, level: itemUsableLevel(copy.item, search.snapshot, search.folder) });
  });
}

function auctionPiece(search: SlotSearch, item: Item): Piece {
  return pieceOf(search, bestSuffixVariant(item, search.weights, search.slotDefinition.key), { holding: "auction", isBound: false, itemCost: unitCost(search.folder.tsm, item.id), heldAt: null, level: itemUsableLevel(item, search.snapshot, search.folder) });
}

function gettablePieces(search: SlotSearch, stock: Stock): Piece[] {
  const pieces: Piece[] = [];
  for (const item of window.FOREVER_ITEMS) {
    if (search.itemTypes.indexOf(item.slot) === -1) {
      continue;
    }
    const copies = copiesOf(search, item, stock);
    if ((copies.length === 0 && !isBuyableOnAuctionHouse(item, search.character, search.folder)) || wearRejection(search, item) !== null) {
      continue;
    }
    if (copies.length > 0) {
      pieces.push(...ownedPieces(search, copies));
    } else {
      pieces.push(auctionPiece(search, item));
    }
  }
  return pieces;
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
  if (picked === null || wearRejection(search, picked) !== null) {
    return;
  }
  const gettable = pieces.filter(function isThisPick(piece) {
    return isSamePick(pick, piece.item);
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
    pieces.push(pieceOf(search, item, { holding: "planned", isBound: false, itemCost: null, heldAt: null, level: level }));
  }
}

function wornPiece(search: SlotSearch, slotKey: string, holding: Holding): Piece[] {
  const item = search.snapshot.equipment[slotKey];
  if (!item) {
    return [];
  }
  return [pieceOf(search, item, { holding: holding, isBound: true, itemCost: null, heldAt: null, level: search.snapshot.level })];
}

function wornPieces(search: SlotSearch): Piece[] {
  const pieces = wornPiece(search, search.slotDefinition.key, "worn");
  if (search.slotDefinition.pairedWith) {
    return pieces.concat(wornPiece(search, search.slotDefinition.pairedWith, "worn-beside"));
  }
  return pieces;
}

function compareWornFrom(first: Piece, second: Piece): number {
  return first.wornFrom - second.wornFrom;
}

export function piecesFor(search: SlotSearch, stock: Stock): Piece[] {
  const pieces = gettablePieces(search, stock);
  for (const pick of plannedPicks(search)) {
    addPlannedPiece(search, pieces, pick);
  }
  return pieces.concat(wornPieces(search)).sort(compareWornFrom);
}
