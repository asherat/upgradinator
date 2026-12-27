import { outfitOf, slotMarket } from "./buy-outfits.ts";
import type { Outfit, SlotMarket } from "./buy-outfits.ts";
import { stockOf } from "./buy-pieces.ts";
import type { Piece } from "./buy-pieces.ts";
import { enchantOffers, isMadeByOthers, savedGold } from "./enchant-options.ts";
import { isWornOnce, pairKeyOf } from "./item-limits.ts";
import { comparePoints, costOf, paidPoints } from "./price-worth.ts";
import { isAtLeast, isTwoHanded, isWorthwhileGain, oneDecimal, wearsTwoHander } from "./scoring.ts";
import { isOwnedSource } from "./sources.ts";
import type { BuyDetails, Candidate, Character, FolderData, Snapshot } from "./types.ts";
import { gainOverWorn, sharedBaseline } from "./upgrades.ts";
import type { HandPicks, SlotFinder, SlotSearch } from "./upgrades.ts";

const LISTED_HOLDINGS: Piece["holding"][] = ["auction", "owned", "worn"];

export interface Buy extends Candidate {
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

function buyOf(search: SlotSearch, piece: Piece, outfit: Outfit): Buy {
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
      replacedAt: outfit.replacedAt,
      anySuffix: piece.holding === "auction" && Boolean(piece.item.randomSuffixes),
      worn: piece.holding === "worn",
      worth: gain - paidPoints(piece.itemCost) - paidPoints(outfit.enchant?.cost || null)
    }
  };
}

function compareBuys(first: Buy, second: Buy): number {
  return comparePoints(first.buy.worth, second.buy.worth) || first.availableLevel - second.availableLevel || costOf(first.buy) - costOf(second.buy) || Number(isMadeByOthers(first.buy.enchant)) - Number(isMadeByOthers(second.buy.enchant));
}

function bestCopies(search: SlotSearch, buys: Buy[]): Buy[] {
  const itemIds = new Set<number>();
  return buys.filter(function isBestCopy(buy) {
    const isAnotherCopy = itemIds.has(buy.item.id);
    if (!buy.buy.worn) {
      itemIds.add(buy.item.id);
    }
    return buy.buy.worn || !isAnotherCopy || search.slotDefinition.pairedWith !== undefined || buy.item.slot === "WEAPON";
  });
}

function buysOf(search: SlotSearch, market: SlotMarket): Buy[] {
  const buys: Buy[] = [];
  for (const piece of market.pieces) {
    if (LISTED_HOLDINGS.indexOf(piece.holding) === -1 || piece.wornFrom > search.maximumLevel) {
      continue;
    }
    const outfit = outfitOf(market, piece);
    if (outfit !== null) {
      buys.push(buyOf(search, piece, outfit));
    }
  }
  return bestCopies(search, buys.sort(compareBuys));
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

export function isOneHandedBuy(buy: Buy): boolean {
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

export function buysOfPlayer(snapshot: Snapshot, character: Character, folder: FolderData): BuysIn {
  const offers = enchantOffers(snapshot, character, folder);
  const gold = savedGold(snapshot, character, folder);
  const stock = stockOf(snapshot, folder);
  const markets = new Map<string, SlotMarket>();
  function marketFor(shown: SlotSearch): SlotMarket {
    let market = markets.get(shown.slotDefinition.key);
    if (market === undefined) {
      market = slotMarket(shown, offers, gold, stock);
      markets.set(shown.slotDefinition.key, market);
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
