import { outfitsWith } from "./buy-outfits.ts";
import type { Purse } from "./buy-outfits.ts";
import { isChange } from "./buy-steps.ts";
import type { BuyStep } from "./buy-steps.ts";
import { offersLeft } from "./enchant-options.ts";
import { stretchesAtAnyLevel } from "./level-plan.ts";
import { oneDecimal } from "./scoring.ts";
import type { EnchantChoice, SlotDefinition } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

type SearchFinder = (slotDefinition: SlotDefinition) => SlotSearch;

function dressedAgain(step: BuyStep, search: SlotSearch, purse: Purse): BuyStep[] {
  const dressed = stretchesAtAnyLevel(outfitsWith(search, step.outfit.piece, purse))(step.from, step.until);
  if (dressed === null || !isChange(dressed)) {
    return [];
  }
  const gain = oneDecimal(step.gain + dressed.choice.value - step.outfit.value);
  return [Object.assign({}, step, { outfit: dressed.choice, gain: gain })];
}

export function withKitsLeft(steps: BuyStep[], purse: Purse, searchIn: SearchFinder): BuyStep[] {
  const taken: EnchantChoice[] = [];
  function fitted(step: BuyStep): BuyStep[] {
    const enchant = step.outfit.enchant;
    const offers = offersLeft(purse.offers, taken);
    if (enchant === null || offers.some(function isStillLeft(offer) { return offer.choice === enchant; })) {
      return [step];
    }
    return dressedAgain(step, searchIn(step.slotDefinition), { offers: offers, gold: purse.gold });
  }
  return steps.flatMap(function takeKit(step) {
    const steppedAgain = fitted(step);
    for (const { outfit } of steppedAgain) {
      if (outfit.enchant !== null) {
        taken.push(outfit.enchant);
      }
    }
    return steppedAgain;
  });
}
