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
  isPair: boolean;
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
    return { isPair: true, from: from, until: until, worth: worthOfStart(mainPlan, mainStart) + worthOfStart(offPlan, offStart), main: main, off: off };
  };
}

function emptyPlan(): LevelPlan<HandsSpan> {
  const plan: LevelPlan<HandsSpan> = { end: PLAN_END, worthFrom: [], spans: [] };
  plan.worthFrom[PLAN_END] = 0;
  return plan;
}

function startAt(plan: LevelPlan<HandsSpan>, from: number, start: HandsSpan | null, worth: number): void {
  plan.spans[from] = start;
  plan.worthFrom[from] = worth;
}

function handsWornFrom(level: number, twoHanders: SpanFinder<HandsSpan>, pairs: SpanFinder<HandsSpan>): HandsSpan[] {
  const anyHands = emptyPlan();
  const afterPair = emptyPlan();
  for (let from = PLAN_END - 1; from >= level; from--) {
    const twoHander = bestStart(anyHands, from, twoHanders);
    const twoHanderWorth = worthOfStart(anyHands, twoHander);
    const pair = bestStart(afterPair, from, pairs);
    const pairWorth = worthOfStart(afterPair, pair);
    startAt(afterPair, from, twoHander, twoHanderWorth);
    if (pairWorth > twoHanderWorth) {
      startAt(anyHands, from, pair, pairWorth);
    } else {
      startAt(anyHands, from, twoHander, twoHanderWorth);
    }
  }
  const spans: HandsSpan[] = [];
  let span: HandsSpan | null | undefined = anyHands.spans[level];
  while (span) {
    spans.push(span);
    if (span.isPair) {
      span = afterPair.spans[span.until];
    } else {
      span = anyHands.spans[span.until];
    }
  }
  return spans;
}

function planHands(search: SlotSearch, mains: Outfit[], offs: Outfit[]): HandsPlan {
  const level = search.snapshot.level;
  const twoHanders = stretchesOf<Choice>(mains.filter(isTwoHandedOutfit));
  const pairs = pairSpans(search, handOf(mains.filter(isOneHandedOutfit), level), handOf(offs, level));
  const spans = handsWornFrom(level, function bothHandsOver(from, until): HandsSpan | null {
    const twoHander = twoHanders(from, until);
    return twoHander && { isPair: false, from: from, until: until, worth: twoHander.worth, main: [twoHander], off: [] };
  }, pairs);
  return {
    worth: spans.reduce(function addWorth(total, span) { return total + span.worth; }, 0),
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

function without(outfits: Outfit[], kept: Outfit): Outfit[] {
  return outfits.filter(function goesWithKept(outfit) {
    return !cannotBoth(kept, outfit);
  });
}

interface HandsLeft {
  mains: Outfit[];
  offs: Outfit[];
  plan: HandsPlan;
}

function handsLeft(search: SlotSearch, mains: Outfit[], offs: Outfit[]): HandsLeft {
  return { mains: mains, offs: offs, plan: planHands(search, mains, offs) };
}

function planWithoutClash(search: SlotSearch, mains: Outfit[], offs: Outfit[]): HandsPlan {
  let left = handsLeft(search, mains, offs);
  let clash = clashIn(left.plan);
  while (clash !== null) {
    const inMainHand = handsLeft(search, left.mains, without(left.offs, clash.main));
    const inOffHand = handsLeft(search, without(left.mains, clash.off), left.offs);
    left = inMainHand;
    if (inOffHand.plan.worth > inMainHand.plan.worth) {
      left = inOffHand;
    }
    clash = clashIn(left.plan);
  }
  return left.plan;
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
