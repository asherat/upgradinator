import { MADE_EARLIER, aggregatePlans, buyOneOffer, collectNodes, createStockPool, limitedVendorOffer, madeEarlierUsed } from "./crafting-plan.ts";
import type { Holding, Offer, Plan, PlanNode, ShoppingLine, StockPool, Supply, TakingLine } from "./crafting-plan.ts";
import { preferredOffer } from "./prices.ts";
import type { SavedGuide } from "./types.ts";
import { heldValueOf, moneyBackOf } from "./money-back.ts";
import { isToolItem } from "./profession-tools.ts";
import type { MoneyBack } from "./money-back.ts";
import { SKILL_RANKS, rankCost, rankFeesFor, skillRankAt } from "./profession-recipes.ts";
import type { SkillRank } from "./profession-recipes.ts";
import type { GuideLesson, GuideStep } from "./profession-guide.ts";
import { itemsCraftedForSkill, planStepMaterials, stepCraftCheck } from "./profession-step-materials.ts";
import { mergeSameCraftSteps, planSteps, unlearnedRecipesOf } from "./profession-plan.ts";
import type { CrafterContext, PlannedStep, StepMoneyBack } from "./profession-plan.ts";
import { altCraftsOf, characterTallies } from "./profession-tallies.ts";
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
  moneyBack: number;
  salesBack: number;
  runningTotal: number;
  shopping: ShoppingLine[];
  taking: TakingLine[];
  altCrafts: AltCraft[];
  tallies: CharacterTally[];
  vendorTips: VendorTip[];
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

function withoutStock(supply: Supply): Supply {
  return Object.assign({}, supply, { stock: [] });
}

interface StepToday {
  cost: number | null;
  moneyBack: StepMoneyBack | null;
}

