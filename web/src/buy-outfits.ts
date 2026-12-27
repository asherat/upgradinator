import { piecesFor, placeKeyOf, PLACES_TO_FILL, valueOf } from "./buy-pieces.ts";
import type { Piece, Stock } from "./buy-pieces.ts";
import { canGoOn, enchantOptions, offersForSlot } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer, EnchantOption } from "./enchant-options.ts";
import { levelsNeeded, paidPoints } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { hasSlotShare, isAtLeast, isTwoHanded, itemScore } from "./scoring.ts";
import { isWithinGoldLimit } from "./sources.ts";
import type { EnchantChoice, Item } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

const REPLACED_FROM_SHARE = 0.1;

interface Lasting {
  options: EnchantOption[];
  replacedAt: number | null;
}

export interface SlotMarket {
  search: SlotSearch;
  offers: EnchantOffer[];
  gold: number | null;
  pieces: Piece[];
  lastings: Map<Piece, Lasting>;
}

export interface Outfit {
  item: Item;
  enchant: EnchantChoice | null;
  replacedAt: number | null;
}

export function slotMarket(shown: SlotSearch, offers: EnchantOffer[], gold: number | null, stock: Stock): SlotMarket {
  const search = Object.assign({}, shown, { maximumLevel: MAX_CHARACTER_LEVEL });
  return { search: search, offers: offersForSlot(search.slotDefinition, offers, search.weights), gold: gold, pieces: piecesFor(search, stock), lastings: new Map() };
}

function enchantablePiece(market: SlotMarket, piece: Piece): EnchantablePiece {
  return { item: piece.item, slotDefinition: market.search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom };
}

function canPayWith(market: SlotMarket, piece: Piece, enchant: EnchantChoice): boolean {
  const cost = (piece.itemCost || 0) + enchant.cost;
  return isWithinGoldLimit(cost, market.search.character) && (market.gold === null || cost <= market.gold);
}

function payableOptions(market: SlotMarket, piece: Piece): EnchantOption[] {
  return enchantOptions(enchantablePiece(market, piece), market.offers, market.search.weights, market.search.snapshot).filter(function isPayable(option) {
    return canPayWith(market, piece, option.choice);
  });
}

function canGetEnchantOf(market: SlotMarket, piece: Piece, rival: Piece): boolean {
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

function replaces(market: SlotMarket, rival: Piece, lead: number): boolean {
  const price = priceToPay(rival);
  return price === 0 || (isAtLeast(lead, paidPoints(price)) && lastsLongEnough(rival, lastingOf(market, rival).replacedAt, price));
}

function levelReplaced(market: SlotMarket, piece: Piece, enchanted: EnchantOption | undefined): number | null {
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
    if (places >= PLACES_TO_FILL) {
      return rival.wornFrom;
    }
  }
  return null;
}

function lastingOf(market: SlotMarket, piece: Piece): Lasting {
  let lasting = market.lastings.get(piece);
  if (lasting === undefined) {
    const options = payableOptions(market, piece);
    lasting = { options: options, replacedAt: levelReplaced(market, piece, options[0]) };
    market.lastings.set(piece, lasting);
  }
  return lasting;
}

export function outfitOf(market: SlotMarket, piece: Piece): Outfit | null {
  const lasting = lastingOf(market, piece);
  const enchanted = lasting.options.find(function lastsForItsPrice(option) {
    return lastsLongEnough(piece, lasting.replacedAt, (piece.itemCost || 0) + option.choice.cost);
  });
  if (enchanted !== undefined) {
    return { item: enchanted.item, enchant: enchanted.choice, replacedAt: lasting.replacedAt };
  }
  if (lastsLongEnough(piece, lasting.replacedAt, priceToPay(piece))) {
    return { item: piece.item, enchant: null, replacedAt: lasting.replacedAt };
  }
  return null;
}
