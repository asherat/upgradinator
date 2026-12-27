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

interface Levels {
  from: number;
  until: number;
}

function levelsOf(outfit: Outfit): Levels {
  return { from: outfit.wornFrom, until: outfit.wornUntil };
}

function compareLevels(first: Levels, second: Levels): number {
  return first.from - second.from;
}

function firstFreeLevels(from: number, blocked: Levels[]): Levels {
  const free: Levels = { from: from, until: PLAN_END };
  for (const levels of blocked.sort(compareLevels)) {
    if (levels.from > free.from) {
      free.until = levels.from;
      return free;
    }
    free.from = Math.max(free.from, levels.until);
  }
  return free;
}

function rivalsAmong(taken: Dressed[], outfit: Outfit): Levels[] {
  return taken.filter(function isRival(dressed) {
    return pairKeyOf(dressed.choice.item) === pairKeyOf(outfit.item);
  });
}

function wornOver(outfit: Outfit, levels: Levels): Outfit {
  return Object.assign({}, outfit, { wornFrom: levels.from, wornUntil: levels.until });
}

function handedOverBy(taken: Dressed[]): Outfit[] {
  return taken.map(function afterwards(dressed, position): Outfit {
    const free = firstFreeLevels(dressed.until, rivalsAmong(taken.slice(position + 1), dressed.choice));
    return Object.assign(wornOver(dressed.choice, free), { price: 0, shortestWear: 0 });
  }).filter(function isWornAgain(outfit) {
    return outfit.wornFrom < outfit.wornUntil;
  });
}

function outfitsBeside(outfits: Outfit[], taken: Dressed[]): Outfit[] {
  const handedOver = handedOverBy(taken);
  return outfits.filter(function isLeft(outfit) {
    return !isAmong(taken, outfit);
  }).map(function whenFree(outfit): Outfit {
    const better = handedOver.filter(function isBetter(other) {
      return other.value > outfit.value;
    });
    return wornOver(outfit, firstFreeLevels(outfit.wornFrom, rivalsAmong(taken, outfit).concat(better.map(levelsOf))));
  }).concat(handedOver);
}

function isAmong(taken: Dressed[], outfit: Outfit): boolean {
  return taken.some(function isSamePiece(dressed) {
    return dressed.choice.piece === outfit.piece;
  });
}

function changesInPair(outfits: Outfit[], level: number): Dressed[] {
  const first = wornOverLevels(outfits, level);
  const second = wornOverLevels(outfitsBeside(outfits, first), level).filter(function isNew(dressed) {
    return !isAmong(first, dressed.choice);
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
