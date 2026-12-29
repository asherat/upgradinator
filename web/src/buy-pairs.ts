import { isWorn, isWorthWearing } from "./buy-outfits.ts";
import type { Outfit } from "./buy-outfits.ts";
import { isChange, stepOf, wornOverLevels } from "./buy-steps.ts";
import type { BuyStep, Dressed } from "./buy-steps.ts";
import { pairKeyOf } from "./item-limits.ts";
import { PLAN_END } from "./level-plan.ts";
import type { Item } from "./types.ts";
import type { SlotSearch } from "./upgrades.ts";

interface Finger {
  search: SlotSearch;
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

function fingerOf(search: SlotSearch): Finger {
  return { search: search, item: search.snapshot.equipment[search.slotDefinition.key] || null, value: search.baseline, step: null };
}

function fingerFor(outfit: Outfit, fingers: Finger[]): Finger {
  const taken = fingers.find(function holdsItOrRival(finger) {
    return finger.item !== null && pairKeyOf(finger.item) === pairKeyOf(outfit.item);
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

function beatsRingOn(finger: Finger, outfit: Outfit): boolean {
  return finger.step !== null || isWorn(outfit.piece) || isWorthWearing(outfit.value, finger.value, outfit.leastGain);
}

function without(outfits: Outfit[], turnedDown: Outfit): Outfit[] {
  return outfits.filter(function isOther(outfit) {
    return outfit.piece !== turnedDown.piece || outfit.enchant !== turnedDown.enchant;
  });
}

export function stepsInPair(weaker: SlotSearch, stronger: SlotSearch, outfits: Outfit[]): BuyStep[] {
  const fingers = [fingerOf(weaker), fingerOf(stronger)];
  const steps: BuyStep[] = [];
  for (const dressed of changesInPair(outfits, weaker.snapshot.level).sort(compareChanges)) {
    const outfit = dressed.choice;
    const finger = fingerFor(outfit, fingers);
    if (!beatsRingOn(finger, outfit)) {
      return stepsInPair(weaker, stronger, without(outfits, outfit));
    }
    if (finger.step !== null) {
      finger.step.until = dressed.from;
    }
    const step = Object.assign(stepOf(finger.search, dressed), { until: PLAN_END });
    finger.item = outfit.item;
    finger.value = outfit.value;
    finger.step = step;
    steps.push(step);
  }
  return steps;
}
