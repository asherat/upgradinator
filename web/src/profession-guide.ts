import { heldValueOf, moneyBackForCount, moneyBackOf } from "./money-back.ts";
import type { MoneyBack } from "./money-back.ts";
import { buyOffer, isCheaperToCraft, marketCost } from "./crafting-plan.ts";
import type { Recipe, Supply } from "./crafting-plan.ts";
import { patternOf, rankFeesFor, recipeColor, skillRankAt, workingOvertimeBonus } from "./profession-recipes.ts";
import type { CraftCheck, RecipeColor } from "./profession-recipes.ts";
import { isToolItem, toolCategory, missingTools, missingToolsCost } from "./profession-tools.ts";
import { candidatesFor, chanceOf, recipeInfos } from "./profession-candidates.ts";
import type { Candidate, Part, Pricing, RecipeInfo } from "./profession-candidates.ts";
import { WHOLE_TOLERANCE, addMade, bestCandidate, bundleAt, cheapestLoneCraft, isNew, isOrangeFor, isPartOf, isWhole, leftoverPoints, newLessons, startProgress, useBundle } from "./profession-bundles.ts";
import type { Bundle, HeldStock, PlanProgress, PlanStyle } from "./profession-bundles.ts";

interface PlanBasis {
  pricing: Pricing;
  candidates: Candidate[];
  candidatesBySkill: Map<number, Candidate[]>;
  toolCosts: Map<number, number>;
  held: HeldStock;
  leftOut: number[];
  neededByOthers: Set<number>;
  earlier: PlannedGuide[];
}

export interface GuideStep {
  recipeId: number;
  itemId: number | null;
  from: number;
  to: number;
  crafts: number;
  unitCost: number;
  cost: number;
  color: RecipeColor;
  reagents: [number, number][];
  tools?: number[];
  toolCost?: number;
  makes?: number;
  craftedForPoints?: number[];
  keptToSell?: number[];
  keptHeld?: [number, number][];
  extraCrafts?: [number, number][];
  backSoFar?: number;
  partsMade?: [number, number][];
}

export interface GuideOptions {
  knownRecipeIds: number[];
  canCraft: CraftCheck;
  ownedTools: number[];
  countsAuctionSales?: boolean;
  workingOvertimeRank?: number;
  skippedRecipeIds?: number[];
  leftOutRecipeIds?: number[];
  held?: Map<number, number>;
  trainedTo?: number;
}

export interface GuideLesson {
  recipeId: number;
  itemId: number | null;
  learnAt: number;
  teachingItemId: number | null;
  cost: number;
}

export interface Guide {
  profession: string;
  from: number;
  to: number;
  steps: GuideStep[];
  lessons: GuideLesson[];
  total: number;
  moneyBack?: number;
  heldUsed?: number;
  stuckAt: number | null;
  usesCooldowns?: boolean;
  countsAuctionSales?: boolean;
  workingOvertimeRank?: number;
  skippedRecipeIds?: number[];
  leftOutRecipeIds?: number[];
  skipCosts?: GuideSkipCost[];
}

export interface GuideSkipCost {
  recipeId: number;
  extra: number;
  stuckAt: number | null;
  spendsMore?: number;
}

const COUNTED_BACK_SHARE = 0.75;
const STEP_BACK_SHARES = [0, 0.5, COUNTED_BACK_SHARE];
function stylesWithShare(share: number): PlanStyle[] {
  return [{ valuesStock: false, moneyBackShare: share }, { valuesStock: true, moneyBackShare: share }];
}

const PLAN_STYLES: PlanStyle[] = STEP_BACK_SHARES.flatMap(stylesWithShare);

function startsNewStep(step: GuideStep, recipeId: number, skill: number, craftedForPoints: number[]): boolean {
  return step.recipeId !== recipeId || skillRankAt(step.from) !== skillRankAt(skill) || (step.craftedForPoints || []).join() !== craftedForPoints.join();
}

function wholeCrafts(expectedCrafts: number): number {
  return Math.ceil(expectedCrafts - WHOLE_TOLERANCE);
}

function finishStep(step: GuideStep, expectedCrafts: number, expectedCost: number): GuideStep {
  step.crafts = wholeCrafts(expectedCrafts);
  const materials = Math.round(expectedCost * step.crafts / expectedCrafts);
  step.unitCost = materials / step.crafts;
  step.cost = materials + (step.toolCost || 0);
  return step;
}

