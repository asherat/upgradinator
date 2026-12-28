import { outfitsWith } from "./buy-outfits.ts";
import type { Purse } from "./buy-outfits.ts";
import { isChange } from "./buy-steps.ts";
import type { BuyStep } from "./buy-steps.ts";
import { offersLeft } from "./enchant-options.ts";
import { stretchesAtAnyLevel } from "./level-plan.ts";
import { oneDecimal } from "./scoring.ts";
import type { EnchantChoice } from "./types.ts";

function dressedAgain(step: BuyStep, purse: Purse): BuyStep | null {
  const dressed = stretchesAtAnyLevel(outfitsWith(step.search, [step.outfit.piece], purse))(step.from, step.until);
  if (dressed === null || !isChange(dressed)) {
    return null;
  }
  const gain = oneDecimal(step.gain + dressed.choice.value - step.outfit.value);
  return Object.assign({}, step, { outfit: dressed.choice, gain: gain });
}

function fitted(step: BuyStep, purse: Purse): BuyStep | null {
  const enchant = step.outfit.enchant;
  if (enchant === null || purse.offers.some(function isStillLeft(offer) { return offer.choice === enchant; })) {
    return step;
  }
  return dressedAgain(step, purse);
}

export function withKitsLeft(steps: BuyStep[], purse: Purse): BuyStep[] {
  const taken: EnchantChoice[] = [];
  const kept: BuyStep[] = [];
  for (const step of steps) {
    const left = fitted(step, { offers: offersLeft(purse.offers, taken), gold: purse.gold });
    if (left === null) {
      continue;
    }
    kept.push(left);
    if (left.outfit.enchant !== null) {
      taken.push(left.outfit.enchant);
    }
  }
  return kept;
}
