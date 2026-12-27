import { COPPER_PER_GOLD } from "./prices.ts";
import type { BuyDetails } from "./types.ts";

export const POINTS_PER_PURCHASE = 1;
const POINTS_PER_GOLD = 1;
const CHEAP_BELOW = COPPER_PER_GOLD;
const LEVELS_WHEN_CHEAP = 1;
const COPPER_PER_LEVELS = 10 * COPPER_PER_GOLD;
const LEVELS_PER_STARTED_TEN_GOLD = 3;

export function paidPoints(cost: number | null): number {
  if (!cost) {
    return 0;
  }
  return POINTS_PER_PURCHASE + POINTS_PER_GOLD * cost / COPPER_PER_GOLD;
}

export function comparePoints(first: number, second: number): number {
  return Math.round((second - first) * COPPER_PER_GOLD);
}

export function levelsNeeded(cost: number): number {
  if (cost < CHEAP_BELOW) {
    return LEVELS_WHEN_CHEAP;
  }
  return LEVELS_PER_STARTED_TEN_GOLD * Math.ceil(cost / COPPER_PER_LEVELS);
}

export function costOf(buy: BuyDetails): number {
  return (buy.itemCost || 0) + (buy.enchant?.cost || 0);
}