function lessonFor(info: RecipeInfo, skill: number): GuideLesson {
  return { recipeId: info.recipe.id, itemId: info.recipe.itemId, learnAt: Math.max(skill, info.levels[0]), teachingItemId: patternOf(info.recipe), cost: info.learnCost || 0 };
}

function toolRecipe(pricing: Pricing, categoryId: number, supply: Supply): RecipeInfo | null {
  const itemId = toolCategory(categoryId).itemId;
  if (itemId === null || !isCheaperToCraft(itemId, supply)) {
    return null;
  }
  for (const info of pricing.infos.values()) {
    if (info.recipe.itemId === itemId && (info.isKnown || info.learnCost !== null)) {
      return info;
    }
  }
  return null;
}

function toolCostOf(pricing: Pricing, categoryId: number, supply: Supply): number | null {
  const itemId = toolCategory(categoryId).itemId;
  if (itemId === null) {
    return null;
  }
  if (toolRecipe(pricing, categoryId, supply) !== null) {
    return marketCost(itemId, supply);
  }
  const offer = buyOffer(itemId, supply);
  if (offer === null) {
    return null;
  }
  return offer.price;
}

function toolCostsOf(pricing: Pricing, supply: Supply): Map<number, number> {
  const costs = new Map<number, number>();
  for (const categoryId of Object.keys(window.FOREVER_TOOLS.categories).map(Number)) {
    const cost = toolCostOf(pricing, categoryId, supply);
    if (cost !== null) {
      costs.set(categoryId, cost);
    }
  }
  return costs;
}

export function lessonRecipeId(lesson: GuideLesson): number {
  return lesson.recipeId;
}

export function hasCost(lesson: GuideLesson): boolean {
  return lesson.cost > 0;
}

export function isPattern(lesson: GuideLesson): boolean {
  return lesson.teachingItemId !== null;
}

export function spendOf(guide: Guide): number {
  return guide.total + (guide.heldUsed || 0);
}

export function netCost(guide: Guide): number {
  return spendOf(guide) - (guide.moneyBack || 0);
}

function weighedCost(guide: Guide): number {
  return spendOf(guide) - (guide.moneyBack || 0) * COUNTED_BACK_SHARE;
}

function lowestBy(guides: Guide[], costOf: (guide: Guide) => number): Guide {
  let lowest = guides[0];
  for (const guide of guides) {
    if (costOf(guide) < costOf(lowest)) {
      lowest = guide;
    }
  }
  return lowest;
}

function plansCountingLessons(basis: PlanBasis, from: number, to: number, options: GuideOptions, style: PlanStyle, supply: Supply): PlannedGuide[] {
  const first = planGuide(basis, from, to, options, { style: style, learnedAnyway: [], wanted: new Map() }, supply);
  const paidLessons = first.guide.lessons.filter(hasCost);
  if (paidLessons.length === 0) {
    return [first];
  }
  return [planGuide(basis, from, to, options, { style: style, learnedAnyway: paidLessons.map(lessonRecipeId), wanted: new Map() }, supply), first];
}

function reachOf(guide: Guide): number {
  if (guide.stuckAt === null) {
    return guide.to;
  }
  return guide.stuckAt;
}

function furthestReaching(guides: Guide[]): Guide[] {
  let furthest = 0;
  for (const guide of guides) {
    furthest = Math.max(furthest, reachOf(guide));
  }
  return guides.filter(function reachesFurthest(guide) {
    return reachOf(guide) === furthest;
  });
}

export function lowestNetGuide(guides: Guide[]): Guide {
  return lowestBy(furthestReaching(guides), netCost);
}

export function chosenGuide(guides: Guide[]): Guide {
  return lowestBy(furthestReaching(guides), weighedCost);
}

function unlearnedRecipeIds(options: GuideOptions): number[] {
  return (options.skippedRecipeIds || []).concat(options.leftOutRecipeIds || []);
}

function recipesNeededByOthers(pricing: Pricing, candidates: Candidate[]): Set<number> {
  const recipeIds = new Set<number>();
  for (const candidate of candidates) {
    for (const input of candidate.inputs) {
      for (const part of input.parts.concat(input.ownCraft?.parts || [])) {
        recipeIds.add(part.info.recipe.id);
      }
    }
  }
  for (const info of pricing.infos.values()) {
    if (info.recipe.itemId !== null && isToolItem(info.recipe.itemId)) {
      recipeIds.add(info.recipe.id);
    }
  }
  return recipeIds;
}

