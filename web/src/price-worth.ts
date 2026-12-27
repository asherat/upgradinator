import { COPPER_PER_GOLD } from "./prices.ts";
import type { BuyDetails } from "./types.ts";

export const POINTS_PER_PURCHASE = 1;
const POINTS_PER_GOLD = 1;
const LEVELS_TO_EARN_IT_BACK = 10;

export function paidPoints(cost: number | null): number {
  if (!cost) {
    return 0;
  }
  return POINTS_PER_PURCHASE + POINTS_PER_GOLD * cost / COPPER_PER_GOLD;
}

export function paidOverLevels(cost: number | null): number {
  return paidPoints(cost) * LEVELS_TO_EARN_IT_BACK;
}

export function costOf(buy: BuyDetails): number {
  return (buy.itemCost || 0) + (buy.enchant?.cost || 0);
}
