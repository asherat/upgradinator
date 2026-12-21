import { givesAPointEveryCraft, recipeLevels, skillUpChance } from "./profession-recipes.ts";
import type { RecipeLevels } from "./profession-recipes.ts";
import type { GuideStep } from "./profession-guide.ts";

const FIRST_BATCH_SHARE = 0.25;
const BATCH_LEFTOVER = 20000;
const TAIL = 0.000001;

function chancesOf(levels: RecipeLevels, from: number, to: number, chanceBonus: number): number[] {
  const chances: number[] = [];
  for (let skill = from; skill < to; skill += 1) {
    chances.push(skillUpChance(levels, skill, chanceBonus));
  }
  return chances;
}

function hasNoChance(chance: number): boolean {
  return chance <= 0;
}

function tailLength(chance: number): number {
  if (chance >= 1) {
    return 1;
  }
  return Math.ceil(Math.log(TAIL) / Math.log(1 - chance));
}

function withOnePoint(distribution: number[], chance: number): number[] {
  const next = new Array<number>(distribution.length + tailLength(chance)).fill(0);
  for (let crafts = 1; crafts < next.length; crafts += 1) {
    const before = distribution[crafts - 1] || 0;
    if (chance >= 1) {
      next[crafts] = before;
    } else {
      next[crafts] = chance * before + (1 - chance) * next[crafts - 1];
    }
  }
  return next;
}

export function craftsDistribution(levels: RecipeLevels, from: number, to: number, chanceBonus: number): number[] {
  const chances = chancesOf(levels, from, to, chanceBonus);
  if (chances.some(hasNoChance)) {
    return [];
  }
  return chances.reduce(withOnePoint, [1]);
}

export function expectedLeftover(distribution: number[], bought: number): number {
  let leftover = 0;
  for (let crafts = 0; crafts < bought && crafts < distribution.length; crafts += 1) {
    leftover += (bought - crafts) * distribution[crafts];
  }
  return leftover;
}

export function lowEnd(distribution: number[], share: number): number {
  let total = 0;
  for (let crafts = 0; crafts < distribution.length; crafts += 1) {
    total += distribution[crafts];
    if (total >= share) {
      return crafts;
    }
  }
  return distribution.length - 1;
}

export function firstBatch(step: GuideStep, chanceBonus: number): number | null {
  const levels = recipeLevels(step.recipeId);
  if (levels === null || givesAPointEveryCraft(levels, step.from, step.to, chanceBonus)) {
    return null;
  }
  const distribution = craftsDistribution(levels, step.from, step.to, chanceBonus);
  if (distribution.length === 0 || expectedLeftover(distribution, step.crafts) * (step.unitCost || 0) < BATCH_LEFTOVER) {
    return null;
  }
  const first = Math.max(1, lowEnd(distribution, FIRST_BATCH_SHARE));
  if (first >= step.crafts) {
    return null;
  }
  return first;
}
