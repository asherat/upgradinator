import { piecesFor } from "./buy-pieces.ts";
import type { Piece, Stock } from "./buy-pieces.ts";
import { enchantOptions, enchantPoints, isOwnCast, offersForSlot, troublePoints } from "./enchant-options.ts";
import type { EnchantOffer, EnchantOption } from "./enchant-options.ts";
import { pairKeyOf } from "./item-limits.ts";
import { PLAN_END } from "./level-plan.ts";
import type { Choice } from "./level-plan.ts";
import { costOf, overLevels, paidPoints, pricePoints } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { isAtLeast, isWeaponPairPart, isWorthwhileGain, levelItStopsCounting, oneDecimal, pairedSlotOf, slotBaseline } from "./scoring.ts";
import { isWithinGoldLimit } from "./sources.ts";
import type { Character, EnchantChoice, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";
import { slotSearch, wornBaseline } from "./upgrades.ts";
import type { SlotSearch } from "./upgrades.ts";

const LEVELS_TO_WAIT = 5;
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

export function buySearch(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, specKey: string, folder: FolderData): SlotSearch {
  return slotSearch(slotDefinition, snapshot, character, specKey, MAX_CHARACTER_LEVEL - snapshot.level, folder);
}

export function isSoon(level: number, snapshot: Snapshot): boolean {
  return level <= snapshot.level + LEVELS_TO_WAIT;
}

export function isWorn(piece: Piece): boolean {
  return piece.holding === "worn";
}

function lastsUntil(search: SlotSearch, piece: Piece): number {
  if (isWorn(piece)) {
    return PLAN_END;
  }
  return levelItStopsCounting(piece.item, piece.wornFrom, search.specKey, search.character, search.snapshot) || PLAN_END;
}

function plainOutfit(search: SlotSearch, piece: Piece): Outfit {
  const outfit: Outfit = { piece: piece, item: piece.item, enchant: null, wornFrom: piece.wornFrom, wornUntil: lastsUntil(search, piece), value: piece.value, price: 0, shortestWear: 0, leastGain: 0 };
  if (piece.itemCost !== null) {
    outfit.shortestWear = LEVELS_FOR_AN_ITEM;
    if (!piece.isPlanned) {
      outfit.leastGain = paidPoints(piece.itemCost, search.weights, piece.wornFrom);
      outfit.price = overLevels(outfit.leastGain);
    }
  }
  return outfit;
}

function leastGainWith(piece: Piece, enchant: EnchantChoice, weights: Weights): number {
  const itemPoints = paidPoints(piece.itemCost, weights, piece.wornFrom);
  if (piece.itemCost && isOwnCast(enchant)) {
    return itemPoints + pricePoints(enchant.cost, weights);
  }
  return itemPoints + enchantPoints(enchant, weights, piece.wornFrom);
}

function enchantedOutfit(plain: Outfit, option: EnchantOption, weights: Weights): Outfit {
  return Object.assign({}, plain, {
    item: option.item,
    enchant: option.choice,
    value: oneDecimal(option.value),
    price: plain.price + overLevels(troublePoints(option.choice, weights, plain.piece.wornFrom)),
    shortestWear: LEVELS_FOR_AN_ENCHANT,
    leastGain: leastGainWith(plain.piece, option.choice, weights)
  });
}

function outfitsOf(search: SlotSearch, piece: Piece, offers: EnchantOffer[]): Outfit[] {
  const plain = plainOutfit(search, piece);
  if (piece.item.quality === "POOR") {
    return [plain];
  }
  const options = enchantOptions({ item: piece.item, slotDefinition: search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom }, offers, search.weights, search.snapshot);
  return [plain].concat(options.map(function withOption(option) {
    return enchantedOutfit(plain, option, search.weights);
  }));
}

export function isWorthWearing(value: number, baseline: number, leastGain: number): boolean {
  return isWorthwhileGain(value - baseline, baseline) && isAtLeast(value - baseline, leastGain);
}

function replacedValue(search: SlotSearch, item: Item): number {
  const beside = pairedSlotOf(search.slotDefinition);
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
  if (!isSoon(outfit.wornFrom, search.snapshot) || (outfit.piece.isPlanned && outfit.enchant === null)) {
    return true;
  }
  const cost = costOf({ itemCost: outfit.piece.itemCost, enchant: outfit.enchant });
  return isWithinGoldLimit(cost, search.character) && (gold === null || cost <= gold);
}

export function outfitsWith(search: SlotSearch, pieces: Piece[], purse: Purse): Outfit[] {
  const offers = offersForSlot(search.slotDefinition, purse.offers, search.weights);
  return pieces.flatMap(function dressed(piece) {
    return outfitsOf(search, piece, offers);
  }).filter(function isCounted(outfit) {
    return isBetterThanWorn(search, outfit) && canPayFor(search, outfit, purse.gold);
  });
}

export function outfitsFor(search: SlotSearch, purse: Purse, stock: Stock): Outfit[] {
  return outfitsWith(search, piecesFor(search, stock), purse);
}
