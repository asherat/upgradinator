import { piecesFor, placeKeyOf, PLACES_TO_FILL, valueOf } from "./buy-pieces.ts";
import type { Piece, Stock } from "./buy-pieces.ts";
import { canGoOn, enchantOptions, offersForSlot } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer, EnchantOption } from "./enchant-options.ts";
import { levelsNeeded, paidPoints } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { hasSlotShare, isAtLeast, isTwoHanded, itemScore } from "./scoring.ts";
import { goldLimitInCopper, isWithinGoldLimit } from "./sources.ts";
import type { EnchantChoice, Item } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

const REPLACED_FROM_SHARE = 0.1;

interface Lasting {
  options: EnchantOption[];
  replacedAt: number | null;
}

interface Market {
  search: SlotSearch;
  offers: EnchantOffer[];
  gold: number | null;
  pieces: Piece[];
  lastings: Map<Piece, Lasting>;
}

export interface SlotMarket extends Market {
  atAnyPrice: Market;
}

export interface Outfit {
  item: Item;
  enchant: EnchantChoice | null;
  replacedAt: number | null;
  replacedAtAnyPrice: number | null;
}

function goldWithin(limit: number, gold: number | null): number {
  if (gold === null) {
    return limit;
  }
  return Math.min(limit, gold);
}

export function slotMarket(shown: SlotSearch, offers: EnchantOffer[], gold: number | null, stock: Stock): SlotMarket {
  const search = Object.assign({}, shown, { maximumLevel: MAX_CHARACTER_LEVEL });
  const atAnyPrice: Market = { search: search, offers: offersForSlot(search.slotDefinition, offers, search.weights), gold: gold, pieces: piecesFor(search, stock), lastings: new Map() };
  const limit = goldLimitInCopper(search.character);
  if (limit === null) {
    return Object.assign({}, atAnyPrice, { atAnyPrice: atAnyPrice });
  }
  const pieces = atAnyPrice.pieces.filter(function isAffordable(piece) {
    return isWithinGoldLimit(piece.itemCost, search.character);
  });
  return Object.assign({}, atAnyPrice, { gold: goldWithin(limit, gold), pieces: pieces, lastings: new Map(), atAnyPrice: atAnyPrice });
}

function enchantablePiece(market: Market, piece: Piece): EnchantablePiece {
  return { item: piece.item, slotDefinition: market.search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom };
}

function canPayWith(market: Market, piece: Piece, enchant: EnchantChoice): boolean {
  return market.gold === null || (piece.itemCost || 0) + enchant.cost <= market.gold;
}

function payableOptions(market: Market, piece: Piece): EnchantOption[] {
  return enchantOptions(enchantablePiece(market, piece), market.offers, market.search.weights, market.search.snapshot).filter(function isPayable(option) {
    return canPayWith(market, piece, option.choice);
  });
}

function canGetEnchantOf(market: Market, piece: Piece, rival: Piece): boolean {
  return piece.item.enchantId !== undefined && market.offers.some(function goesOnRival(offer) {
    return offer.choice.enchantId === piece.item.enchantId && canGoOn(offer, enchantablePiece(market, rival)) && canPayWith(market, rival, offer.choice);
  });
}

function priceToPay(piece: Piece): number {
  if (piece.isPlanned) {
    return 0;
  }
  return piece.itemCost || 0;
}

function lastsLongEnough(piece: Piece, replacedAt: number | null, cost: number): boolean {
  return replacedAt === null || replacedAt - piece.wornFrom >= levelsNeeded(cost);
}

function replaces(market: Market, rival: Piece, lead: number): boolean {
  const price = priceToPay(rival);
  return price === 0 || (isAtLeast(lead, paidPoints(price)) && lastsLongEnough(rival, lastingOf(market, rival).replacedAt, price));
}

function levelReplaced(market: Market, piece: Piece, enchanted: EnchantOption | undefined, earliest: number): number | null {
  const item = enchanted?.item || piece.item;
  const score = itemScore(item, market.search.weights, market.search.slotDefinition.key);
  const enchantValue = valueOf(market.search, item) - piece.bareValue;
  function leadOver(rival: Piece): number {
    const asItIs = rival.value - enchantValue;
    if (enchanted === undefined && !canGetEnchantOf(market, piece, rival)) {
      return asItIs - piece.bareValue;
    }
    return Math.max(asItIs, rival.bareValue) - piece.bareValue;
  }
  const replacedBy = new Set<string | Piece>();
  let places = 0;
  for (const rival of market.pieces) {
    if (rival === piece || isTwoHanded(rival.item) !== isTwoHanded(piece.item) || replacedBy.has(placeKeyOf(rival))) {
      continue;
    }
    const lead = leadOver(rival);
    if (!hasSlotShare(lead, score, REPLACED_FROM_SHARE) || !replaces(market, rival, lead)) {
      continue;
    }
    replacedBy.add(placeKeyOf(rival));
    places += rival.placesFilled;
    if (places >= PLACES_TO_FILL && rival.wornFrom >= earliest) {
      return rival.wornFrom;
    }
  }
  return null;
}

function lastingOf(market: Market, piece: Piece): Lasting {
  let lasting = market.lastings.get(piece);
  if (lasting === undefined) {
    const options = payableOptions(market, piece);
    lasting = { options: options, replacedAt: levelReplaced(market, piece, options[0], 0) };
    market.lastings.set(piece, lasting);
  }
  return lasting;
}

function earlierLevel(first: number | null, second: number | null): number | null {
  if (first === null || second === null) {
    return first || second;
  }
  return Math.min(first, second);
}

export function outfitOf(market: SlotMarket, piece: Piece): Outfit | null {
  const lasting = lastingOf(market, piece);
  const replacedAtAnyPrice = earlierLevel(lasting.replacedAt, levelReplaced(market.atAnyPrice, piece, lasting.options[0], piece.wornFrom + 1));
  const enchanted = lasting.options.find(function lastsForItsPrice(option) {
    return lastsLongEnough(piece, lasting.replacedAt, (piece.itemCost || 0) + option.choice.cost);
  });
  if (enchanted !== undefined) {
    return { item: enchanted.item, enchant: enchanted.choice, replacedAt: lasting.replacedAt, replacedAtAnyPrice: replacedAtAnyPrice };
  }
  if (lastsLongEnough(piece, lasting.replacedAt, priceToPay(piece))) {
    return { item: piece.item, enchant: null, replacedAt: lasting.replacedAt, replacedAtAnyPrice: replacedAtAnyPrice };
  }
  return null;
}