function usedLater(plans: Plan[][], producer: number, itemId: number): number {
  let used = 0;
  for (const stepPlans of plans) {
    for (const plan of stepPlans) {
      for (const node of collectNodes(plan.root, [])) {
        for (const taken of node.taken) {
          if (taken.character === MADE_EARLIER && taken.place === String(producer) && node.itemId === itemId) {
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

function stepMaterialPlans(saved: SavedGuide, context: CrafterContext, supply: Supply, steps: GuideStep[]): Plan[][] {
  const guide = saved.guide;
  const craftCheck = stepCraftCheck(guide.profession, context.knownRecipeIds, context.canCraft, Boolean(guide.usesCooldowns), unlearnedRecipesOf(saved), supply);
  const options = { crafterName: context.name, crafters: context.crafterElsewhere, restChoices: saved.materialChoices || {}, ignoredCharacters: context.ignoredCharacters };
  return planStepMaterials(steps, craftCheck, options, [], supply);
}

function stepsToday(plans: Plan[][], supply: Supply, steps: GuideStep[], countsAuctionSales: boolean): StepToday[] {
  const backs = stepMoneyBacks(steps, plans, supply, countsAuctionSales);
  return plans.map(function todayOf(stepPlans, index): StepToday {
    const totals = aggregatePlans(stepPlans);
    let cost: number | null = totals.total;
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

function remainingShare(step: GuideStep, fromSkill: number): number {
  if (step.to <= fromSkill) {
    return 0;
  }
  if (step.from >= fromSkill) {
    return 1;
  }
  return (step.to - fromSkill) / (step.to - step.from);
}

function remainingPart(step: GuideStep, fromSkill: number): GuideStep {
  const share = remainingShare(step, fromSkill);
  if (share === 1) {
    return step;
  }
  return Object.assign({}, step, { from: fromSkill, crafts: Math.ceil(step.crafts * share), cost: step.cost * share });
}

function heldValueTaken(plans: Plan[][], supply: Supply): number {
  let value = 0;
  for (const stepPlans of plans) {
    for (const plan of stepPlans) {
      for (const node of collectNodes(plan.root, [])) {
        const fromHeld = node.ownUsed - madeEarlierUsed(node);
        if (fromHeld > 0 && !isToolItem(node.itemId)) {
          value += heldValueOf(node.itemId, supply) * fromHeld;
        }
      }
    }
  }
  return value;
}

export function remainingNetCost(saved: SavedGuide, context: CrafterContext, supply: Supply, fromSkill: number): number {
  const guide = saved.guide;
  const remaining = guide.steps.filter(function isLeft(step) {
    return step.to > fromSkill;
  }).map(function partLeft(step) {
    return remainingPart(step, fromSkill);
  });
  const plans = stepMaterialPlans(saved, context, supply, remaining);
  const todays = stepsToday(plans, supply, remaining, Boolean(guide.countsAuctionSales));
  let total = heldValueTaken(plans, supply);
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
    if (context.knownRecipeIds.indexOf(lesson.recipeId) === -1) {
      total += lessonCostToday(lesson, patternHolding(lesson, pool), supply);
    }
  }
  return total + rankFeesFor(guide.profession, fromSkill, guide.to, supply);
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
  if (lesson.teachingItemId === null) {
    return null;
  }
  const holdings = pool.get(lesson.teachingItemId);
  if (holdings === undefined) {
    return null;
  }
  return holdings[0];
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
  if (offer === null) {
    return Object.assign({}, lesson, { fromVendor: false, heldBy: heldBy });
  }
  return Object.assign({}, lesson, { cost: offer.price, fromVendor: offer.where === "vendor", heldBy: heldBy });
}

interface StageMoney {
  cost: number;
  trainingCost: number;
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

function stagePlans(stageSteps: PlannedStep[]): Plan[] {
  const plans: Plan[] = [];
  for (const planned of stageSteps) {
    plans.push(...planned.plans);
  }
  return plans;
}

function isBoughtOrCrafted(node: PlanNode): boolean {
  return node.buyQuantity > 0 || node.craftCount > 0;
}

function planUnitCost(node: PlanNode): number | null {
  if (node.craftCount > 0 && node.craftTotal !== null) {
    return node.craftTotal / node.quantity;
  }
  if (node.buyOffer !== null) {
    return node.buyOffer.price;
  }
  return null;
}

function isVendorWorthIt(vendor: Offer, planned: number | null): boolean {
  return planned === null || preferredOffer(vendor, { price: planned, where: "plan" }) === vendor;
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

function plannedStage(rank: SkillRank, stageSteps: PlannedStep[], lessons: PlannedLesson[], money: StageMoney, crafterName: string, supply: Supply): PlannedStage {
  const plans = stagePlans(stageSteps);
  const totals = aggregatePlans(plans);
  return {
    rank: rank,
    steps: mergeSameCraftSteps(stageSteps),
    lessons: lessons,
    cost: money.cost,
    trainingCost: money.trainingCost,
    moneyBack: money.moneyBack,
    salesBack: stageSteps.reduce(addStepSalesBack, 0),
    runningTotal: money.runningTotal,
    shopping: totals.shopping,
    taking: totals.taking,
    altCrafts: altCraftsOf(plans, crafterName),
    tallies: characterTallies(plans, crafterName, totals.shopping, mailedPatternsOf(lessons, crafterName)),
    vendorTips: vendorTipsOf(stageSteps, supply)
  };
}

export function planStages(saved: SavedGuide, context: CrafterContext, supply: Supply): PlannedStage[] {
  const guide = saved.guide;
  const marketSupply = withoutStock(supply);
  const marketPlans = stepMaterialPlans(saved, context, marketSupply, guide.steps);
  const steps = pricedToday(planSteps(saved, context, supply), stepsToday(marketPlans, marketSupply, guide.steps, Boolean(guide.countsAuctionSales)));
  const pool = createStockPool(context.name, context.ignoredCharacters, supply);
  const stages: PlannedStage[] = [];
  let runningTotal = 0;
  for (const rank of SKILL_RANKS) {
    const stageSteps = stepsInRank(steps, rank);
    const lessons = lessonsInRank(guide.lessons, rank, context.knownRecipeIds, pool, supply);
    if (stageSteps.length === 0 && lessons.length === 0) {
      continue;
    }
    const training = rankCost(guide.profession, rank, guide.from, supply);
    const cost = stageCost(stageSteps, lessons, training);
    const moneyBack = stageSteps.reduce(addStepMoneyBack, 0);
    runningTotal += cost - moneyBack;
    stages.push(plannedStage(rank, stageSteps, lessons, { cost: cost, trainingCost: training, moneyBack: moneyBack, runningTotal: runningTotal }, context.name, supply));
  }
  return stages;
}