function planBasis(profession: string, from: number, options: GuideOptions, supply: Supply, earlier: PlannedGuide[]): PlanBasis {
  const held = options.held || new Map<number, number>();
  const pricing: Pricing = { profession: profession, canCraft: options.canCraft, countsAuctionSales: Boolean(options.countsAuctionSales), infos: recipeInfos(profession, options.knownRecipeIds, workingOvertimeBonus(options.workingOvertimeRank), unlearnedRecipeIds(options), held, supply), cache: new Map() };
  const candidates = candidatesFor(pricing, from, supply);
  return { pricing: pricing, candidates: candidates, candidatesBySkill: new Map(), toolCosts: toolCostsOf(pricing, supply), held: heldStockOf(held, candidates, supply), leftOut: options.leftOutRecipeIds || [], neededByOthers: recipesNeededByOthers(pricing, candidates), earlier: earlier };
}

function candidatesAt(basis: PlanBasis, skill: number): Candidate[] {
  let usable = basis.candidatesBySkill.get(skill);
  if (usable === undefined) {
    usable = basis.candidates.filter(function givesPoints(candidate) {
      return chanceOf(candidate.info, skill) > 0 && (candidate.info.isKnown || candidate.info.levels[0] <= skill);
    });
    basis.candidatesBySkill.set(skill, usable);
  }
  return usable;
}

function heldStockOf(held: Map<number, number>, candidates: Candidate[], supply: Supply): HeldStock {
  const stock: HeldStock = { counts: new Map(), values: new Map() };
  for (const candidate of candidates) {
    for (const input of candidate.inputs) {
      const count = held.get(input.itemId);
      if (count !== undefined && !stock.counts.has(input.itemId)) {
        stock.counts.set(input.itemId, count);
        stock.values.set(input.itemId, heldValueOf(input.itemId, supply));
      }
    }
  }
  return stock;
}

function guideOf(planned: PlannedGuide): Guide {
  return planned.guide;
}

function partsWorthMakingEarly(planned: PlannedGuide, candidates: Candidate[], from: number): Map<number, number> {
  const wanted = new Map<number, number>();
  for (const candidate of candidates) {
    const itemId = candidate.info.recipe.itemId;
    if (itemId !== null && planned.idleParts.has(itemId) && chanceOf(candidate.info, from) > 0) {
      wanted.set(itemId, (planned.idleParts.get(itemId) as number) + (planned.usedFromMade.get(itemId) || 0));
    }
  }
  return wanted;
}

function withPartsMadeEarly(basis: PlanBasis, from: number, to: number, options: GuideOptions, supply: Supply, plans: PlannedGuide[]): Guide[] {
  const guides = plans.map(guideOf);
  const chosen = plans[guides.indexOf(chosenGuide(guides))];
  const wanted = partsWorthMakingEarly(chosen, basis.candidates, from);
  if (wanted.size === 0) {
    return guides;
  }
  const early = stylesWithShare(chosen.inputs.style.moneyBackShare).map(function withStockStyle(style) {
    return planGuide(basis, from, to, options, Object.assign({}, chosen.inputs, { style: style, wanted: wanted }), supply).guide;
  });
  return guides.concat(early);
}

export function guideVariants(profession: string, from: number, to: number, options: GuideOptions, supply: Supply, earlier: PlannedGuide[] = []): Guide[] {
  const basis = planBasis(profession, from, options, supply, earlier);
  const plans: PlannedGuide[] = [];
  for (const style of PLAN_STYLES) {
    plans.push(...plansCountingLessons(basis, from, to, options, style, supply));
  }
  return withPartsMadeEarly(basis, from, to, options, supply, plans);
}

export function buildGuide(profession: string, from: number, to: number, options: GuideOptions, supply: Supply): Guide {
  return chosenGuide(guideVariants(profession, from, to, options, supply));
}

function leftoverValue(made: Map<number, number>, values: Map<number, MoneyBack>, supply: Supply, sellsOnAuctionHouse: boolean): number {
  let total = 0;
  made.forEach(function addValue(count, itemId) {
    if (count <= 0) {
      return;
    }
    let back = values.get(itemId);
    if (back === undefined) {
      back = moneyBackOf(itemId, supply, sellsOnAuctionHouse);
      values.set(itemId, back);
    }
    total += moneyBackForCount(back, count);
  });
  return total;
}

