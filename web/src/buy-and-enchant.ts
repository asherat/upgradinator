import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import { INVENTORY_PLACES } from "./crafting-plan.ts";
import { enchantOffers, enchantOptions, offersForSlot } from "./enchant-options.ts";
import type { EnchantOffer, SlotOffers } from "./enchant-options.ts";
import { ownedVariants, withoutEnchant } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { pairKeyOf } from "./item-limits.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { inventoryInScope, ownedSources } from "./owned-gear.ts";
import { isSamePick, pickedItem, slotPicks } from "./plan-pruning.ts";
import { COPPER_PER_GOLD, unitCost } from "./prices.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { bestSuffixVariant, gainOverBaseline, hasSlotShare, isTwoHanded, isWorthwhileGain, itemScore, oneDecimal, pairKeys } from "./scoring.ts";
import { isBuyableOnAuctionHouse, isWithinGoldLimit } from "./sources.ts";
import type { BuyDetails, Candidate, Character, EnchantChoice, FolderData, Item, PlanPick, Snapshot } from "./types.ts";
import { compareCandidates, fitsOneHandOnly, gainOverWorn, reachProblem, sharedBaseline, wearRejection, whenAvailable } from "./upgrades.ts";
import type { CandidateFinder, SlotSearch } from "./upgrades.ts";

const REPLACED_FROM_SHARE = 0.1;
const CHEAP_BELOW = COPPER_PER_GOLD;
const COSTLY_ABOVE = 10 * COPPER_PER_GOLD;
const LEVELS_WHEN_CHEAP = 1;
const LEVELS_NEEDED = 3;
const LEVELS_WHEN_COSTLY = 6;
const PLACES_TO_FILL = 2;
const ANY_ENCHANT_VALUE = Infinity;

type Holding = "auction" | "owned" | "planned" | "worn" | "worn-beside";

const LISTED_HOLDINGS: Holding[] = ["auction", "owned", "worn"];

interface Piece {
  item: Item;
  holding: Holding;
  isPlanned: boolean;
  isBound: boolean;
  itemCost: number | null;
  wornFrom: number;
  value: number;
  bareValue: number;
  placesFilled: number;
}

interface Outfit {
  item: Item;
  enchant: EnchantChoice | null;
  replacedAt: number | null;
}

interface SlotMarket {
  search: SlotSearch;
  enchants: SlotOffers;
  pieces: Piece[];
  outfits: Map<Piece, Outfit | null>;
  worthBuying: Map<Piece, boolean>;
}

interface Holds {
  holding: Holding;
  isBound: boolean;
  itemCost: number | null;
  level: number;
}

function valueOf(search: SlotSearch, item: Item): number {
  return gainOverBaseline(search.slotDefinition, search.snapshot, item, search.weights, 0);
}

function bareValueOf(search: SlotSearch, item: Item, value: number): number {
  const bare = withoutEnchant(item);
  if (bare === item) {
    return value;
  }
  return valueOf(search, bare);
}

function placesFilledBy(search: SlotSearch, item: Item): number {
  const fillsOtherHand = search.slotDefinition.key === "OFF_HAND" && item.slot === "WEAPON" && fitsOneHandOnly(item, search.snapshot, search.character, search.folder);
  if (search.slotDefinition.pairedWith || fillsOtherHand) {
    return 1;
  }
  return PLACES_TO_FILL;
}

function pieceOf(search: SlotSearch, item: Item, holds: Holds): Piece {
  const value = valueOf(search, item);
  return {
    item: item,
    holding: holds.holding,
    isPlanned: holds.holding === "planned",
    isBound: holds.isBound,
    itemCost: holds.itemCost,
    wornFrom: Math.max(search.snapshot.level, holds.level),
    value: value,
    bareValue: bareValueOf(search, item, value),
    placesFilled: placesFilledBy(search, item)
  };
}

function bestCopy(search: SlotSearch, item: Item): OwnedVariant {
  const slotKey = search.slotDefinition.key;
  const copies = ownedVariants(item, search.snapshot, search.character, search.folder);
  if (copies.length === 0) {
    return { item: bestSuffixVariant(item, search.weights, slotKey), isBound: isBoundWhenGot(item) };
  }
  return copies.reduce(function betterCopy(best, copy) {
    const gain = itemScore(copy.item, search.weights, slotKey) - itemScore(best.item, search.weights, slotKey);
    if (gain > 0 || (gain === 0 && best.isBound)) {
      return copy;
    }
    return best;
  });
}

function ownedPiece(search: SlotSearch, item: Item): Piece {
  const copy = bestCopy(search, item);
  return pieceOf(search, copy.item, { holding: "owned", isBound: copy.isBound, itemCost: null, level: itemUsableLevel(item, search.snapshot, search.folder) });
}

function auctionPiece(search: SlotSearch, item: Item): Piece {
  return pieceOf(search, bestSuffixVariant(item, search.weights, search.slotDefinition.key), { holding: "auction", isBound: false, itemCost: unitCost(search.folder.tsm, item.id), level: itemUsableLevel(item, search.snapshot, search.folder) });
}

