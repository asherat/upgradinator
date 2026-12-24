import { MADE_EARLIER, aggregatePlans, buyOneOffer, collectNodes, createStockPool, limitedVendorOffer } from "./crafting-plan.ts";
import type { Holding, Offer, Plan, PlanNode, ShoppingLine, StockPool, Supply, TakingLine } from "./crafting-plan.ts";
import { preferredOffer } from "./prices.ts";
import type { SavedGuide } from "./types.ts";
import { heldValueOf, moneyBackOf } from "./money-back.ts";
import { isToolItem } from "./profession-tools.ts";
import type { MoneyBack } from "./money-back.ts";
import { SKILL_RANKS, needsRankTraining, rankBookOf, rankCost, rankFee, ranksBelow, skillRankAt, workingOvertimeBonus } from "./profession-recipes.ts";
import type { SkillRank } from "./profession-recipes.ts";
import type { GuideLesson, GuideStep } from "./profession-guide.ts";
import { itemsCraftedForSkill } from "./profession-step-materials.ts";
import type { StepPlans, StepRoutes } from "./profession-step-materials.ts";
import { mergeSameCraftSteps, partLeft, partsGivePoints, planMaterials, planSteps } from "./profession-plan.ts";
import type { CrafterContext, PlannedStep, StepMoneyBack } from "./profession-plan.ts";
import { altCraftsOf, characterTallies } from "./profession-tallies.ts";
import { agreeingRoutes, isOpenStep, mergedRoutes, routeCount, stepRoutesOf } from "./profession-material-tree.ts";
import type { AltCraft, CharacterTally, MailedPattern } from "./profession-tallies.ts";

export interface PlannedLesson extends GuideLesson {
  fromVendor: boolean;
  heldBy: Holding | null;
}

export interface PlannedStage {
  rank: SkillRank;
  steps: PlannedStep[];
  lessons: PlannedLesson[];
  cost: number;
  trainingCost: number;
  heldBook: MailedPattern | null;
  moneyBack: number;
  salesBack: number;
  runningTotal: number;
  shopping: ShoppingLine[];
  boughtLater: number[];
  laterCost: number;
  taking: TakingLine[];
  altCrafts: AltCraft[];
  tallies: CharacterTally[];
  vendorTips: VendorTip[];
  leftOut: string[];
}

export interface VendorTip {
  itemId: number;
  buyer: string;
  price: number;
  buy: boolean;
}

function addStepCost(total: number, planned: PlannedStep): number {
  return total + planned.step.cost;
}

function addLessonCost(total: number, lesson: GuideLesson): number {
  return total + lesson.cost;
}

interface StepToday {
  cost: number | null;
  moneyBack: StepMoneyBack | null;
}

function isMadeIn(holding: Holding, producer: number): boolean {
  return holding.madeInStep === producer || (holding.character === MADE_EARLIER && holding.place === String(producer));
}

function usedLater(plans: Plan[][], producer: number, itemId: number): number {
  let used = 0;
  for (const stepPlans of plans) {
    for (const plan of stepPlans) {
      for (const node of collectNodes(plan.root, [])) {
        for (const taken of node.taken) {
          if (node.itemId === itemId && isMadeIn(taken, producer)) {
            used += taken.count;
          }
        }
      }
    }
  }
  return used;
}

function stepMoneyBacks(steps: GuideStep[], plans: Plan[][], supply: Supply, sellsOnAuctionHouse: boolean): (StepMoneyBack | null)[] {
  const values = new Map<number, MoneyBack>();
  const soldSoFar = new Map<number, number>();
  return steps.map(function backOf(step, index): StepMoneyBack | null {
    if (step.itemId === null) {
      return null;
    }
    const count = Math.max(0, step.crafts * (step.makes || 1) - usedLater(plans, index, step.itemId));
    if (count === 0) {
      return null;
    }
    let back = values.get(step.itemId);
    if (back === undefined) {
      back = moneyBackOf(step.itemId, supply, sellsOnAuctionHouse);
      values.set(step.itemId, back);
    }
    const sold = soldSoFar.get(step.itemId) || 0;
    const atAuction = Math.max(0, Math.min(count, back.sellable - sold));
    soldSoFar.set(step.itemId, sold + atAuction);
    const total = atAuction * back.each + (count - atAuction) * back.fallback;
    if (total <= 0) {
      return null;
    }
    return { count: count, total: total, back: back };
  });
}

