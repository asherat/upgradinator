import "./legacy.ts";
import { piecesFor, placeKeyOf, PLACES_TO_FILL, stockOf, valueOf } from "./buy-pieces.ts";
import type { Piece } from "./buy-pieces.ts";
import { canGoOn, enchantOffers, enchantOptions, offersForSlot, savedGold } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer, EnchantOption } from "./enchant-options.ts";
import { ownedItems } from "./enchants.ts";
import { isWornOnce, pairKeyOf } from "./item-limits.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { comparePoints, costOf, levelsNeeded, paidPoints, POINTS_PER_PURCHASE } from "./price-worth.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { bestOwnedVariant, characterSpecs, gainsInEverySlot, hasSlotShare, isAtLeast, isTwoHanded, isWorthwhileGain, itemScore, NO_WEAPON_PARTNERS, oneDecimal, slotDefinitionByKey, slotsForItem, suitsSpec, wearsTwoHander, weightsForSpec } from "./scoring.ts";
import type { SlotGain, WeaponPartners } from "./scoring.ts";
import { isOwnedSource, isWithinGoldLimit } from "./sources.ts";
import type { BuyDetails, Candidate, Character, EnchantChoice, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";
import { gainOverWorn, isPairPart, sharedBaseline, slotSearch } from "./upgrades.ts";
import type { HandPicks, SlotFinder, SlotSearch } from "./upgrades.ts";

const REPLACED_FROM_SHARE = 0.1;
const LISTED_HOLDINGS: Piece["holding"][] = ["auction", "owned", "worn"];

interface Lasting {
  options: EnchantOption[];
  replacedAt: number | null;
}

interface SlotMarket {
  search: SlotSearch;
  offers: EnchantOffer[];
  gold: number | null;
  pieces: Piece[];
  lastings: Map<Piece, Lasting>;
}

interface Outfit {
  item: Item;
  enchant: EnchantChoice | null;
}

interface Buy extends Candidate {
  buy: BuyDetails;
}

interface Total {
  gain: number;
  worth: number;
  isBought: boolean;
}

interface Hands {
  main: Buy | null;
  off: Buy | null;
  total: Total;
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

function outfitOf(piece: Piece, lasting: Lasting): Outfit | null {
  const enchanted = lasting.options.find(function lastsForItsPrice(option) {
    return lastsLongEnough(piece, lasting.replacedAt, (piece.itemCost || 0) + option.choice.cost);
  });
  if (enchanted !== undefined) {
    return { item: enchanted.item, enchant: enchanted.choice };
  }
  if (lastsLongEnough(piece, lasting.replacedAt, priceToPay(piece))) {
    return { item: piece.item, enchant: null };
  }
  return null;
}

function buyOf(search: SlotSearch, piece: Piece, outfit: Outfit, replacedAt: number | null): Buy {
  const gain = gainOverWorn(search, outfit.item);
  return {
    item: outfit.item,
    availableLevel: piece.wornFrom,
    routeLeg: null,
    gain: gain,
    buy: {
      enchant: outfit.enchant,
      itemCost: piece.itemCost,
      source: piece.source,
      replacedAt: replacedAt,
      anySuffix: piece.holding === "auction" && Boolean(piece.item.randomSuffixes),
      worn: piece.holding === "worn",
      worth: gain - paidPoints(piece.itemCost) - paidPoints(outfit.enchant?.cost || null)
    }
  };
}

function compareBuys(first: Buy, second: Buy): number {
  return comparePoints(first.buy.worth, second.buy.worth) || first.availableLevel - second.availableLevel || costOf(first.buy) - costOf(second.buy);
}

function buysOf(search: SlotSearch, market: SlotMarket): Buy[] {
  const buys: Buy[] = [];
  for (const piece of market.pieces) {
    if (LISTED_HOLDINGS.indexOf(piece.holding) === -1 || piece.wornFrom > search.maximumLevel) {
      continue;
    }
    const lasting = lastingOf(market, piece);
    const outfit = outfitOf(piece, lasting);
    if (outfit !== null) {
      buys.push(buyOf(search, piece, outfit, lasting.replacedAt));
    }
  }
  return buys.sort(compareBuys);
}

function totalOf(buys: (Buy | null)[]): Total {
  const total: Total = { gain: 0, worth: 0, isBought: false };
  for (const buy of buys) {
    if (buy !== null) {
      total.gain += buy.gain;
      total.worth += buy.buy.worth;
      total.isBought = total.isBought || buy.buy.itemCost !== null;
    }
  }
  return total;
}

function paysForItself(total: Total, baseline: number): boolean {
  return isWorthwhileGain(total.gain, baseline) && isAtLeast(total.worth, 0);
}

function beatsWorn(total: Total, baseline: number, worn: Total): boolean {
  if (worn.gain === 0) {
    return true;
  }
  if (total.isBought) {
    return isWorthwhileGain(total.worth - worn.worth, baseline + worn.gain);
  }
  return comparePoints(total.worth, worn.worth) < 0;
}

function wornWithNewEnchant(search: SlotSearch, buys: Buy[]): Total {
  return totalOf(buys.filter(function isWorthEnchanting(buy) {
    return buy.buy.worn && paysForItself(totalOf([buy]), sharedBaseline(search, buy.item));
  }));
}

function listedAmong(search: SlotSearch, buys: Buy[], worn: Total): Buy[] {
  return buys.filter(function isListed(buy) {
    const total = totalOf([buy]);
    const baseline = sharedBaseline(search, buy.item);
    return paysForItself(total, baseline) && (buy.buy.worn || beatsWorn(total, baseline, worn));
  });
}

function isTwoHandedBuy(buy: Buy): boolean {
  return isTwoHanded(buy.item);
}

function isOneHandedBuy(buy: Buy): boolean {
  return !isTwoHanded(buy.item);
}

function lastsUntil(buy: Buy): number {
  return buy.buy.replacedAt || Infinity;
}

function isSameCopy(first: Buy, second: Buy): boolean {
  const source = first.buy.source;
  return source !== null && isOwnedSource(source) && source === second.buy.source;
}

function canBeWornTogether(main: Buy | null, off: Buy | null): boolean {
  if (main === null || off === null) {
    return true;
  }
  if (isSameCopy(main, off) || (isWornOnce(main.item) && pairKeyOf(main.item) === pairKeyOf(off.item))) {
    return false;
  }
  return main.availableLevel < lastsUntil(off) && off.availableLevel < lastsUntil(main);
}

function handsOf(mains: (Buy | null)[], offs: (Buy | null)[]): Hands[] {
  return mains.flatMap(function withEveryOffHand(main) {
    return offs.filter(function goesBeside(off) {
      return canBeWornTogether(main, off);
    }).map(function withOffHand(off): Hands {
      return { main: main, off: off, total: totalOf([main, off]) };
    });
  });
}

function handsInsteadOfTwoHander(mainHand: SlotSearch, mains: Buy[], offs: Buy[]): Hands[] {
  const worn = wornWithNewEnchant(mainHand, mains);
  const pairs = handsOf(mains.filter(isOneHandedBuy), [...offs, null]).filter(function isListedPair(hands) {
    return paysForItself(hands.total, mainHand.pairBaseline) && beatsWorn(hands.total, mainHand.pairBaseline, worn);
  });
  return handsOf(listedAmong(mainHand, mains.filter(isTwoHandedBuy), worn), [null]).concat(pairs);
}

function handsEachOnItsOwn(mainHand: SlotSearch, offHand: SlotSearch, mains: Buy[], offs: Buy[]): Hands[] {
  const wornMain = wornWithNewEnchant(mainHand, mains);
  const wornOff = wornWithNewEnchant(offHand, offs);
  const wornBoth: Total = { gain: wornMain.gain + wornOff.gain, worth: wornMain.worth + wornOff.worth, isBought: false };
  const listedMains = listedAmong(mainHand, mains.filter(isOneHandedBuy), wornMain);
  const listedOffs = listedAmong(offHand, offs, wornOff);
  return handsOf(listedAmong(mainHand, mains.filter(isTwoHandedBuy), wornBoth), [null]).concat(handsOf([...listedMains, null], [...listedOffs, null]));
}

function compareHands(first: Hands, second: Hands): number {
  return comparePoints(first.total.worth, second.total.worth);
}

function shownBuy(buy: Buy | null, total: Total): Buy | null {
  if (buy === null) {
    return null;
  }
  return Object.assign({}, buy, { gain: oneDecimal(total.gain), buy: Object.assign({}, buy.buy, { worth: total.worth }) });
}

function picksForHands(mainHand: SlotSearch, offHand: SlotSearch, mains: Buy[], offs: Buy[]): HandPicks {
  if (wearsTwoHander(mainHand.snapshot)) {
    const [best] = handsInsteadOfTwoHander(mainHand, mains, offs).sort(compareHands);
    if (best === undefined) {
      return { main: null, off: null };
    }
    return { main: shownBuy(best.main, best.total), off: shownBuy(best.off, best.total) };
  }
  const [best] = handsEachOnItsOwn(mainHand, offHand, mains, offs).sort(compareHands);
  return { main: shownBuy(best.main, totalOf([best.main])), off: shownBuy(best.off, totalOf([best.off])) };
}

type BuysIn = (search: SlotSearch) => Buy[];

function buysOfPlayer(snapshot: Snapshot, character: Character, folder: FolderData): BuysIn {
  const offers = enchantOffers(snapshot, character, folder);
  const gold = savedGold(snapshot, character, folder);
  const stock = stockOf(snapshot, folder);
  const markets = new Map<string, SlotMarket>();
  function marketFor(shown: SlotSearch): SlotMarket {
    let market = markets.get(shown.slotDefinition.key);
    if (market === undefined) {
      const search = Object.assign({}, shown, { maximumLevel: MAX_CHARACTER_LEVEL });
      market = { search: search, offers: offersForSlot(search.slotDefinition, offers, search.weights), gold: gold, pieces: piecesFor(search, stock), lastings: new Map() };
      markets.set(search.slotDefinition.key, market);
    }
    return market;
  }
  return function buysIn(search: SlotSearch): Buy[] {
    return buysOf(search, marketFor(search));
  };
}

export function rankedBuys(snapshot: Snapshot, character: Character, folder: FolderData): SlotFinder {
  const buysIn = buysOfPlayer(snapshot, character, folder);
  return {
    inSlot: function inSlot(search): Candidate[] {
      const buys = buysIn(search);
      return listedAmong(search, buys, wornWithNewEnchant(search, buys)).map(function asShown(buy): Candidate {
        return Object.assign({}, buy, { gain: oneDecimal(buy.gain) });
      });
    },
    inHands: function inHands(mainHand, offHand): HandPicks {
      return picksForHands(mainHand, offHand, buysIn(mainHand), buysIn(offHand));
    }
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

function specChecks(character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): SpecCheck[] {
  const offers = enchantOffers(snapshot, character, folder);
  return characterSpecs(character, snapshot).map(function checkFor(specKey): SpecCheck {
    return { snapshot: snapshot, character: character, folder: folder, lookaheadLevels: lookaheadLevels, offers: offers, specKey: specKey, weights: weightsForSpec(character, snapshot, specKey), partners: null };
  });
}

function versionsForSlot(item: Item, slotDefinition: SlotDefinition, owned: Item[], check: SpecCheck): Item[] {
  const variant = bestOwnedVariant(item, owned, check.weights, slotDefinition.key);
  const wornFromLevel = Math.max(check.snapshot.level, itemUsableLevel(item, check.snapshot, check.folder));
  const offers = offersForSlot(slotDefinition, check.offers, check.weights);
  const options = enchantOptions({ item: variant, slotDefinition: slotDefinition, isBound: false, wornFromLevel: wornFromLevel }, offers, check.weights, check.snapshot);
  return [variant].concat(options.map(function itemOf(option) {
    return option.item;
  }));
}

function bestGain(buys: Buy[]): number | null {
  if (buys.length === 0) {
    return null;
  }
  return Math.max(...buys.map(function gainOf(buy) {
    return buy.gain;
  }));
}

function partnersForSpec(check: SpecCheck): WeaponPartners {
  const buysIn = buysOfPlayer(check.snapshot, check.character, check.folder);
  function buysInHand(slotKey: string): Buy[] {
    return buysIn(slotSearch(slotDefinitionByKey(slotKey) as SlotDefinition, check.snapshot, check.character, check.specKey, check.lookaheadLevels, check.folder));
  }
  return { mainHand: bestGain(buysInHand("OFF_HAND")) || 0, offHand: bestGain(buysInHand("MAIN_HAND").filter(isOneHandedBuy)) };
}

function partnersOf(item: Item, check: SpecCheck): WeaponPartners {
  if (!isPairPart(item, check.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  if (check.partners === null) {
    check.partners = partnersForSpec(check);
  }
  return check.partners;
}

function isBuyForSpec(item: Item, check: SpecCheck): boolean {
  if (!suitsSpec(item, check.specKey, check.snapshot, check.folder)) {
    return false;
  }
  const owned = ownedItems(item, check.snapshot, check.character, check.folder);
  const versions = slotsForItem(item, check.snapshot).flatMap(function versionsIn(slotDefinition) {
    return versionsForSlot(item, slotDefinition, owned, check);
  });
  return gainsInEverySlot(item, check.snapshot, check.weights, versions, partnersOf(item, check)).some(function isWorthSlot(slot: SlotGain) {
    return isWorthwhileGain(slot.gain, slot.baseline) && isAtLeast(slot.gain, POINTS_PER_PURCHASE);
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