interface GuidePlanning {
  basis: PlanBasis;
  supply: Supply;
  progress: PlanProgress;
  guide: Guide;
  step: GuideStep | null;
  current: Candidate | null;
  lastBundle: Bundle | null;
  expectedCrafts: number;
  expectedCost: number;
  stepParts: Part[] | null;
  values: Map<number, MoneyBack>;
}

interface PlanInputs {
  style: PlanStyle;
  learnedAnyway: number[];
  wanted: Map<number, number>;
}

export interface PlannedGuide {
  basis: PlanBasis;
  guide: Guide;
  inputs: PlanInputs;
  inputsKey: string;
  everCheapest: Set<number>;
  idleParts: Map<number, number>;
  usedFromMade: Map<number, number>;
}

type LoneCraft = NonNullable<ReturnType<typeof cheapestLoneCraft>>;

function emptyGuide(profession: string, from: number, to: number, options: GuideOptions, supply: Supply): Guide {
  return { profession: profession, from: from, to: to, steps: [], lessons: [], total: 0, stuckAt: null, usesCooldowns: supply.usesCooldowns, countsAuctionSales: Boolean(options.countsAuctionSales), workingOvertimeRank: Number(options.workingOvertimeRank) || 0, skippedRecipeIds: (options.skippedRecipeIds || []).slice(), leftOutRecipeIds: (options.leftOutRecipeIds || []).slice() };
}

function startPlanning(basis: PlanBasis, from: number, to: number, options: GuideOptions, inputs: PlanInputs, supply: Supply): GuidePlanning {
  const progress = startProgress(basis.candidates, inputs.style, inputs.learnedAnyway, options.ownedTools, basis.held, inputs.wanted);
  const guide = emptyGuide(basis.pricing.profession, from, to, options, supply);
  return { basis: basis, supply: supply, progress: progress, guide: guide, step: null, current: null, lastBundle: null, expectedCrafts: 0, expectedCost: 0, stepParts: null, values: new Map<number, MoneyBack>() };
}

function learnLesson(planning: GuidePlanning, info: RecipeInfo, skill: number): void {
  planning.progress.learned.add(info.recipe.id);
  planning.guide.lessons.push(lessonFor(info, skill));
}

function moneyBackSoFar(planning: GuidePlanning): number {
  return leftoverValue(planning.progress.made, planning.values, planning.supply, planning.basis.pricing.countsAuctionSales);
}

function finishedCrafts(planning: GuidePlanning, finished: GuideStep, crafts: number): GuideStep {
  return finishStep(finished, crafts, planning.expectedCost * crafts / planning.expectedCrafts);
}

function finishedWholeCrafts(planning: GuidePlanning, finished: GuideStep): GuideStep {
  return finishedCrafts(planning, finished, Math.floor(planning.expectedCrafts + WHOLE_TOLERANCE));
}

function noteKeptToSell(step: GuideStep, bundle: Bundle, held: Map<number, number>): void {
  for (const itemId of bundle.keptToSell) {
    const kept = step.keptToSell || [];
    if (kept.indexOf(itemId) === -1) {
      step.keptToSell = kept.concat([itemId]);
      step.keptHeld = (step.keptHeld || []).concat([[itemId, Math.max(0, held.get(itemId) || 0)]]);
    }
  }
}

function withLoneCraftFolded(planning: GuidePlanning, folded: GuideStep, lone: LoneCraft, leftover: number): GuideStep {
  folded.extraCrafts = [[lone.candidate.info.recipe.itemId as number, leftover]];
  folded.cost += lone.bundle.cost * leftover;
  noteKeptToSell(folded, lone.bundle, planning.progress.held);
  return folded;
}

function loneCraftStep(info: RecipeInfo, from: number, to: number): GuideStep {
  return { recipeId: info.recipe.id, itemId: info.recipe.itemId, from: from, to: to, crafts: 0, unitCost: 0, cost: 0, color: recipeColor(info.levels, from), reagents: info.recipe.reagents, makes: info.recipe.quantity, craftedForPoints: [] };
}