function heldStockUsed(node: PlanNode): number {
  let count = 0;
  for (const taken of node.taken) {
    if (taken.character !== MADE_EARLIER && taken.madeInStep === undefined) {
      count += taken.count;
    }
  }
  return count;
}

function heldValueTaken(plans: Plan[], supply: Supply): number {
  let value = 0;
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      const fromHeld = heldStockUsed(node);
      if (fromHeld > 0 && !isToolItem(node.itemId)) {
        value += heldValueOf(node.itemId, supply) * fromHeld;
      }
    }
  }
  return value;
}

function stepsToday(saved: SavedGuide, supply: Supply, steps: GuideStep[], planned: StepPlans): StepToday[] {
  const backs = stepMoneyBacks(steps, planned.plans.concat(planned.doneParts, planned.laterParts), supply, Boolean(saved.guide.countsAuctionSales));
  return planned.plans.map(function todayOf(stepPlans, index): StepToday {
    const plans = stepPlans.concat(planned.doneParts[index] || [], planned.laterParts[index] || []);
    const totals = aggregatePlans(plans);
    let cost: number | null = totals.total + heldValueTaken(plans, supply);
    if (totals.missing) {
      cost = null;
    }
    return { cost: cost, moneyBack: backs[index] };
  });
}

function pricedToday(steps: PlannedStep[], todays: StepToday[]): PlannedStep[] {
  return steps.map(function priced(planned) {
    const today = todays[planned.index];
    if (today === undefined) {
      return planned;
    }
    let step = planned.step;
    if (today.cost !== null) {
      step = Object.assign({}, planned.step, { cost: today.cost });
    }
    return Object.assign({}, planned, { step: step, moneyBack: today.moneyBack });
  });
}

function pointsLeft(step: GuideStep, fromSkill: number): GuideStep {
  const share = (step.to - fromSkill) / (step.to - step.from);
  return Object.assign({}, step, { from: fromSkill, crafts: Math.ceil(step.crafts * share), cost: step.cost * share });
}

function remainingPart(step: GuideStep, fromSkill: number, chanceBonus: number): GuideStep {
  if (step.from < fromSkill && partsGivePoints(step, chanceBonus)) {
    return pointsLeft(step, fromSkill);
  }
  return partLeft(step, fromSkill, chanceBonus);
}

const NEW_PLAN_MIN_SAVING = 10000;
const NEW_PLAN_MIN_SHARE = 0.1;

export function savesEnough(saving: number, base: number): boolean {
  return saving >= NEW_PLAN_MIN_SAVING && saving >= base * NEW_PLAN_MIN_SHARE;
}

export function remainingNetCost(saved: SavedGuide, context: CrafterContext, supply: Supply, fromSkill: number): number {
  const guide = saved.guide;
  const chanceBonus = workingOvertimeBonus(guide.workingOvertimeRank);
  const remaining = guide.steps.filter(function isLeft(step) {
    return step.to > fromSkill;
  }).map(function partLeftOf(step) {
    return remainingPart(step, fromSkill, chanceBonus);
  });
  const materials = planMaterials(saved, context, supply, remaining, {}, { made: [], finished: [], doneParts: [], laterParts: [] });
  const todays = stepsToday(saved, supply, remaining, materials);
  const stillCrafted = new Set<number>();
  remaining.forEach(function addStepRecipes(step, index) {
    addCraftedRecipes(stillCrafted, step.recipeId, materials.plans[index] || []);
  });
  let total = 0;
  remaining.forEach(function addRemaining(step, index) {
    const today = todays[index];
    let cost = step.cost;
    let back = 0;
    if (today !== undefined && today.cost !== null) {
      cost = today.cost;
    }
    if (today !== undefined && today.moneyBack !== null) {
      back = today.moneyBack.total;
    }
    total += cost - back;
  });
  const pool = createStockPool(context.name, context.ignoredCharacters, supply);
  for (const lesson of guide.lessons) {
    if (context.knownRecipeIds.indexOf(lesson.recipeId) === -1 && stillCrafted.has(lesson.recipeId)) {
      total += lessonCostToday(lesson, patternHolding(lesson, pool), supply);
    }
  }
  return total + heldRankFeesFor(guide.profession, fromSkill, guide.to, context.trainedTo, pool, supply);
}

