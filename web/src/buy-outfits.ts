import { piecesFor, valueOf } from "./buy-pieces.ts";
import type { Piece, Stock } from "./buy-pieces.ts";
import { enchantOptions, offersForSlot, troubleOf } from "./enchant-options.ts";
import type { EnchantOffer, EnchantOption } from "./enchant-options.ts";
import { pairKeyOf } from "./item-limits.ts";
import { PLAN_END } from "./level-plan.ts";
import type { Choice } from "./level-plan.ts";
import { paidOverLevels, paidPoints } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { isAtLeast, isWeaponPairPart, isWorthwhileGain, slotBaseline, slotDefinitionByKey } from "./scoring.ts";
import { isWithinGoldLimit } from "./sources.ts";
import type { EnchantChoice, Item } from "./types.ts";
import { wornBaseline } from "./upgrades.ts";
import type { SlotSearch } from "./upgrades.ts";

export const LEVELS_TO_WAIT = 5;
const LEVELS_FOR_AN_ITEM = 3;
const LEVELS_FOR_AN_ENCHANT = 5;

export interface Purse {
  offers: EnchantOffer[];
  gold: number | null;
}

export interface Outfit extends Choice {
  piece: Piece;
  item: Item;
  enchant: EnchantChoice | null;
  leastGain: number;
}

export function isPutOn(outfit: Outfit): boolean {
  return outfit.enchant !== null || !isWorn(outfit.piece);
}

export function isWorn(piece: Piece): boolean {
  return piece.holding === "worn" || piece.holding === "worn-beside";
}

function plainOutfit(piece: Piece): Outfit {
  const outfit: Outfit = { piece: piece, item: piece.item, enchant: null, wornFrom: piece.wornFrom, wornUntil: PLAN_END, value: piece.value, price: 0, shortestWear: 0, leastGain: 0 };
  if (piece.itemCost !== null) {
    outfit.shortestWear = LEVELS_FOR_AN_ITEM;
    if (!piece.isPlanned) {
      outfit.price = paidOverLevels(piece.itemCost);
      outfit.leastGain = paidPoints(piece.itemCost);
    }
  }
  return outfit;
}

function enchantedOutfit(search: SlotSearch, plain: Outfit, option: EnchantOption): Outfit {
  return Object.assign({}, plain, {
    item: option.item,
    enchant: option.choice,
    value: valueOf(search, option.item),
    price: plain.price + paidOverLevels(troubleOf(option.choice)),
    shortestWear: LEVELS_FOR_AN_ENCHANT,
    leastGain: paidPoints(plain.piece.itemCost) + paidPoints(option.choice.cost)
  });
}

function outfitsOf(search: SlotSearch, piece: Piece, offers: EnchantOffer[]): Outfit[] {
  const plain = plainOutfit(piece);
  const options = enchantOptions({ item: piece.item, slotDefinition: search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom }, offers, search.weights, search.snapshot);
  return [plain].concat(options.map(function withOption(option) {
    return enchantedOutfit(search, plain, option);
  }));
}

export function isWorthWearing(value: number, baseline: number, leastGain: number): boolean {
  return isWorthwhileGain(value - baseline, baseline) && isAtLeast(value - baseline, leastGain);
}

function replacedValue(search: SlotSearch, item: Item): number {
  const beside = slotDefinitionByKey(search.slotDefinition.pairedWith || "");
  const wornBeside = beside && search.snapshot.equipment[beside.key];
  if (beside && wornBeside && pairKeyOf(wornBeside) === pairKeyOf(item)) {
    return slotBaseline(beside, search.snapshot, false, search.weights);
  }
  return wornBaseline(search, item);
}

function isBetterThanWorn(search: SlotSearch, outfit: Outfit): boolean {
  if (isWorn(outfit.piece) || isWeaponPairPart(search.slotDefinition, search.snapshot, outfit.item)) {
    return true;
  }
  return isWorthWearing(outfit.value, replacedValue(search, outfit.item), outfit.leastGain);
}

function canPayFor(search: SlotSearch, outfit: Outfit, gold: number | null): boolean {
  if (outfit.wornFrom > search.snapshot.level + LEVELS_TO_WAIT || (outfit.piece.isPlanned && outfit.enchant === null)) {
    return true;
  }
  const cost = (outfit.piece.itemCost || 0) + (outfit.enchant?.cost || 0);
  return isWithinGoldLimit(cost, search.character) && (gold === null || cost <= gold);
}

export function outfitsFor(shown: SlotSearch, purse: Purse, stock: Stock): Outfit[] {
  const search = Object.assign({}, shown, { maximumLevel: MAX_CHARACTER_LEVEL });
  const offers = offersForSlot(search.slotDefinition, purse.offers, search.weights);
  return piecesFor(search, stock).flatMap(function dressed(piece) {
    return outfitsOf(search, piece, offers);
  }).filter(function isCounted(outfit) {
    return isBetterThanWorn(search, outfit) && canPayFor(search, outfit, purse.gold);
  });
}
