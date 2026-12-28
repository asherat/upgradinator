import { COPPER_PER_GOLD } from "./prices.ts";
import type { BuyDetails, Weights } from "./types.ts";

const MAIN_STAT_PER_GOLD = 1.5;
const LEVELS_TO_EARN_IT_BACK = 10;
const OWN_KIT_SHARE = 0.5;

export function fewestPoints(weights: Weights): number {
  return MAIN_STAT_PER_GOLD * weights.MAIN_STAT_POINTS;
}

export function paidPoints(cost: number | null, weights: Weights): number {
  if (!cost) {
    return 0;
  }
  return fewestPoints(weights) * (1 + cost / COPPER_PER_GOLD);
}

export function enchantPoints(cost: number, weights: Weights): number {
  if (cost === 0) {
    return fewestPoints(weights) * OWN_KIT_SHARE;
  }
  return paidPoints(cost, weights);
}

export function overLevels(points: number): number {
  return points * LEVELS_TO_EARN_IT_BACK;
}

export function costOf(buy: Pick<BuyDetails, "itemCost" | "enchant">): number {
  return (buy.itemCost || 0) + (buy.enchant?.cost || 0);
}