interface RankTraining {
  cost: number;
  toPay: number;
  heldBook: MailedPattern | null;
}

function heldCopy(itemId: number | null, pool: StockPool): Holding | null {
  if (itemId === null) {
    return null;
  }
  const holdings = pool.get(itemId);
  if (holdings === undefined) {
    return null;
  }
  return holdings[0];
}

function heldRankBook(profession: string, rank: SkillRank, planFrom: number, trainedTo: number, pool: StockPool): MailedPattern | null {
  const book = rankBookOf(profession, rank.name);
  if (book === null || !needsRankTraining(rank, planFrom, trainedTo)) {
    return null;
  }
  const holding = heldCopy(book, pool);
  if (holding === null) {
    return null;
  }
  return { itemId: book, holding: holding };
}

function rankTraining(profession: string, rank: SkillRank, planFrom: number, trainedTo: number, pool: StockPool, supply: Supply): RankTraining {
  const heldBook = heldRankBook(profession, rank, planFrom, trainedTo, pool);
  if (heldBook === null) {
    const cost = rankCost(profession, rank, planFrom, trainedTo, supply);
    return { cost: cost, toPay: cost, heldBook: null };
  }
  const fee = rankFee(profession, rank.name);
  return { cost: fee + heldValueOf(heldBook.itemId, supply), toPay: fee, heldBook: heldBook };
}

function heldRankFeesFor(profession: string, from: number, to: number, trainedTo: number, pool: StockPool, supply: Supply): number {
  let total = 0;
  for (const rank of ranksBelow(to)) {
    total += rankTraining(profession, rank, from, trainedTo, pool, supply).cost;
  }
  return total;
}

function addStepMoneyBack(total: number, planned: PlannedStep): number {
  if (planned.moneyBack === null) {
    return total;
  }
  return total + planned.moneyBack.total;
}

export function salesPartOf(moneyBack: StepMoneyBack): number {
  return Math.max(0, moneyBack.total - moneyBack.count * moneyBack.back.vendor);
}

function addStepSalesBack(total: number, planned: PlannedStep): number {
  if (planned.moneyBack === null) {
    return total;
  }
  return total + salesPartOf(planned.moneyBack);
}

function lessonOfferToday(lesson: GuideLesson, supply: Supply): Offer | null {
  if (lesson.teachingItemId === null) {
    return null;
  }
  return buyOneOffer(lesson.teachingItemId, supply);
}

function patternHolding(lesson: GuideLesson, pool: StockPool): Holding | null {
  return heldCopy(lesson.teachingItemId, pool);
}

export function lessonCostToday(lesson: GuideLesson, heldBy: Holding | null, supply: Supply): number {
  if (lesson.teachingItemId !== null && heldBy !== null) {
    return heldValueOf(lesson.teachingItemId, supply);
  }
  const offer = lessonOfferToday(lesson, supply);
  if (offer === null) {
    return lesson.cost;
  }
  return offer.price;
}

function pricedLesson(lesson: GuideLesson, heldBy: Holding | null, supply: Supply): PlannedLesson {
  const offer = lessonOfferToday(lesson, supply);
  return Object.assign({}, lesson, { cost: lessonCostToday(lesson, heldBy, supply), fromVendor: offer !== null && offer.where === "vendor", heldBy: heldBy });
}

interface StageMoney {
  cost: number;
  moneyBack: number;
  runningTotal: number;
}

function stepsInRank(steps: PlannedStep[], rank: SkillRank): PlannedStep[] {
  return steps.filter(function isInRank(planned) {
    return skillRankAt(planned.step.from) === rank;
  });
}

function lessonsInRank(lessons: GuideLesson[], rank: SkillRank, knownRecipeIds: number[], pool: StockPool, supply: Supply): PlannedLesson[] {
  return lessons.filter(function isInRank(lesson) {
    return skillRankAt(lesson.learnAt) === rank;
  }).map(function pricedToday(lesson) {
    let heldBy: Holding | null = null;
    if (knownRecipeIds.indexOf(lesson.recipeId) === -1) {
      heldBy = patternHolding(lesson, pool);
    }
    return pricedLesson(lesson, heldBy, supply);
  });
}