function withLoneCraftSplitOff(planning: GuidePlanning, finished: GuideStep, lone: LoneCraft, leftover: number): GuideStep[] {
  const end = finished.to;
  finished.to = end - leftover;
  const pairs = finishedWholeCrafts(planning, finished);
  const single = loneCraftStep(lone.candidate.info, finished.to, end);
  noteKeptToSell(single, lone.bundle, planning.progress.held);
  return [pairs, finishStep(single, leftover, lone.bundle.cost * leftover)];
}

function hasSameParts(parts: Part[] | null, bundle: Bundle): boolean {
  if (parts === null || parts.length !== bundle.parts.length) {
    return false;
  }
  return parts.every(function samePart(part, index) {
    return part === bundle.parts[index];
  });
}

function wholePartCrafts(parts: Part[]): number | null {
  let crafts = 0;
  for (const part of parts) {
    if (part.perCraft < 1 - WHOLE_TOLERANCE || !isWhole(part.perCraft)) {
      return null;
    }
    crafts += Math.round(part.perCraft);
  }
  return crafts;
}

interface PartsFirst {
  crafts: number;
  leftover: number;
}

function surePartsFirst(finished: GuideStep, parts: Part[], info: RecipeInfo): PartsFirst | null {
  const partsPerCraft = wholePartCrafts(parts);
  if (partsPerCraft === null) {
    return null;
  }
  const points = finished.to - finished.from;
  const crafts = Math.floor(points / (partsPerCraft + 1));
  const partCrafts = points - crafts;
  if (crafts < 1 || !isOrangeFor(info, finished.from + partCrafts, crafts)) {
    return null;
  }
  for (const part of parts) {
    if (!isOrangeFor(part.info, finished.from, partCrafts)) {
      return null;
    }
  }
  return { crafts: crafts, leftover: points - crafts * (partsPerCraft + 1) };
}

function skillAfter(info: RecipeInfo, from: number, crafts: number): number {
  let skill = from;
  let left = crafts;
  while (left > WHOLE_TOLERANCE) {
    const reached = Math.floor(skill + WHOLE_TOLERANCE);
    const chance = chanceOf(info, reached);
    if (chance <= 0) {
      return skill;
    }
    const usedOnPoint = Math.min(left, (reached + 1 - skill) / chance);
    skill += usedOnPoint * chance;
    left -= usedOnPoint;
  }
  return skill;
}

function reachesWithPartsFirst(finished: GuideStep, parts: Part[], info: RecipeInfo, crafts: number): boolean {
  let skill = finished.from;
  for (const part of parts) {
    skill = skillAfter(part.info, skill, wholeCrafts(part.perCraft * crafts));
  }
  return skillAfter(info, skill, crafts) >= finished.to - WHOLE_TOLERANCE;
}

function averagePartsFirst(finished: GuideStep, parts: Part[], info: RecipeInfo, most: number): PartsFirst | null {
  for (let crafts = 1; crafts < most; crafts += 1) {
    if (reachesWithPartsFirst(finished, parts, info, crafts)) {
      return { crafts: crafts, leftover: 0 };
    }
  }
  return null;
}

function inCraftingOrder(candidate: Candidate, parts: Part[]): Part[] {
  return candidate.inputs.flatMap(function partsOf(input) {
    return input.parts.concat(input.ownCraft?.parts || []).reverse();
  }).filter(function isCrafted(part) {
    return parts.includes(part);
  });
}

function partsFirstCount(planning: GuidePlanning, finished: GuideStep): PartsFirst | null {
  const parts = planning.stepParts;
  const candidate = planning.basis.candidates.find(function isOfStep(option) {
    return option.info.recipe.id === finished.recipeId;
  });
  if (parts === null || parts.length === 0 || candidate === undefined) {
    return null;
  }
  return surePartsFirst(finished, parts, candidate.info) || averagePartsFirst(finished, inCraftingOrder(candidate, parts), candidate.info, wholeCrafts(planning.expectedCrafts));
}

function cheapestLonePart(planning: GuidePlanning, skill: number, points: number): LoneCraft | null {
  const parts = planning.basis.candidates.filter(function isPart(candidate) {
    return isPartOf(candidate.info, planning.lastBundle);
  });
  return cheapestLoneCraft(parts, skill, points, planning.progress);
}

function madeWithParts(planning: GuidePlanning, finished: GuideStep, crafts: number): GuideStep {
  if (finished.itemId !== null) {
    addMade(planning.progress, finished.itemId, (crafts - planning.expectedCrafts) * (finished.makes || 1));
  }
  return finishedCrafts(planning, finished, crafts);
}

