import type { Supply } from "./crafting-plan.ts";
import { chosenGuide, guideVariants, hasCost, isPattern, lessonRecipeId, lowestNetGuide, netCost, spendOf } from "./profession-guide.ts";
import type { Guide, GuideLesson, GuideOptions, GuideSkipCost, PlannedGuide } from "./profession-guide.ts";

const MORE_PATTERN_ROUNDS = 3;
const HIGHEST_FEES_TRIED = 3;

interface PatternTrial {
  profession: string;
  from: number;
  to: number;
  options: GuideOptions;
  supply: Supply;
  variantsByLeftOut: Map<string, Guide[]>;
  planned: PlannedGuide[];
}

function byNumber(first: number, second: number): number {
  return first - second;
}

function variantsLeavingOut(trial: PatternTrial, leftOut: number[]): Guide[] {
  const key = leftOut.slice().sort(byNumber).join(",");
  let variants = trial.variantsByLeftOut.get(key);
  if (variants === undefined) {
    variants = guideVariants(trial.profession, trial.from, trial.to, Object.assign({}, trial.options, { leftOutRecipeIds: leftOut }), trial.supply, trial.planned);
    trial.variantsByLeftOut.set(key, variants);
  }
  return variants;
}

function triedGuides(trial: PatternTrial): Guide[] {
  const guides: Guide[] = [];
  trial.variantsByLeftOut.forEach(function addVariants(variants) {
    guides.push(...variants);
  });
  return guides;
}

function patternIds(guide: Guide): number[] {
  return guide.lessons.filter(isPattern).map(lessonRecipeId);
}

function patternsWorthLeavingOut(trial: PatternTrial, guide: Guide): number[] {
  return patternIds(guide).filter(function paysToLeaveOut(recipeId) {
    const without = variantsLeavingOut(trial, [recipeId]);
    return chosenGuide([guide].concat(without)) !== guide;
  });
}

function tryWithoutEachPatternAlone(trial: PatternTrial, guides: Guide[]): void {
  const tried = new Set<number>();
  for (const guide of guides) {
    for (const recipeId of patternIds(guide)) {
      if (!tried.has(recipeId)) {
        tried.add(recipeId);
        variantsLeavingOut(trial, [recipeId]);
      }
    }
  }
}

function tryWithoutEachPattern(trial: PatternTrial, guide: Guide): void {
  const leftOut = guide.leftOutRecipeIds || [];
  for (const recipeId of patternIds(guide)) {
    variantsLeavingOut(trial, leftOut.concat([recipeId]));
  }
}

function isTrainerFee(lesson: GuideLesson): boolean {
  return hasCost(lesson) && !isPattern(lesson);
}

function byHighestCost(first: GuideLesson, second: GuideLesson): number {
  return second.cost - first.cost;
}

function tryWithoutTheHighestTrainerFees(trial: PatternTrial, guide: Guide): void {
  const leftOut = guide.leftOutRecipeIds || [];
  const highest = guide.lessons.filter(isTrainerFee).sort(byHighestCost).slice(0, HIGHEST_FEES_TRIED);
  for (const recipeId of highest.map(lessonRecipeId)) {
    variantsLeavingOut(trial, leftOut.concat([recipeId]));
  }
}

function guidesWithout(trial: PatternTrial, guide: Guide, recipeId: number): Guide[] {
  variantsLeavingOut(trial, (guide.leftOutRecipeIds || []).concat([recipeId]));
  return triedGuides(trial).filter(function doesNotTeach(tried) {
    return !patternIds(tried).includes(recipeId);
  });
}

function skipCostsOf(trial: PatternTrial, guide: Guide): GuideSkipCost[] {
  return patternIds(guide).map(function skipCostOf(recipeId) {
    const without = chosenGuide(guidesWithout(trial, guide, recipeId));
    const skipCost: GuideSkipCost = { recipeId: recipeId, extra: Math.round(netCost(without) - netCost(guide)), stuckAt: without.stuckAt };
    if (skipCost.extra < 0 && without.stuckAt === null && chosenGuide([guide, without]) === guide) {
      skipCost.spendsMore = Math.round(spendOf(without) - spendOf(guide));
    }
    return skipCost;
  });
}

export function buildGuideCheckingPatterns(profession: string, from: number, to: number, options: GuideOptions, supply: Supply): Guide {
  const trial: PatternTrial = { profession: profession, from: from, to: to, options: options, supply: supply, variantsByLeftOut: new Map(), planned: [] };
  const first = chosenGuide(variantsLeavingOut(trial, []));
  tryWithoutEachPatternAlone(trial, variantsLeavingOut(trial, []));
  const worthLeavingOut = patternsWorthLeavingOut(trial, first);
  if (worthLeavingOut.length > 1) {
    variantsLeavingOut(trial, worthLeavingOut);
  }
  for (let round = 0; round < MORE_PATTERN_ROUNDS; round += 1) {
    const guides = triedGuides(trial);
    tryWithoutEachPattern(trial, chosenGuide(guides));
    tryWithoutEachPattern(trial, lowestNetGuide(guides));
  }
  tryWithoutTheHighestTrainerFees(trial, chosenGuide(triedGuides(trial)));
  tryWithoutEachPattern(trial, chosenGuide(triedGuides(trial)));
  const best = chosenGuide(triedGuides(trial));
  best.skipCosts = skipCostsOf(trial, best);
  return best;
}