function mailedBookOf(training: RankTraining, crafterName: string): MailedPattern[] {
  if (training.heldBook === null || training.heldBook.holding.character === crafterName) {
    return [];
  }
  return [training.heldBook];
}

function mailedPatternsOf(lessons: PlannedLesson[], crafterName: string): MailedPattern[] {
  const mailed: MailedPattern[] = [];
  for (const lesson of lessons) {
    if (lesson.heldBy !== null && lesson.teachingItemId !== null && lesson.heldBy.character !== crafterName) {
      mailed.push({ itemId: lesson.teachingItemId, holding: lesson.heldBy });
    }
  }
  return mailed;
}

function stageCost(stageSteps: PlannedStep[], lessons: PlannedLesson[], trainingCost: number): number {
  return stageSteps.reduce(addStepCost, 0) + lessons.reduce(addLessonCost, 0) + trainingCost;
}

function plansOfStep(planned: PlannedStep): Plan[] {
  return planned.plans;
}

function laterPlansOfStep(planned: PlannedStep): Plan[] {
  return planned.laterPlans;
}

function stagePlans(stageSteps: PlannedStep[], plansOf: (planned: PlannedStep) => Plan[]): Plan[] {
  return stageSteps.flatMap(plansOf);
}

function addLineCost(total: number, line: ShoppingLine): number {
  return total + line.cost;
}

function itemIdOfLine(line: ShoppingLine): number {
  return line.itemId;
}

function isBoughtOrCrafted(node: PlanNode): boolean {
  return node.buyQuantity > 0 || node.craftCount > 0;
}

function planUnitCost(node: PlanNode): number | null {
  if (node.craftCount > 0 && node.restCraftTotal !== null) {
    return node.restCraftTotal / (node.quantity - node.ownUsed);
  }
  if (node.buyOffer !== null) {
    return node.buyOffer.price;
  }
  return null;
}

function isVendorWorthIt(vendor: Offer, planned: number | null): boolean {
  return planned === null || preferredOffer<{ price: number }>(vendor, { price: planned }) === vendor;
}

function buyerOf(node: PlanNode): string {
  return node.stockOwner || "";
}

function vendorTipOf(node: PlanNode, supply: Supply): VendorTip | null {
  const vendor = limitedVendorOffer(node.itemId, supply);
  if (vendor === null) {
    return null;
  }
  return { itemId: node.itemId, buyer: buyerOf(node), price: vendor.price, buy: isVendorWorthIt(vendor, planUnitCost(node)) };
}

function addVendorTips(tips: Map<string, VendorTip>, planned: PlannedStep, supply: Supply): void {
  const craftedForSkill = itemsCraftedForSkill(planned.step);
  for (const plan of planned.plans) {
    for (const node of collectNodes(plan.root, [])) {
      const key = node.itemId + "|" + buyerOf(node);
      if (tips.has(key) || craftedForSkill.indexOf(node.itemId) !== -1 || !isBoughtOrCrafted(node)) {
        continue;
      }
      const tip = vendorTipOf(node, supply);
      if (tip !== null) {
        tips.set(key, tip);
      }
    }
  }
}

function vendorTipsOf(stageSteps: PlannedStep[], supply: Supply): VendorTip[] {
  const tips = new Map<string, VendorTip>();
  for (const planned of stageSteps) {
    addVendorTips(tips, planned, supply);
  }
  return Array.from(tips.values());
}

function plannedStage(rank: SkillRank, stageSteps: PlannedStep[], lessons: PlannedLesson[], money: StageMoney, training: RankTraining, crafterName: string, leftOut: string[], supply: Supply): PlannedStage {
  const plans = stagePlans(stageSteps, plansOfStep);
  const totals = aggregatePlans(plans);
  const later = aggregatePlans(stagePlans(stageSteps, laterPlansOfStep)).shopping;
  return {
    rank: rank,
    steps: mergeSameCraftSteps(stageSteps),
    lessons: lessons,
    cost: money.cost,
    trainingCost: training.toPay,
    heldBook: training.heldBook,
    moneyBack: money.moneyBack,
    salesBack: stageSteps.reduce(addStepSalesBack, 0),
    runningTotal: money.runningTotal,
    shopping: totals.shopping,
    boughtLater: later.map(itemIdOfLine),
    laterCost: later.reduce(addLineCost, 0),
    taking: totals.taking,
    altCrafts: altCraftsOf(plans, crafterName),
    tallies: characterTallies(plans, crafterName, totals.shopping, mailedPatternsOf(lessons, crafterName).concat(mailedBookOf(training, crafterName))),
    vendorTips: vendorTipsOf(stageSteps, supply),
    leftOut: leftOut
  };
}

