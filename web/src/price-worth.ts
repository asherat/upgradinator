import "./legacy.ts";
import { COPPER_PER_GOLD } from "./prices.ts";
import { isAtLeast, isTwoHanded } from "./scoring.ts";
import type { BuyDetails, Candidate } from "./types.ts";

const CHEAP_BELOW = COPPER_PER_GOLD;
const LEVELS_WHEN_CHEAP = 1;
const COPPER_PER_LEVELS = 10 * COPPER_PER_GOLD;
const LEVELS_PER_STARTED_TEN_GOLD = 3;
const PRICE_STEPS = [COPPER_PER_GOLD, 10 * COPPER_PER_GOLD, 100 * COPPER_PER_GOLD];
const WORTH_PER_STEP = 1.5;
const GAIN_STEPS = 10;
const LEAST_GAIN = 1;

export function levelsNeeded(cost: number): number {
  if (cost < CHEAP_BELOW) {
    return LEVELS_WHEN_CHEAP;
  }
  return LEVELS_PER_STARTED_TEN_GOLD * Math.ceil(cost / COPPER_PER_LEVELS);
}

function stepsBelowTop(cost: number): number {
  return PRICE_STEPS.filter(function isAbove(price) {
    return price > cost;
  }).length;
}

export function worthAtPrice(gain: number, cost: number): number {
  return Math.round(gain * GAIN_STEPS) * Math.pow(WORTH_PER_STEP, stepsBelowTop(cost));
}

export function isWorthMoney(gain: number): boolean {
  return isAtLeast(gain, LEAST_GAIN);
}

export function costOf(buy: BuyDetails): number {
  return (buy.itemCost || 0) + (buy.enchant?.cost || 0);
}

function isBetterValue(rival: Candidate, candidate: Candidate): boolean {
  if (rival.buy === undefined || candidate.buy === undefined || isTwoHanded(rival.item) !== isTwoHanded(candidate.item)) {
    return false;
  }
  const rivalCost = costOf(rival.buy);
  const cost = costOf(candidate.buy);
  return stepsBelowTop(rivalCost) > stepsBelowTop(cost) && worthAtPrice(rival.gain, rivalCost) >= worthAtPrice(candidate.gain, cost);
}

function isBuy(candidate: Candidate): boolean {
  return candidate.buy !== undefined;
}

export function withoutPoorValue(candidates: Candidate[]): Candidate[] {
  if (!candidates.some(isBuy)) {
    return candidates;
  }
  return candidates.filter(function isNotBeaten(candidate) {
    return !candidates.some(function beatsIt(rival) {
      return isBetterValue(rival, candidate);
    });
  });
}