function heldItemIds(snapshot: Snapshot, folder: FolderData): Set<string> {
  const itemIds = new Set<string>();
  for (const holder of inventoryInScope(snapshot, folder)) {
    for (const place of INVENTORY_PLACES) {
      for (const itemId of Object.keys(holder[place])) {
        itemIds.add(itemId);
      }
    }
  }
  return itemIds;
}

function gettablePieces(search: SlotSearch, heldIds: Set<string>): Piece[] {
  const pieces: Piece[] = [];
  for (const item of window.FOREVER_ITEMS) {
    if (search.itemTypes.indexOf(item.slot) === -1) {
      continue;
    }
    const isOwned = heldIds.has(String(item.id)) && ownedSources(item, search.snapshot, search.character, search.folder).length > 0;
    if ((!isOwned && !isBuyableOnAuctionHouse(item, search.character, search.folder)) || wearRejection(search, item) !== null) {
      continue;
    }
    if (isOwned) {
      pieces.push(ownedPiece(search, item));
    } else {
      pieces.push(auctionPiece(search, item));
    }
  }
  return pieces;
}

function levelOfPick(search: SlotSearch, item: Item): number | null {
  if (item.suffix && isBuyableOnAuctionHouse(itemById(item.id) as Item, search.character, search.folder)) {
    return itemUsableLevel(item, search.snapshot, search.folder);
  }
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
  const item = pickedItem(pick);
  if (item === null || wearRejection(search, item) !== null) {
    return;
  }
  const gettable = pieces.find(function isThisPick(piece) {
    return isSamePick(pick, piece.item);
  });
  if (gettable !== undefined) {
    gettable.isPlanned = true;
    gettable.value = Math.max(gettable.value, valueOf(search, item));
    return;
  }
  const level = levelOfPick(search, item);
  if (level !== null) {
    pieces.push(pieceOf(search, item, { holding: "planned", isBound: false, itemCost: null, level: level }));
  }
}

