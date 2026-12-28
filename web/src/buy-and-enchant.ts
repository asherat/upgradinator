import { stepsInHands } from "./buy-hands.ts";
import { withKitsLeft } from "./buy-kits.ts";
import { buySearch, isSoon, isWorn, outfitsFor } from "./buy-outfits.ts";
import type { Outfit, Purse } from "./buy-outfits.ts";
import { stepsInPair } from "./buy-pairs.ts";
import { stockOf } from "./buy-pieces.ts";
import type { Stock } from "./buy-pieces.ts";
import { stepsInSlot } from "./buy-steps.ts";
import type { BuyStep } from "./buy-steps.ts";
import { enchantOffers, isMadeByOthers, savedGold } from "./enchant-options.ts";
import type { EnchantOffer } from "./enchant-options.ts";
import { isWornOnce, pairKeyOf } from "./item-limits.ts";
import { MAX_CHARACTER_LEVEL } from "./route.ts";
import { activeSpec, pairedSlotOf, slotDefinitionByKey } from "./scoring.ts";
import type { BuyDetails, Candidate, Character, FolderData, SlotDefinition, Snapshot, UpgradeOptions } from "./types.ts";
import type { SlotRanking, SlotSearch } from "./upgrades.ts";

interface Shopper {
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  purse: Purse;
  stock: Stock;
}

interface SlotPlan {
  search: SlotSearch;
  outfits: Outfit[];
  steps: BuyStep[];
}

function searchIn(shopper: Shopper, slotDefinition: SlotDefinition): SlotSearch {
  return buySearch(slotDefinition, shopper.snapshot, shopper.character, activeSpec(shopper.character, shopper.snapshot), shopper.folder);
}

function outfitsIn(shopper: Shopper, search: SlotSearch): Outfit[] {
  return outfitsFor(search, shopper.purse, shopper.stock);
}

function weakerFirst(first: SlotSearch, second: SlotSearch): [SlotSearch, SlotSearch] {
  if (second.baseline < first.baseline) {
    return [second, first];
  }
  return [first, second];
}

function pairSteps(shopper: Shopper, slotDefinition: SlotDefinition, pairedWith: SlotDefinition): BuyStep[] {
  const [weaker, stronger] = weakerFirst(searchIn(shopper, slotDefinition), searchIn(shopper, pairedWith));
  return stepsInPair(weaker, stronger, outfitsIn(shopper, weaker));
}

function handSteps(shopper: Shopper, mainHand: SlotDefinition, offHand: SlotDefinition): BuyStep[] {
  const main = searchIn(shopper, mainHand);
  const off = searchIn(shopper, offHand);
  return stepsInHands(main, off, outfitsIn(shopper, main), outfitsIn(shopper, off));
}

function slotPlan(shopper: Shopper, slotDefinition: SlotDefinition): SlotPlan {
  const search = searchIn(shopper, slotDefinition);
  const outfits = outfitsIn(shopper, search);
  return { search: search, outfits: outfits, steps: stepsInSlot(search, outfits) };
}

function limitedGain(plan: SlotPlan): number {
  return Math.max(0, ...plan.steps.filter(function isLimited(step) {
    return isWornOnce(step.outfit.item);
  }).map(function gainOf(step) {
    return step.gain;
  }));
}

function compareLimitedGains(first: SlotPlan, second: SlotPlan): number {
  return limitedGain(second) - limitedGain(first);
}

function singleSlotSteps(plans: SlotPlan[]): BuyStep[] {
  const taken = new Set<string>();
  function isTaken(outfit: Outfit): boolean {
    return !isWorn(outfit.piece) && isWornOnce(outfit.item) && taken.has(pairKeyOf(outfit.item));
  }
  return plans.sort(compareLimitedGains).flatMap(function stepsLeft(plan) {
    let steps = plan.steps;
    if (steps.some(function holdsTaken(step) { return isTaken(step.outfit); })) {
      steps = stepsInSlot(plan.search, plan.outfits.filter(function isFree(outfit) { return !isTaken(outfit); }));
    }
    for (const step of steps) {
      if (isWornOnce(step.outfit.item)) {
        taken.add(pairKeyOf(step.outfit.item));
      }
    }
    return steps;
  });
}

function stepsInEverySlot(shopper: Shopper): BuyStep[] {
  const handled = new Set<string>();
  const steps: BuyStep[] = [];
  const singles: SlotPlan[] = [];
  for (const slotDefinition of window.GAME_RULES.equipmentSlots) {
    if (slotDefinition.cosmetic || handled.has(slotDefinition.key)) {
      continue;
    }
    const pairedWith = pairedSlotOf(slotDefinition);
    const offHand = slotDefinitionByKey("OFF_HAND");
    if (pairedWith !== null) {
      handled.add(pairedWith.key);
      steps.push(...pairSteps(shopper, slotDefinition, pairedWith));
    } else if (slotDefinition.key === "MAIN_HAND" && offHand !== null) {
      handled.add(offHand.key);
      steps.push(...handSteps(shopper, slotDefinition, offHand));
    } else {
      singles.push(slotPlan(shopper, slotDefinition));
    }
  }
  return steps.concat(singleSlotSteps(singles));
}

function buyDetails(step: BuyStep): BuyDetails {
  const piece = step.outfit.piece;
  return {
    enchant: step.outfit.enchant,
    itemCost: piece.itemCost,
    source: piece.source,
    wornUntil: Math.min(step.until, MAX_CHARACTER_LEVEL),
    anySuffix: piece.holding === "auction" && Boolean(piece.item.randomSuffixes),
    worn: isWorn(piece)
  };
}

function optionsOf(step: BuyStep): UpgradeOptions {
  const candidate: Candidate = { item: step.outfit.item, availableLevel: step.from, routeLeg: null, gain: step.gain, buy: buyDetails(step) };
  return { slotDefinition: step.slotDefinition, best: candidate, quicker: null, onTheWay: null, priority: step.gain };
}

function compareSteps(first: BuyStep, second: BuyStep): number {
  return first.from - second.from || second.gain - first.gain;
}

function countedOffers(offers: EnchantOffer[], usesOtherEnchanters: boolean): EnchantOffer[] {
  if (usesOtherEnchanters) {
    return offers;
  }
  return offers.filter(function isOwnWay(offer) {
    return !isMadeByOthers(offer.choice);
  });
}

export function plannedBuys(snapshot: Snapshot, character: Character, folder: FolderData, usesOtherEnchanters: boolean): SlotRanking {
  const purse: Purse = { offers: countedOffers(enchantOffers(snapshot, character, folder), usesOtherEnchanters), gold: savedGold(snapshot, character, folder) };
  const shopper: Shopper = { snapshot: snapshot, character: character, folder: folder, purse: purse, stock: stockOf(snapshot, folder) };
  const steps = stepsInEverySlot(shopper).filter(function isShownSoon(step) {
    return isSoon(step.from, snapshot);
  }).sort(compareSteps);
  const fitted = withKitsLeft(steps, purse, function searchFor(slotDefinition) {
    return searchIn(shopper, slotDefinition);
  });
  const ranking: SlotRanking = { optionsBySlot: {}, allOptions: [] };
  for (const step of fitted.sort(compareSteps)) {
    if (step.outfit.piece.holding === "planned") {
      continue;
    }
    const options = optionsOf(step);
    ranking.allOptions.push(options);
    ranking.optionsBySlot[step.slotDefinition.key] = ranking.optionsBySlot[step.slotDefinition.key] || options;
  }
  return ranking;
}
