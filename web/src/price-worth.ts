import { COPPER_PER_GOLD } from "./prices.ts";
import type { BuyDetails, Weights } from "./types.ts";

const MAIN_STAT_PER_GOLD = 1.5;
const LEVELS_TO_EARN_IT_BACK = 10;
const FULL_BAR_LEVEL = 20;
const KIT_SHARE = 0.5;

function pointsPerGold(weights: Weights): number {
  return MAIN_STAT_PER_GOLD * weights.MAIN_STAT_POINTS;
}

export function pricePoints(cost: number, weights: Weights): number {
  return pointsPerGold(weights) * cost / COPPER_PER_GOLD;
}

export function fewestPoints(weights: Weights, level: number): number {
  return pointsPerGold(weights) * Math.min(1, level / FULL_BAR_LEVEL);
}

export function paidPoints(cost: number | null, weights: Weights, level: number): number {
  if (!cost) {
    return 0;
  }
  return fewestPoints(weights, level) + pricePoints(cost, weights);
}

export function kitPoints(cost: number, weights: Weights, level: number): number {
  return KIT_SHARE * fewestPoints(weights, level) + pricePoints(cost, weights);
}

export function overLevels(points: number): number {
  return points * LEVELS_TO_EARN_IT_BACK;
}

export function costOf(buy: Pick<BuyDetails, "itemCost" | "enchant">): number {
  return (buy.itemCost || 0) + (buy.enchant?.cost || 0);
}