function addCraftedRecipes(recipeIds: Set<number>, recipeId: number, plans: Plan[]): void {
  recipeIds.add(recipeId);
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (node.recipe !== null && node.craftCount > 0) {
        recipeIds.add(node.recipe.id);
      }
    }
  }
}

export function recipesStillCrafted(stages: PlannedStage[]): Set<number> {
  const recipeIds = new Set<number>();
  for (const stage of stages) {
    for (const planned of stage.steps) {
      if (!planned.done) {
        addCraftedRecipes(recipeIds, planned.step.recipeId, planned.plans.concat(planned.laterPlans));
      }
    }
  }
  return recipeIds;
}

export function materialRoutes(saved: SavedGuide, context: CrafterContext, supply: Supply): StepRoutes {
  return stepRoutesOf(planSteps(saved, context, supply).steps, context, saved.guide.profession, supply);
}

interface PricedPlan {
  steps: PlannedStep[];
  leftOut: string[];
}

function pricedPlan(saved: SavedGuide, context: CrafterContext, supply: Supply): PricedPlan {
  const planned = planSteps(saved, context, supply);
  return { steps: pricedToday(planned.steps, stepsToday(saved, supply, saved.guide.steps, planned)), leftOut: planned.leftOut };
}

function pricedSteps(saved: SavedGuide, context: CrafterContext, supply: Supply): PlannedStep[] {
  return pricedPlan(saved, context, supply).steps;
}

export function openNetCost(steps: PlannedStep[]): number {
  const open = steps.filter(isOpenStep);
  return open.reduce(addStepCost, 0) - open.reduce(addStepMoneyBack, 0);
}

export interface RouteSwitch {
  saving: number;
  choices: StepRoutes;
}

function withRoutes(saved: SavedGuide, choices: StepRoutes): SavedGuide {
  return Object.assign({}, saved, { stepRoutes: mergedRoutes([saved.stepRoutes || {}, choices]) });
}

export function routeSwitch(saved: SavedGuide, context: CrafterContext, supply: Supply, choices: StepRoutes, currentNet: number): RouteSwitch {
  let switched = pricedSteps(withRoutes(saved, choices), context, supply);
  const agreeing = agreeingRoutes(switched, choices, context, saved.guide.profession, supply);
  if (routeCount(agreeing) === 0) {
    return { saving: 0, choices: {} };
  }
  if (routeCount(agreeing) < routeCount(choices)) {
    switched = pricedSteps(withRoutes(saved, agreeing), context, supply);
  }
  return { saving: currentNet - openNetCost(switched), choices: agreeing };
}

export function planStages(saved: SavedGuide, context: CrafterContext, supply: Supply): PlannedStage[] {
  const guide = saved.guide;
  const priced = pricedPlan(saved, context, supply);
  const steps = priced.steps;
  const pool = createStockPool(context.name, context.ignoredCharacters, supply);
  const stages: PlannedStage[] = [];
  let runningTotal = 0;
  for (const rank of SKILL_RANKS) {
    const stageSteps = stepsInRank(steps, rank);
    const lessons = lessonsInRank(guide.lessons, rank, context.knownRecipeIds, pool, supply);
    if (stageSteps.length === 0 && lessons.length === 0) {
      continue;
    }
    const training = rankTraining(guide.profession, rank, guide.from, context.trainedTo, pool, supply);
    const cost = stageCost(stageSteps, lessons, training.cost);
    const moneyBack = stageSteps.reduce(addStepMoneyBack, 0);
    runningTotal += cost - moneyBack;
    stages.push(plannedStage(rank, stageSteps, lessons, { cost: cost, moneyBack: moneyBack, runningTotal: runningTotal }, training, context.name, priced.leftOut, supply));
  }
  return stages;
}
