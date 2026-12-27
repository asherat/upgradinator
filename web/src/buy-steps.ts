import { isWorn } from "./buy-outfits.ts";
import type { Outfit } from "./buy-outfits.ts";
import { PLAN_END, planTo, spansStartingWith, stretchesOf } from "./level-plan.ts";
import type { Choice, Stretch } from "./level-plan.ts";
import { exactSlotGain } from "./scoring.ts";
import type { SlotDefinition } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

export interface BuyStep {
  slotDefinition: SlotDefinition;
  outfit: Outfit;
  from: number;
  until: number;
  gain: number;
}

export type Dressed = Stretch<Outfit>;

export function orBare(outfits: Outfit[], level: number): Choice[] {
  const bare: Choice = { wornFrom: level, wornUntil: PLAN_END, value: 0, price: 0, shortestWear: 0 };
  return [bare, ...outfits];
}

function isDressed(stretch: Stretch<Choice>): stretch is Dressed {
  return "piece" in stretch.choice;
}

export function dressedAmong(stretches: Stretch<Choice>[]): Dressed[] {
  return stretches.filter(isDressed);
}

export function wornOverLevels(outfits: Outfit[], level: number): Dressed[] {
  const plan = planTo(PLAN_END, level, stretchesOf(orBare(outfits, level)));
  return dressedAmong(spansStartingWith(plan, plan.spans[level]));
}

export function isChange(dressed: Dressed): boolean {
  return dressed.choice.enchant !== null || !isWorn(dressed.choice.piece);
}

export function stepOf(search: SlotSearch, dressed: Dressed): BuyStep {
  return { slotDefinition: search.slotDefinition, outfit: dressed.choice, from: dressed.from, until: dressed.until, gain: exactSlotGain(search.slotDefinition, search.snapshot, dressed.choice.item, search.weights) };
}

export function stepsInSlot(search: SlotSearch, outfits: Outfit[]): BuyStep[] {
  return wornOverLevels(outfits, search.snapshot.level).filter(isChange).map(function stepIn(dressed) {
    return stepOf(search, dressed);
  });
}
