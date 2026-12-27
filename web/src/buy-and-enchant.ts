import "./legacy.ts";
import { piecesFor, placeKeyOf, PLACES_TO_FILL, stockOf, valueOf } from "./buy-pieces.ts";
import type { Piece, Stock } from "./buy-pieces.ts";
import { canGoOn, enchantOffers, enchantOptions, offersForSlot } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer, SlotOffers } from "./enchant-options.ts";
import { ownedItems } from "./enchants.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { ownedCopies } from "./owned-gear.ts";
import { costOf, isWorthMoney, levelsNeeded } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { bestOwnedVariant, characterSpecs, gainsInEverySlot, hasSlotShare, isTwoHanded, isWorthwhileGain, itemScore, NO_WEAPON_PARTNERS, oneDecimal, slotsForItem, suitsSpec, wearsTwoHander, weightsForSpec } from "./scoring.ts";
import type { SlotGain, WeaponPartners } from "./scoring.ts";
import { isWithinGoldLimit } from "./sources.ts";
import type { BuyDetails, Candidate, Character, EnchantChoice, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";
import { compareCandidates, gainOverWorn, isPairPart, sharedBaseline, weaponPartners } from "./upgrades.ts";
import type { CandidateFinder, SlotSearch } from "./upgrades.ts";

const REPLACED_FROM_SHARE = 0.1;
const ANY_ENCHANT_VALUE = Infinity;
const LISTED_HOLDINGS: Piece["holding"][] = ["auction", "owned", "worn"];

type LeadOver = (rival: Piece) => number;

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

function slotMarket(slotSearch: SlotSearch, offers: EnchantOffer[], stock: Stock): SlotMarket {
  const search = Object.assign({}, slotSearch, { maximumLevel: MAX_CHARACTER_LEVEL });
  return { search: search, enchants: offersForSlot(search.slotDefinition, offers, search.weights), pieces: piecesFor(search, stock), outfits: new Map(), worthBuying: new Map() };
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

function enchantablePiece(market: SlotMarket, piece: Piece): EnchantablePiece {
  return { item: piece.item, slotDefinition: market.search.slotDefinition, isBound: piece.isBound, wornFromLevel: piece.wornFrom };
}

function leadWithSameEnchant(rival: Piece, piece: Piece, enchantValue: number): number {
  return Math.max(rival.bareValue, rival.value - enchantValue) - piece.bareValue;
}

function levelReplacedWithNew(market: SlotMarket, piece: Piece, enchantValue: number, score: number): number | null {
  function leadOver(rival: Piece): number {
    return leadWithSameEnchant(rival, piece, enchantValue);
  }
  return levelReplaced(market, piece, score, leadOver);
}

function canGetEnchantOf(market: SlotMarket, piece: Piece, rival: Piece): boolean {
  return piece.item.enchantId !== undefined && market.enchants.offers.some(function goesOnRival(offer) {
    return offer.choice.enchantId === piece.item.enchantId && canGoOn(offer, enchantablePiece(market, rival)) && isWithinGoldLimit((rival.itemCost || 0) + offer.choice.cost, market.search.character);
  });
}

function levelReplacedAsItIs(market: SlotMarket, piece: Piece): number | null {
  function leadOver(rival: Piece): number {
    if (canGetEnchantOf(market, piece, rival)) {
      return leadWithSameEnchant(rival, piece, piece.value - piece.bareValue);
    }
    return rival.value - piece.value;
  }
  return levelReplaced(market, piece, scoreOf(market, piece.item), leadOver);
}

function isBeatenAtOnce(market: SlotMarket, piece: Piece): boolean {
  const replacedAt = levelReplacedWithNew(market, piece, ANY_ENCHANT_VALUE, scoreOf(market, piece.item) + market.enchants.mostAdded);
  return replacedAt !== null && replacedAt <= piece.wornFrom;
}

function enchantedOutfit(market: SlotMarket, piece: Piece): Outfit | null {
  if (isBeatenAtOnce(market, piece)) {
    return null;
  }
  const search = market.search;
  for (const option of enchantOptions(enchantablePiece(market, piece), market.enchants.offers, search.weights, search.snapshot)) {
    const replacedAt = levelReplacedWithNew(market, piece, valueOf(search, option.item) - piece.bareValue, scoreOf(market, option.item));
    if (isWorthItsPrice(piece, (piece.itemCost || 0) + option.choice.cost, replacedAt, search.character)) {
      return { item: option.item, enchant: option.choice, replacedAt: replacedAt };
    }
  }
  return null;
}

function plainOutfit(market: SlotMarket, piece: Piece): Outfit | null {
  const replacedAt = levelReplacedAsItIs(market, piece);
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

function levelReplaced(market: SlotMarket, piece: Piece, score: number, leadOver: LeadOver): number | null {
  const replacedBy = new Set<string | Piece>();
  let places = 0;
  for (const rival of market.pieces) {
    if (rival === piece || isTwoHanded(rival.item) !== isTwoHanded(piece.item) || !hasSlotShare(leadOver(rival), score, REPLACED_FROM_SHARE) || replacedBy.has(placeKeyOf(rival)) || !canReplaceOthers(market, rival)) {
      continue;
    }
    replacedBy.add(placeKeyOf(rival));
    places += rival.placesFilled;
    if (places >= PLACES_TO_FILL) {
      return Math.max(piece.wornFrom, rival.wornFrom);
    }
  }
  return null;
}

function gainOf(search: SlotSearch, item: Item): number {
  return oneDecimal(gainOverWorn(search, item));
}

function beatsWorn(search: SlotSearch, item: Item, mostAdded: number): boolean {
  return isWorthwhileGain(gainOverWorn(search, item) + mostAdded, sharedBaseline(search, item));
}

function isWorthListing(search: SlotSearch, piece: Piece, item: Item): boolean {
  return beatsWorn(search, item, 0) && (piece.holding !== "auction" || isWorthMoney(gainOverWorn(search, item)));
}

function listedOutfit(search: SlotSearch, market: SlotMarket, piece: Piece): Outfit | null {
  if (LISTED_HOLDINGS.indexOf(piece.holding) === -1 || piece.wornFrom > search.maximumLevel || !beatsWorn(search, piece.item, market.enchants.mostAdded)) {
    return null;
  }
  const outfit = bestOutfit(market, piece);
  if (outfit === null || !isWorthListing(search, piece, outfit.item) || (outfit.replacedAt !== null && outfit.replacedAt <= piece.wornFrom)) {
    return null;
  }
  return outfit;
}

function buyDetails(piece: Piece, outfit: Outfit): BuyDetails {
  return { enchant: outfit.enchant, itemCost: piece.itemCost, replacedAt: outfit.replacedAt, anySuffix: piece.holding === "auction" && Boolean(piece.item.randomSuffixes), worn: piece.holding === "worn", heldAt: piece.heldAt };
}

function newEnchantGainOfWorn(market: SlotMarket): number {
  const worn = market.pieces.find(function isWorn(piece) {
    return piece.holding === "worn";
  });
  const outfit = worn && listedOutfit(market.search, market, worn);
  if (!outfit) {
    return 0;
  }
  return gainOverWorn(market.search, outfit.item);
}

function withoutPointlessBuys(search: SlotSearch, candidates: Candidate[], gainOfWorn: number): Candidate[] {
  if (gainOfWorn === 0) {
    return candidates;
  }
  return candidates.filter(function beatsEnchantedWorn(candidate) {
    return candidate.buy?.itemCost === null || isWorthwhileGain(gainOverWorn(search, candidate.item) - gainOfWorn, sharedBaseline(search, candidate.item) + gainOfWorn);
  });
}

function compareBuys(first: Candidate, second: Candidate): number {
  return compareCandidates(first, second) || first.availableLevel - second.availableLevel || costOf(first.buy as BuyDetails) - costOf(second.buy as BuyDetails);
}

function candidatesIn(search: SlotSearch, market: SlotMarket): Candidate[] {
  const candidates: Candidate[] = [];
  for (const piece of market.pieces) {
    const outfit = listedOutfit(search, market, piece);
    if (outfit !== null) {
      candidates.push({ item: outfit.item, availableLevel: piece.wornFrom, routeLeg: null, gain: gainOf(search, outfit.item), buy: buyDetails(piece, outfit) });
    }
  }
  return candidates.sort(compareBuys);
}

function comparedSlotKey(search: SlotSearch): string {
  if (search.slotDefinition.key === "OFF_HAND" && wearsTwoHander(search.snapshot) && search.partners !== NO_WEAPON_PARTNERS) {
    return "MAIN_HAND";
  }
  return search.slotDefinition.key;
}

export function rankedBuys(snapshot: Snapshot, character: Character, folder: FolderData): CandidateFinder {
  const offers = enchantOffers(snapshot, character, folder);
  const stock = stockOf(snapshot, folder);
  const markets = new Map<string, SlotMarket>();
  return function buysFor(search: SlotSearch): Candidate[] {
    const slotKey = search.slotDefinition.key;
    const market = markets.get(slotKey) || slotMarket(search, offers, stock);
    markets.set(slotKey, market);
    return withoutPointlessBuys(search, candidatesIn(search, market), newEnchantGainOfWorn(markets.get(comparedSlotKey(search)) || market));
  };
}

interface SpecCheck {
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  lookaheadLevels: number;
  offers: EnchantOffer[];
  specKey: string;
  weights: Weights;
  partners: WeaponPartners | null;
}

function whateverItCosts(offer: EnchantOffer): EnchantOffer {
  return Object.assign({}, offer, { isAffordable: true });
}

function specChecks(character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): SpecCheck[] {
  const offers = enchantOffers(snapshot, character, folder).map(whateverItCosts);
  return characterSpecs(character, snapshot).map(function checkFor(specKey): SpecCheck {
    return { snapshot: snapshot, character: character, folder: folder, lookaheadLevels: lookaheadLevels, offers: offers, specKey: specKey, weights: weightsForSpec(character, snapshot, specKey), partners: null };
  });
}

function versionsForSlot(item: Item, slotDefinition: SlotDefinition, owned: Item[], check: SpecCheck): Item[] {
  const variant = bestOwnedVariant(item, owned, check.weights, slotDefinition.key);
  const wornFromLevel = Math.max(check.snapshot.level, itemUsableLevel(item, check.snapshot, check.folder));
  const offers = offersForSlot(slotDefinition, check.offers, check.weights).offers;
  const options = enchantOptions({ item: variant, slotDefinition: slotDefinition, isBound: false, wornFromLevel: wornFromLevel }, offers, check.weights, check.snapshot);
  return [variant].concat(options.map(function itemOf(option) {
    return option.item;
  }));
}

function partnersOf(item: Item, check: SpecCheck): WeaponPartners {
  if (!isPairPart(item, check.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  if (check.partners === null) {
    check.partners = weaponPartners(check.character, check.snapshot, check.specKey, check.lookaheadLevels, check.folder, rankedBuys(check.snapshot, check.character, check.folder));
  }
  return check.partners;
}

function isBuyForSpec(item: Item, check: SpecCheck): boolean {
  if (!suitsSpec(item, check.specKey, check.snapshot, check.folder)) {
    return false;
  }
  const owned = ownedItems(item, check.snapshot, check.character, check.folder);
  const isOwned = ownedCopies(item, check.snapshot, check.character, check.folder) > 0;
  const versions = slotsForItem(item, check.snapshot).flatMap(function versionsIn(slotDefinition) {
    return versionsForSlot(item, slotDefinition, owned, check);
  });
  return gainsInEverySlot(item, check.snapshot, check.weights, versions, partnersOf(item, check)).some(function isWorthSlot(slot: SlotGain) {
    return isWorthwhileGain(slot.gain, slot.baseline) && (isOwned || isWorthMoney(slot.gain));
  });
}

export function buysForAnySpec(items: Item[], character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): Set<number> {
  const checks = specChecks(character, snapshot, lookaheadLevels, folder);
  const found = new Set<number>();
  for (const item of items) {
    const isBuy = checks.some(function countsForSpec(check) {
      return isBuyForSpec(item, check);
    });
    if (isBuy) {
      found.add(item.id);
    }
  }
  return found;
}
