import { isWorthWearing } from "./buy-outfits.ts";
import type { Outfit } from "./buy-outfits.ts";
import { dressedAmong, isChange, orBare } from "./buy-steps.ts";
import type { BuyStep, Dressed } from "./buy-steps.ts";
import { isWornOnce, pairKeyOf } from "./item-limits.ts";
import { bestStart, PLAN_END, planTo, spansStartingWith, stretchesAtAnyLevel, stretchesOf, worthOfStart } from "./level-plan.ts";
import type { Choice, LevelPlan, Span, SpanFinder, Stretch } from "./level-plan.ts";
import { exactSlotGain, isTwoHanded, oneDecimal, wearsTwoHander } from "./scoring.ts";
import { isOwnedSource } from "./sources.ts";
import type { SlotSearch } from "./upgrades.ts";

type AnyStretch = Stretch<Choice>;

interface Hand {
  onTime: SpanFinder<AnyStretch>;
  atAnyLevel: SpanFinder<AnyStretch>;
}

interface HandsSpan extends Span {
  main: AnyStretch[];
  off: AnyStretch[];
}

interface HandsPlan {
  worth: number;
  main: Dressed[];
  off: Dressed[];
}

interface Clash {
  main: Outfit;
  off: Outfit;
}

function isTwoHandedOutfit(outfit: Outfit): boolean {
  return isTwoHanded(outfit.item);
}

function isOneHandedOutfit(outfit: Outfit): boolean {
  return !isTwoHanded(outfit.item);
}

function handOf(outfits: Outfit[], level: number): Hand {
  const choices = orBare(outfits, level);
  return { onTime: stretchesOf(choices), atAnyLevel: stretchesAtAnyLevel(choices) };
}

function canStartPair(search: SlotSearch, from: number, firsts: Dressed[]): boolean {
  const startsOnTime = from === search.snapshot.level || firsts.some(function isNew(first) {
    return first.choice.wornFrom === from;
  });
  if (!startsOnTime || !wearsTwoHander(search.snapshot)) {
    return startsOnTime;
  }
  let value = 0;
  let leastGain = 0;
  for (const first of firsts) {
    value += first.choice.value;
    leastGain += first.choice.leastGain;
  }
  return isWorthWearing(value, search.twoHandedBaseline, leastGain);
}

function pairSpans(search: SlotSearch, mainHand: Hand, offHand: Hand): SpanFinder<HandsSpan> {
  const level = search.snapshot.level;
  const plansTo = new Map<number, LevelPlan<AnyStretch>[]>();
  function handPlansTo(until: number): LevelPlan<AnyStretch>[] {
    let plans = plansTo.get(until);
    if (plans === undefined) {
      plans = [planTo(until, level, mainHand.onTime), planTo(until, level, offHand.onTime)];
      plansTo.set(until, plans);
    }
    return plans;
  }
  return function pairOver(from, until): HandsSpan | null {
    const [mainPlan, offPlan] = handPlansTo(until);
    const mainStart = bestStart(mainPlan, from, mainHand.atAnyLevel);
    const offStart = bestStart(offPlan, from, offHand.atAnyLevel);
    const main = spansStartingWith(mainPlan, mainStart);
    const off = spansStartingWith(offPlan, offStart);
    if (!canStartPair(search, from, dressedAmong([...main.slice(0, 1), ...off.slice(0, 1)]))) {
      return null;
    }
    return { from: from, until: until, worth: worthOfStart(mainPlan, mainStart) + worthOfStart(offPlan, offStart), main: main, off: off };
  };
}

function planHands(search: SlotSearch, mains: Outfit[], offs: Outfit[]): HandsPlan {
  const level = search.snapshot.level;
  const twoHanders = stretchesOf<Choice>(mains.filter(isTwoHandedOutfit));
  const pairs = pairSpans(search, handOf(mains.filter(isOneHandedOutfit), level), handOf(offs, level));
  const plan = planTo(PLAN_END, level, function handsOver(from, until): HandsSpan | null {
    const pair = pairs(from, until);
    const twoHander = twoHanders(from, until);
    if (twoHander === null || (pair !== null && pair.worth > twoHander.worth)) {
      return pair;
    }
    return { from: from, until: until, worth: twoHander.worth, main: [twoHander], off: [] };
  });
  const spans = spansStartingWith(plan, plan.spans[level]);
  return {
    worth: plan.worthFrom[level],
    main: dressedAmong(spans.flatMap(function mainOf(span) { return span.main; })),
    off: dressedAmong(spans.flatMap(function offOf(span) { return span.off; }))
  };
}

function isOnlyCopy(main: Outfit, off: Outfit): boolean {
  const source = main.piece.source;
  if (source !== null && isOwnedSource(source)) {
    return source === off.piece.source;
  }
  return false;
}

function cannotBoth(main: Outfit, off: Outfit): boolean {
  return isOnlyCopy(main, off) || (isWornOnce(main.item) && pairKeyOf(main.item) === pairKeyOf(off.item));
}

function clashIn(plan: HandsPlan): Clash | null {
  for (const main of plan.main) {
    for (const off of plan.off) {
      if (main.from < off.until && off.from < main.until && cannotBoth(main.choice, off.choice)) {
        return { main: main.choice, off: off.choice };
      }
    }
  }
  return null;
}

function withoutPiece(outfits: Outfit[], left: Outfit): Outfit[] {
  return outfits.filter(function isOther(outfit) {
    return outfit.piece !== left.piece;
  });
}

function planWithoutClash(search: SlotSearch, mains: Outfit[], offs: Outfit[]): HandsPlan {
  const plan = planHands(search, mains, offs);
  const clash = clashIn(plan);
  if (clash === null) {
    return plan;
  }
  const inMainHand = planWithoutClash(search, mains, withoutPiece(offs, clash.off));
  const inOffHand = planWithoutClash(search, withoutPiece(mains, clash.main), offs);
  if (inOffHand.worth > inMainHand.worth) {
    return inOffHand;
  }
  return inMainHand;
}

function valueWornAt(dressed: Dressed[], level: number): number {
  const worn = dressed.find(function isWornThen(stretch) {
    return stretch.from <= level && level < stretch.until;
  });
  return worn?.choice.value || 0;
}

export function stepsInHands(mainHand: SlotSearch, offHand: SlotSearch, mains: Outfit[], offs: Outfit[]): BuyStep[] {
  const plan = planWithoutClash(mainHand, mains, offs);
  function gainOf(search: SlotSearch, dressed: Dressed): number {
    if (isTwoHanded(dressed.choice.item) || !wearsTwoHander(search.snapshot)) {
      return exactSlotGain(search.slotDefinition, search.snapshot, dressed.choice.item, search.weights);
    }
    return oneDecimal(valueWornAt(plan.main, dressed.from) + valueWornAt(plan.off, dressed.from) - mainHand.twoHandedBaseline);
  }
  function stepsIn(search: SlotSearch, dressedInHand: Dressed[]): BuyStep[] {
    return dressedInHand.filter(isChange).map(function stepOf(dressed): BuyStep {
      return { slotDefinition: search.slotDefinition, outfit: dressed.choice, from: dressed.from, until: dressed.until, gain: gainOf(search, dressed) };
    });
  }
  return stepsIn(mainHand, plan.main).concat(stepsIn(offHand, plan.off));
}