function wornPiece(search: SlotSearch, slotKey: string, holding: Holding): Piece[] {
  const item = search.snapshot.equipment[slotKey];
  if (!item) {
    return [];
  }
  return [pieceOf(search, item, { holding: holding, isBound: true, itemCost: null, level: search.snapshot.level })];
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

function piecesFor(search: SlotSearch, heldIds: Set<string>): Piece[] {
  const pieces = gettablePieces(search, heldIds);
  for (const pick of plannedPicks(search)) {
    addPlannedPiece(search, pieces, pick);
  }
  return pieces.concat(wornPieces(search)).sort(compareWornFrom);
}

function slotMarket(slotSearch: SlotSearch, offers: EnchantOffer[], heldIds: Set<string>): SlotMarket {
  const search = Object.assign({}, slotSearch, { maximumLevel: MAX_CHARACTER_LEVEL });
  return { search: search, enchants: offersForSlot(search.slotDefinition, offers, search.weights), pieces: piecesFor(search, heldIds), outfits: new Map(), worthBuying: new Map() };
}

function levelsNeeded(cost: number): number {
  if (cost < CHEAP_BELOW) {
    return LEVELS_WHEN_CHEAP;
  }
  if (cost <= COSTLY_ABOVE) {
    return LEVELS_NEEDED;
  }
  return LEVELS_WHEN_COSTLY;
}

function isWorthItsPrice(piece: Piece, cost: number, replacedAt: number | null, character: Character): boolean {
  return isWithinGoldLimit(cost, character) && (replacedAt === null || replacedAt - piece.wornFrom >= levelsNeeded(cost));
}

function costsNothingMore(piece: Piece): boolean {
  return piece.holding !== "auction" || piece.isPlanned;
}

function scoreOf(market: SlotMarket, item: Item): number {
  return itemScore(item, market.search.weights, market.search.slotDefinition.key);
}

function levelReplacedWith(market: SlotMarket, piece: Piece, item: Item): number | null {
  return levelReplaced(market, piece, valueOf(market.search, item) - piece.bareValue, scoreOf(market, item));
}

function isBeatenAtOnce(market: SlotMarket, piece: Piece): boolean {
  const replacedAt = levelReplaced(market, piece, ANY_ENCHANT_VALUE, scoreOf(market, piece.item) + market.enchants.mostAdded);
  return replacedAt !== null && replacedAt <= piece.wornFrom;
}

function enchantedOutfit(market: SlotMarket, piece: Piece): Outfit | null {
  if (isBeatenAtOnce(market, piece)) {
    return null;
  }
  const search = market.search;
  const enchantable = { item: piece.item, slotDefinition: search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom };
  for (const option of enchantOptions(enchantable, market.enchants.offers, search.weights, search.snapshot)) {
    const replacedAt = levelReplacedWith(market, piece, option.item);
    if (isWorthItsPrice(piece, (piece.itemCost || 0) + option.choice.cost, replacedAt, search.character)) {
      return { item: option.item, enchant: option.choice, replacedAt: replacedAt };
    }
  }
  return null;
}

function plainOutfit(market: SlotMarket, piece: Piece): Outfit | null {
  const replacedAt = levelReplacedWith(market, piece, piece.item);
  if (costsNothingMore(piece) || isWorthItsPrice(piece, piece.itemCost || 0, replacedAt, market.search.character)) {
    return { item: piece.item, enchant: null, replacedAt: replacedAt };
  }
  return null;
}

function bestOutfit(market: SlotMarket, piece: Piece): Outfit | null {
  let outfit = market.outfits.get(piece);
  if (outfit === undefined) {
    outfit = enchantedOutfit(market, piece) || plainOutfit(market, piece);
    market.outfits.set(piece, outfit);
  }
  return outfit;
}

function isWorthBuying(market: SlotMarket, piece: Piece): boolean {
  let isWorthIt = market.worthBuying.get(piece);
  if (isWorthIt === undefined) {
    isWorthIt = plainOutfit(market, piece) !== null || enchantedOutfit(market, piece) !== null;
    market.worthBuying.set(piece, isWorthIt);
  }
  return isWorthIt;
}

function canReplaceOthers(market: SlotMarket, piece: Piece): boolean {
  return costsNothingMore(piece) || isWorthBuying(market, piece);
}

function levelReplaced(market: SlotMarket, piece: Piece, enchantValue: number, score: number): number | null {
  const replacedBy = new Set<string>();
  let places = 0;
  for (const rival of market.pieces) {
    const lead = oneDecimal(Math.max(rival.bareValue, rival.value - enchantValue) - piece.bareValue);
    if (!hasSlotShare(lead, score, REPLACED_FROM_SHARE) || rival === piece || isTwoHanded(rival.item) !== isTwoHanded(piece.item) || replacedBy.has(pairKeyOf(rival.item)) || !canReplaceOthers(market, rival)) {
      continue;
    }
    replacedBy.add(pairKeyOf(rival.item));
    places += rival.placesFilled;
    if (places >= PLACES_TO_FILL) {
      return Math.max(piece.wornFrom, rival.wornFrom);
    }
  }
  return null;
}

function isWorthListing(search: SlotSearch, item: Item, mostAdded: number): boolean {
  return isWorthwhileGain(gainOverWorn(search, item) + mostAdded, sharedBaseline(search, item));
}

function listedOutfit(search: SlotSearch, market: SlotMarket, piece: Piece): Outfit | null {
  if (LISTED_HOLDINGS.indexOf(piece.holding) === -1 || piece.wornFrom > search.maximumLevel || !isWorthListing(search, piece.item, market.enchants.mostAdded)) {
    return null;
  }
  const outfit = bestOutfit(market, piece);
  if (outfit === null || !isWorthListing(search, outfit.item, 0) || (outfit.replacedAt !== null && outfit.replacedAt <= piece.wornFrom)) {
    return null;
  }
  return outfit;
}

function buyDetails(piece: Piece, outfit: Outfit): BuyDetails {
  return { enchant: outfit.enchant, itemCost: piece.itemCost, replacedAt: outfit.replacedAt, anySuffix: piece.holding === "auction" && Boolean(piece.item.randomSuffixes), worn: piece.holding === "worn" };
}

function withoutPointlessBuys(search: SlotSearch, candidates: Candidate[]): Candidate[] {
  const enchantedWorn = candidates.find(function isWorn(candidate) {
    return candidate.buy?.worn;
  });
  if (enchantedWorn === undefined) {
    return candidates;
  }
  return candidates.filter(function beatsEnchantedWorn(candidate) {
    return candidate.buy?.itemCost === null || isWorthwhileGain(oneDecimal(candidate.gain - enchantedWorn.gain), sharedBaseline(search, candidate.item) + enchantedWorn.gain);
  });
}

function candidatesIn(search: SlotSearch, market: SlotMarket): Candidate[] {
  const candidates: Candidate[] = [];
  for (const piece of market.pieces) {
    const outfit = listedOutfit(search, market, piece);
    if (outfit !== null) {
      candidates.push({ item: outfit.item, availableLevel: piece.wornFrom, routeLeg: null, gain: oneDecimal(gainOverWorn(search, outfit.item)), buy: buyDetails(piece, outfit) });
    }
  }
  return withoutPointlessBuys(search, candidates).sort(compareCandidates);
}

export function rankedBuys(snapshot: Snapshot, character: Character, folder: FolderData): CandidateFinder {
  const offers = enchantOffers(snapshot, character, folder);
  const heldIds = heldItemIds(snapshot, folder);
  const markets = new Map<string, SlotMarket>();
  return function buysFor(search: SlotSearch): Candidate[] {
    const slotKey = search.slotDefinition.key;
    const market = markets.get(slotKey) || slotMarket(search, offers, heldIds);
    markets.set(slotKey, market);
    return candidatesIn(search, market);
  };
}