function partsFirstSteps(planning: GuidePlanning, finished: GuideStep): GuideStep[] | null {
  const count = partsFirstCount(planning, finished);
  if (count === null || count.crafts >= wholeCrafts(planning.expectedCrafts)) {
    return null;
  }
  let lone: LoneCraft | null = null;
  let crafts = count.crafts;
  if (count.leftover > 0) {
    lone = cheapestLonePart(planning, finished.from, count.leftover);
    if (lone === null) {
      crafts += 1;
    }
  }
  if (crafts >= wholeCrafts(planning.expectedCrafts)) {
    return null;
  }
  const made = madeWithParts(planning, finished, crafts);
  if (lone === null) {
    return [made];
  }
  return [withLoneCraftFolded(planning, made, lone, count.leftover)];
}

function finishedSteps(planning: GuidePlanning, finished: GuideStep): GuideStep[] {
  const leftover = leftoverPoints(planning.expectedCrafts, planning.lastBundle);
  const lone = cheapestLoneCraft(planning.basis.candidates, finished.to - leftover, leftover, planning.progress);
  if (leftover === 0 || lone === null) {
    return partsFirstSteps(planning, finished) || [finishStep(finished, planning.expectedCrafts, planning.expectedCost)];
  }
  if (isPartOf(lone.candidate.info, planning.lastBundle) && isOrangeFor(lone.candidate.info, finished.from, finished.to - finished.from)) {
    return [withLoneCraftFolded(planning, finishedWholeCrafts(planning, finished), lone, leftover)];
  }
  return withLoneCraftSplitOff(planning, finished, lone, leftover);
}

function pushFinished(planning: GuidePlanning, finished: GuideStep): void {
  const steps = finishedSteps(planning, finished);
  const back = moneyBackSoFar(planning);
  for (const done of steps) {
    done.backSoFar = back;
  }
  planning.guide.steps.push(...steps);
}

function newStep(candidate: Candidate, bundle: Bundle, skill: number): GuideStep {
  const recipe = candidate.info.recipe;
  return { recipeId: recipe.id, itemId: recipe.itemId, from: skill, to: skill, crafts: 0, unitCost: 0, cost: 0, color: recipeColor(candidate.info.levels, skill), reagents: recipe.reagents, makes: recipe.quantity, craftedForPoints: bundle.craftedForPoints };
}

function stepFor(planning: GuidePlanning, candidate: Candidate, bundle: Bundle, skill: number, getsTools: boolean): GuideStep {
  let step = planning.step;
  if (step === null || startsNewStep(step, candidate.info.recipe.id, skill, bundle.craftedForPoints) || getsTools) {
    if (step !== null) {
      pushFinished(planning, step);
    }
    step = newStep(candidate, bundle, skill);
    planning.step = step;
    planning.expectedCrafts = 0;
    planning.expectedCost = 0;
    planning.stepParts = bundle.parts;
  }
  return step;
}

function obtainTools(planning: GuidePlanning, step: GuideStep, recipe: Recipe, newTools: number[], skill: number): void {
  const obtained = planning.progress.obtained;
  step.tools = newTools;
  step.toolCost = missingToolsCost(recipe, obtained, planning.basis.toolCosts) || 0;
  for (const categoryId of newTools) {
    obtained.push(categoryId);
    const recipeForTool = toolRecipe(planning.basis.pricing, categoryId, planning.supply);
    if (recipeForTool !== null && isNew(recipeForTool, planning.progress.learned)) {
      learnLesson(planning, recipeForTool, skill);
    }
  }
}

function learnNewLessons(planning: GuidePlanning, candidate: Candidate, bundle: Bundle, skill: number): void {
  for (const info of newLessons(candidate, bundle, planning.progress.learned)) {
    learnLesson(planning, info, skill);
  }
}

function planSkillPoint(planning: GuidePlanning, candidate: Candidate, skill: number): void {
  const first = bundleAt(candidate, skill, planning.progress);
  const recipe = candidate.info.recipe;
  const newTools = missingTools(recipe, planning.progress.obtained);
  const step = stepFor(planning, candidate, first, skill, newTools.length > 0);
  const bundle = bundleAt(candidate, skill, planning.progress);
  learnNewLessons(planning, candidate, bundle, skill);
  if (!hasSameParts(planning.stepParts, bundle)) {
    planning.stepParts = null;
  }
  noteKeptToSell(step, bundle, planning.progress.held);
  if (newTools.length > 0) {
    obtainTools(planning, step, recipe, newTools, skill);
  }
  planning.expectedCrafts += 1 / bundle.points;
  planning.expectedCost += bundle.cost / bundle.points;
  planning.lastBundle = bundle;
  useBundle(candidate, bundle, skill, planning.progress);
  step.to = skill + 1;
}

