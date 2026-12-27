import { MAX_CHARACTER_LEVEL } from "./route.ts";

export const PLAN_END = MAX_CHARACTER_LEVEL + 1;
const LAST_LEVEL_COUNTS_AS = 10;
const ROUNDING_ERROR = 0.000001;

export interface Choice {
  wornFrom: number;
  wornUntil: number;
  value: number;
  price: number;
  shortestWear: number;
}

export interface Span {
  from: number;
  until: number;
  worth: number;
}

export interface Stretch<T extends Choice> extends Span {
  choice: T;
}

export type SpanFinder<S extends Span> = (from: number, until: number) => S | null;

export interface LevelPlan<S extends Span> {
  end: number;
  worthFrom: number[];
  spans: (S | null)[];
}

function levelsWorn(from: number, until: number): number {
  if (until === PLAN_END) {
    return MAX_CHARACTER_LEVEL - from + LAST_LEVEL_COUNTS_AS;
  }
  return until - from;
}

function canBeWornOver(choice: Choice, from: number, until: number): boolean {
  return choice.wornFrom <= from && choice.wornUntil >= until && (until === PLAN_END || until - from >= choice.shortestWear);
}

function bestStretch<T extends Choice>(choices: T[], from: number, until: number): Stretch<T> | null {
  const levels = levelsWorn(from, until);
  let best: Stretch<T> | null = null;
  for (const choice of choices) {
    const worth = choice.value * levels - choice.price;
    if (canBeWornOver(choice, from, until) && (best === null || worth > best.worth + ROUNDING_ERROR)) {
      best = { choice: choice, from: from, until: until, worth: worth };
    }
  }
  return best;
}

function comparePrices(first: Choice, second: Choice): number {
  return first.price - second.price || first.wornFrom - second.wornFrom || second.value - first.value;
}

function makesUnneeded(cheaper: Choice, choice: Choice): boolean {
  return cheaper.value >= choice.value && cheaper.wornFrom <= choice.wornFrom && cheaper.wornUntil >= choice.wornUntil && cheaper.shortestWear <= choice.shortestWear;
}

function usefulChoices<T extends Choice>(choices: T[]): T[] {
  const useful: T[] = [];
  for (const choice of choices.slice().sort(comparePrices)) {
    const isUnneeded = useful.some(function replacesIt(cheaper) {
      return makesUnneeded(cheaper, choice);
    });
    if (!isUnneeded) {
      useful.push(choice);
    }
  }
  return useful;
}

export function startsAt(choice: Choice, level: number): boolean {
  return choice.wornFrom === level;
}

export function stretchesAtAnyLevel<T extends Choice>(choices: T[]): SpanFinder<Stretch<T>> {
  const useful = usefulChoices(choices);
  const found = new Map<number, Stretch<T> | null>();
  return function stretchOver(from, until): Stretch<T> | null {
    const key = from * (PLAN_END + 1) + until;
    let stretch = found.get(key);
    if (stretch === undefined) {
      stretch = bestStretch(useful, from, until);
      found.set(key, stretch);
    }
    return stretch;
  };
}

export function stretchesOf<T extends Choice>(choices: T[]): SpanFinder<Stretch<T>> {
  const anyChoice = stretchesAtAnyLevel(choices);
  const startingAt = new Map<number, SpanFinder<Stretch<T>>>();
  const levelsSomethingEnds = new Set(choices.map(function endOf(choice) { return choice.wornUntil; }));
  return function stretchOnTime(from, until): Stretch<T> | null {
    if (levelsSomethingEnds.has(from)) {
      return anyChoice(from, until);
    }
    let onTime = startingAt.get(from);
    if (onTime === undefined) {
      onTime = stretchesAtAnyLevel(choices.filter(function isNew(choice) { return startsAt(choice, from); }));
      startingAt.set(from, onTime);
    }
    return onTime(from, until);
  };
}

export function bestStart<S extends Span>(plan: LevelPlan<S>, from: number, spanOver: SpanFinder<S>): S | null {
  let best: S | null = null;
  let bestWorth = -Infinity;
  for (let until = plan.end; until > from; until--) {
    if (plan.worthFrom[until] === -Infinity) {
      continue;
    }
    const span = spanOver(from, until);
    if (span !== null && span.worth + plan.worthFrom[until] > bestWorth + ROUNDING_ERROR) {
      best = span;
      bestWorth = span.worth + plan.worthFrom[until];
    }
  }
  return best;
}

export function worthOfStart<S extends Span>(plan: LevelPlan<S>, start: S | null): number {
  if (start === null) {
    return -Infinity;
  }
  return start.worth + plan.worthFrom[start.until];
}

export function planTo<S extends Span>(end: number, level: number, spanOver: SpanFinder<S>): LevelPlan<S> {
  const plan: LevelPlan<S> = { end: end, worthFrom: [], spans: [] };
  plan.worthFrom[end] = 0;
  for (let from = end - 1; from >= level; from--) {
    plan.spans[from] = bestStart(plan, from, spanOver);
    plan.worthFrom[from] = worthOfStart(plan, plan.spans[from]);
  }
  return plan;
}

export function spansStartingWith<S extends Span>(plan: LevelPlan<S>, start: S | null): S[] {
  const spans: S[] = [];
  let span: S | null | undefined = start;
  while (span) {
    spans.push(span);
    span = plan.spans[span.until];
  }
  return spans;
}
