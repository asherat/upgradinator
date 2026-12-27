import { isWorn } from "./buy-outfits.ts";
import type { Outfit } from "./buy-outfits.ts";
import { isChange, wornOverLevels } from "./buy-steps.ts";
import type { BuyStep, Dressed } from "./buy-steps.ts";
import { pairKeyOf } from "./item-limits.ts";
import { PLAN_END } from "./level-plan.ts";
import { exactSlotGain, itemScore } from "./scoring.ts";
import type { Item, SlotDefinition } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

interface Finger {
  slotDefinition: SlotDefinition;
  item: Item | null;
  value: number;
  step: BuyStep | null;
}

function excludesOther(first: Outfit, second: Outfit): boolean {
  return first.piece === second.piece || pairKeyOf(first.item) === pairKeyOf(second.item);
}

function startOf(dressed: Dressed): number {
  return dressed.from;
}

function firstClash(outfit: Outfit, taken: Dressed[]): number {
  return Math.min(PLAN_END, ...taken.filter(function clashes(dressed) {
    return excludesOther(dressed.choice, outfit);
  }).map(startOf));
}

function handedOverBy(taken: Dressed[]): Outfit[] {
  return taken.map(function afterwards(dressed, position): Outfit {
    return Object.assign({}, dressed.choice, { wornFrom: dressed.until, wornUntil: firstClash(dressed.choice, taken.slice(position + 1)), price: 0, shortestWear: 0 });
  });
}

function outfitsBeside(outfits: Outfit[], taken: Dressed[]): Outfit[] {
  const handedOver = handedOverBy(taken);
  return outfits.map(function untilReplaced(outfit): Outfit {
    const betterHandedOver = handedOver.filter(function isBetter(other) {
      return other.value > outfit.value;
    }).map(function startOfOther(other) {
      return other.wornFrom;
    });
    return Object.assign({}, outfit, { wornUntil: Math.min(firstClash(outfit, taken), ...betterHandedOver) });
  }).concat(handedOver);
}

function isHandedOver(dressed: Dressed, taken: Dressed[]): boolean {
  return taken.some(function hadIt(earlier) {
    return earlier.choice.piece === dressed.choice.piece;
  });
}

function changesInPair(outfits: Outfit[], level: number): Dressed[] {
  const first = wornOverLevels(outfits, level);
  const second = wornOverLevels(outfitsBeside(outfits, first), level).filter(function isNew(dressed) {
    return !isHandedOver(dressed, first);
  });
  return first.concat(second).filter(isChange);
}

function compareChanges(first: Dressed, second: Dressed): number {
  return first.from - second.from || Number(isWorn(second.choice.piece)) - Number(isWorn(first.choice.piece)) || second.choice.value - first.choice.value;
}

function fingerOf(search: SlotSearch, slotDefinition: SlotDefinition): Finger {
  const item = search.snapshot.equipment[slotDefinition.key] || null;
  return { slotDefinition: slotDefinition, item: item, value: itemScore(item, search.weights, slotDefinition.key), step: null };
}

function fingerFor(outfit: Outfit, fingers: Finger[]): Finger {
  const taken = fingers.find(function holdsItOrRival(finger) {
    return finger.item !== null && (finger.item === outfit.piece.item || pairKeyOf(finger.item) === pairKeyOf(outfit.item));
  });
  if (taken !== undefined) {
    return taken;
  }
  return fingers.reduce(function weakerOf(weakest, finger) {
    if (finger.value < weakest.value) {
      return finger;
    }
    return weakest;
  });
}

export function stepsInPair(search: SlotSearch, beside: SlotDefinition, outfits: Outfit[]): BuyStep[] {
  const fingers = [fingerOf(search, search.slotDefinition), fingerOf(search, beside)];
  return changesInPair(outfits, search.snapshot.level).sort(compareChanges).map(function putOn(dressed): BuyStep {
    const outfit = dressed.choice;
    const finger = fingerFor(outfit, fingers);
    if (finger.step !== null) {
      finger.step.until = dressed.from;
    }
    const step: BuyStep = { slotDefinition: finger.slotDefinition, outfit: outfit, from: dressed.from, until: PLAN_END, gain: exactSlotGain(finger.slotDefinition, search.snapshot, outfit.item, search.weights) };
    finger.item = outfit.item;
    finger.value = outfit.value;
    finger.step = step;
    return step;
  });
}