function finishGuide(planning: GuidePlanning, from: number, to: number, trainedTo: number): Guide {
  const guide = planning.guide;
  guide.moneyBack = moneyBackSoFar(planning);
  guide.heldUsed = Math.round(planning.progress.heldUsed);
  for (const finished of guide.steps) {
    guide.total += finished.cost;
  }
  for (const lesson of guide.lessons) {
    guide.total += lesson.cost;
  }
  guide.total += rankFeesFor(planning.basis.pricing.profession, from, to, trainedTo, planning.supply);
  return guide;
}

function isSameLeavingOut(planned: PlannedGuide, leftOut: number[]): boolean {
  const before = planned.basis.leftOut;
  const onlyAdds = before.every(function isStillLeftOut(recipeId) {
    return leftOut.includes(recipeId);
  });
  return onlyAdds && leftOut.every(function makesNoDifference(recipeId) {
    return before.includes(recipeId) || (!planned.everCheapest.has(recipeId) && !planned.basis.neededByOthers.has(recipeId));
  });
}

function planGuide(basis: PlanBasis, from: number, to: number, options: GuideOptions, inputs: PlanInputs, supply: Supply): PlannedGuide {
  const inputsKey = JSON.stringify([inputs.style, inputs.learnedAnyway, Array.from(inputs.wanted)]);
  const same = basis.earlier.find(function isSamePlan(planned) {
    return planned.inputsKey === inputsKey && isSameLeavingOut(planned, basis.leftOut);
  });
  if (same !== undefined) {
    return same;
  }
  const planned = planNewGuide(basis, from, to, options, inputs, inputsKey, supply);
  basis.earlier.push(planned);
  return planned;
}

function planNewGuide(basis: PlanBasis, from: number, to: number, options: GuideOptions, inputs: PlanInputs, inputsKey: string, supply: Supply): PlannedGuide {
  const planning = startPlanning(basis, from, to, options, inputs, supply);
  for (let skill = from; skill < to; skill += 1) {
    const candidate = bestCandidate(candidatesAt(basis, skill), skill, planning.progress, planning.current, basis.toolCosts);
    planning.current = candidate;
    if (candidate === null) {
      planning.guide.stuckAt = skill;
      break;
    }
    planSkillPoint(planning, candidate, skill);
  }
  if (planning.step !== null) {
    pushFinished(planning, planning.step);
  }
  const progress = planning.progress;
  return { basis: basis, guide: finishGuide(planning, from, to, options.trainedTo || 0), inputs: inputs, inputsKey: inputsKey, everCheapest: progress.everCheapest, idleParts: progress.idleParts, usedFromMade: progress.usedFromMade };
}

export const COMPARED_SKILLS = [150, 225, 300];

function costUpTo(guide: Guide, skill: number, supply: Supply): number {
  let total = rankFeesFor(guide.profession, guide.from, skill, 0, supply);
  let back = 0;
  for (const step of guide.steps) {
    if (step.to <= skill) {
      total += step.cost;
      back = step.backSoFar || 0;
    }
  }
  total -= back;
  for (const lesson of guide.lessons) {
    if (lesson.learnAt < skill) {
      total += lesson.cost;
    }
  }
  return total;
}

export function levelingCosts(profession: string, canCraft: CraftCheck, workingOvertimeRank: number, countsAuctionSales: boolean, supply: Supply): (number | null)[] {
  const guide = buildGuide(profession, 1, COMPARED_SKILLS[COMPARED_SKILLS.length - 1], { knownRecipeIds: [], canCraft: canCraft, ownedTools: [], workingOvertimeRank: workingOvertimeRank, countsAuctionSales: countsAuctionSales }, supply);
  return COMPARED_SKILLS.map(function costTo(skill) {
    if (guide.stuckAt !== null && guide.stuckAt < skill) {
      return null;
    }
    return costUpTo(guide, skill, supply);
  });
}
