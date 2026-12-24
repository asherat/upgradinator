import { MADE_EARLIER, MAX_RECIPE_DEPTH, aggregatePlans, buyOffer, cheapestRecipeFor, collectNodes, createStockPool, keepSpareParts, planEntries } from "./crafting-plan.ts";
import type { CraftingEntry, Holding, MaterialSource, Plan, PlanMode, PlanNode, PlanOptions, Recipe, StockPool, Supply } from "./crafting-plan.ts";
import type { CraftCheck } from "./profession-recipes.ts";
import { toolCategory } from "./profession-tools.ts";
import { canCraftAt, recipeInfos } from "./profession-candidates.ts";
import type { Pricing } from "./profession-candidates.ts";
import type { GuideLesson, GuideStep } from "./profession-guide.ts";

export const TICKED_PREP = "ticked";

export interface MadeForStep {
  position: number;
  itemId: number;
  count: number;
}

export type StepCraftCheck = (recipe: Recipe, step: GuideStep) => boolean;

export interface StepProgress {
  made: MadeForStep[];
  finished: boolean[];
  doneParts: (GuideStep | null)[];
  laterParts: (GuideStep | null)[];
}

export interface StepPlans {
  plans: Plan[][];
  doneParts: Plan[][];
  laterParts: Plan[][];
}

export type StepRoutes = Record<string, Record<string, MaterialSource>>;

function stepEntries(step: GuideStep): CraftingEntry[] {
  const entries: CraftingEntry[] = step.reagents.map(function entryOf(reagent) {
    return { itemId: reagent[0], quantity: reagent[1] * step.crafts };
  });
  for (const categoryId of step.tools || []) {
    const itemId = toolCategory(categoryId).itemId;
    if (itemId !== null) {
      entries.push({ itemId: itemId, quantity: 1 });
    }
  }
  for (const extra of step.extraCrafts || []) {
    entries.push({ itemId: extra[0], quantity: extra[1], forSkill: true });
  }
  return entries;
}

export function stepCraftCheck(profession: string, knownRecipeIds: number[], lessons: GuideLesson[], canCraft: CraftCheck, skippedRecipeIds: number[], supply: Supply): StepCraftCheck {
  const pricing: Pricing = { profession: profession, canCraft: canCraft, countsAuctionSales: false, infos: recipeInfos(profession, knownRecipeIds, 0, skippedRecipeIds, new Map(), supply), cache: new Map() };
  function isLearnedBy(recipe: Recipe, step: GuideStep): boolean {
    return knownRecipeIds.includes(recipe.id) || lessons.some(function teaches(lesson) {
      return lesson.recipeId === recipe.id && lesson.learnAt < step.to;
    });
  }
  return function canCraftInStep(recipe: Recipe, step: GuideStep): boolean {
    return (recipe.profession !== profession || isLearnedBy(recipe, step)) && canCraftAt(pricing, recipe, step.from, supply);
  };
}

function keepProducts(pool: StockPool, step: GuideStep, position: number): void {
  if (step.itemId === null || step.makes === undefined) {
    return;
  }
  const holdings = pool.get(step.itemId) || [];
  holdings.push({ character: MADE_EARLIER, place: String(position), count: step.crafts * step.makes });
  pool.set(step.itemId, holdings);
}

function addMadeForStep(pool: StockPool, made: MadeForStep[], position: number): void {
  for (const entry of made) {
    if (entry.position === position) {
      const holdings = pool.get(entry.itemId) || [];
      holdings.push({ character: MADE_EARLIER, place: TICKED_PREP, count: entry.count, usedFirst: true });
      pool.set(entry.itemId, holdings);
    }
  }
}

function isMadeForStep(made: MadeForStep[], position: number, itemId: number): boolean {
  return made.some(function matches(entry) {
    return entry.position === position && entry.itemId === itemId;
  });
}

function isTickedPrep(holding: Holding): boolean {
  return holding.place === TICKED_PREP && holding.character === MADE_EARLIER;
}

function isNotTickedPrep(holding: Holding): boolean {
  return !isTickedPrep(holding);
}

function dropMadeForStep(pool: StockPool, made: MadeForStep[], position: number): void {
  for (const entry of made) {
    if (entry.position === position) {
      pool.set(entry.itemId, (pool.get(entry.itemId) || []).filter(isNotTickedPrep));
    }
  }
}

export function tickedPrepCount(node: PlanNode): number {
  let count = 0;
  for (const holding of node.taken) {
    if (isTickedPrep(holding)) {
      count += holding.count;
    }
  }
  return count;
}

function isMadeEarlier(holding: Holding): boolean {
  return holding.character === MADE_EARLIER;
}

interface SetAside {
  holding: Holding;
  count: number;
}

function keptCountOf(step: GuideStep, itemId: number): number {
  for (const [keptId, count] of step.keptHeld || []) {
    if (keptId === itemId) {
      return count;
    }
  }
  return Infinity;
}

function setAsideFrom(holdings: Holding[], count: number, aside: SetAside[]): void {
  let left = count;
  for (const holding of holdings.slice().reverse()) {
    if (isMadeEarlier(holding)) {
      continue;
    }
    const kept = Math.min(left, holding.count);
    if (kept > 0) {
      holding.count -= kept;
      left -= kept;
      aside.push({ holding: holding, count: kept });
    }
  }
}

function setAsideKept(pool: StockPool, step: GuideStep): SetAside[] {
  const aside: SetAside[] = [];
  for (const itemId of step.keptToSell || []) {
    setAsideFrom(pool.get(itemId) || [], keptCountOf(step, itemId), aside);
  }
  return aside;
}

function returnKept(aside: SetAside[]): void {
  for (const kept of aside) {
    kept.holding.count += kept.count;
  }
}

function takenAsProducts(holding: Holding, products: Holding[]): Holding[] {
  if (isMadeEarlier(holding)) {
    return [holding];
  }
  const taken: Holding[] = [];
  let left = holding.count;
  for (const product of products) {
    const count = Math.min(left, product.count);
    if (count > 0) {
      product.count -= count;
      left -= count;
      taken.push({ character: holding.character, place: holding.place, count: count, madeInStep: Number(product.place) });
    }
  }
  if (left > 0) {
    taken.push({ character: holding.character, place: holding.place, count: left });
  }
  return taken;
}

function countFinishedProducts(plans: Plan[], finished: StockPool): void {
  if (finished.size === 0) {
    return;
  }
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      const products = finished.get(node.itemId);
      if (products !== undefined) {
        node.taken = node.taken.flatMap(function asProducts(holding) {
          return takenAsProducts(holding, products);
        });
      }
    }
  }
}

function planFinishedStep(finished: StockPool, step: GuideStep, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const plans = planEntries(stepEntries(step), finished, overrides, options, supply);
  keepProducts(finished, step, position);
  keepSpareParts(finished, plans, String(position));
  return plans;
}

function donePartPlans(products: StockPool, progress: StepProgress, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const part = progress.doneParts[position];
  if (part === undefined || part === null) {
    return [];
  }
  return planFinishedStep(products, part, position, overrides, options, supply);
}

function planInStock(pool: StockPool, products: StockPool, step: GuideStep, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const aside = setAsideKept(pool, step);
  const plans = planEntries(stepEntries(step), pool, overrides, options, supply);
  returnKept(aside);
  countFinishedProducts(plans, products);
  keepProducts(pool, step, position);
  keepSpareParts(pool, plans, String(position));
  return plans;
}

interface Batches {
  plans: Plan[];
  later: Plan[];
}

function copiedHolding(holding: Holding): Holding {
  return Object.assign({}, holding);
}

function copiedPool(pool: StockPool): StockPool {
  const copy: StockPool = new Map();
  pool.forEach(function copyHoldings(holdings, itemId) {
    copy.set(itemId, holdings.map(copiedHolding));
  });
  return copy;
}

function restorePool(pool: StockPool, saved: StockPool): void {
  pool.clear();
  saved.forEach(function putBack(holdings, itemId) {
    pool.set(itemId, holdings);
  });
}

interface BatchedPlans {
  plans: Plan[];
  laterPlans: Plan[];
}

export function wholeStepPlans(planned: BatchedPlans): Plan[] {
  return planned.plans.concat(planned.laterPlans);
}

function buysAnything(plans: Plan[]): boolean {
  return aggregatePlans(plans).shopping.length > 0;
}

function wholeStep(first: GuideStep, later: GuideStep): GuideStep {
  return Object.assign({}, first, { crafts: first.crafts + later.crafts, cost: first.cost + later.cost });
}

function planInBatches(pool: StockPool, products: StockPool, step: GuideStep, later: GuideStep | null, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Batches {
  if (later === null) {
    return { plans: planInStock(pool, products, step, position, overrides, options, supply), later: [] };
  }
  const poolBefore = copiedPool(pool);
  const productsBefore = copiedPool(products);
  const plans = planInStock(pool, products, step, position, overrides, options, supply);
  const laterPlans = planInStock(pool, products, later, position, overrides, options, supply);
  if (buysAnything(laterPlans)) {
    return { plans: plans, later: laterPlans };
  }
  restorePool(pool, poolBefore);
  restorePool(products, productsBefore);
  return { plans: planInStock(pool, products, wholeStep(step, later), position, overrides, options, supply), later: [] };
}

function routedOptions(options: PlanOptions, routes: StepRoutes, position: number): PlanOptions {
  const route = routes[position];
  if (route === undefined) {
    return options;
  }
  return Object.assign({}, options, { restChoices: Object.assign({}, route, options.restChoices) });
}

function planSteps(steps: GuideStep[], overrides: Record<string, PlanMode>[], options: PlanOptions, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const pool = createStockPool(options.crafterName, options.ignoredCharacters, supply);
  const products: StockPool = new Map();
  const planned: StepPlans = { plans: [], doneParts: [], laterParts: [] };
  steps.forEach(function plan(step, position) {
    if (progress.finished[position] === true) {
      planned.plans.push(planFinishedStep(products, step, position, overrides[position], options, supply));
      planned.doneParts.push([]);
      planned.laterParts.push([]);
      return;
    }
    planned.doneParts.push(donePartPlans(products, progress, position, overrides[position], options, supply));
    const stepOptions = routedOptions(options, routes, position);
    addMadeForStep(pool, progress.made, position);
    const batches = planInBatches(pool, products, step, progress.laterParts[position] || null, position, overrides[position], stepOptions, supply);
    planned.plans.push(batches.plans);
    planned.laterParts.push(batches.later);
    dropMadeForStep(pool, progress.made, position);
  });
  return planned;
}

function buyInstead(planned: Plan[][], steps: GuideStep[], canCraft: StepCraftCheck, overrides: Record<string, PlanMode>[], supply: Supply): boolean {
  let hasChanged = false;
  planned.forEach(function check(plans, position) {
    for (const plan of plans) {
      for (const node of collectNodes(plan.root, [])) {
        if (node.recipe !== null && !canCraft(node.recipe, steps[position]) && !overrides[position][node.itemId] && buyOffer(node.itemId, supply) !== null) {
          overrides[position][node.itemId] = "buy";
          hasChanged = true;
        }
      }
    }
  });
  return hasChanged;
}

function markUncraftable(planned: Plan[][], steps: GuideStep[], canCraft: StepCraftCheck, supply: Supply): void {
  planned.forEach(function mark(plans, position) {
    for (const plan of plans) {
      for (const node of collectNodes(plan.root, [])) {
        const recipe = cheapestRecipeFor(node.itemId, supply);
        if (node.recipe === null && recipe !== null && !canCraft(recipe, steps[position])) {
          node.canCraft = false;
        }
      }
    }
  });
}

export function itemsCraftedForSkill(step: GuideStep): number[] {
  return step.craftedForPoints || [];
}

export function planStepMaterials(steps: GuideStep[], canCraft: StepCraftCheck, options: PlanOptions, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const overrides = steps.map(function craftedForPoints(step, position): Record<string, PlanMode> {
    const modes: Record<string, PlanMode> = {};
    for (const itemId of itemsCraftedForSkill(step)) {
      if (!isMadeForStep(progress.made, position, itemId)) {
        modes[itemId] = "craft";
      }
    }
    return modes;
  });
  const doneSteps = steps.map(function donePartOrStep(step, position) {
    return progress.doneParts[position] || step;
  });
  let planned = planSteps(steps, overrides, options, routes, progress, supply);
  for (let round = 0; round < MAX_RECIPE_DEPTH; round += 1) {
    const stepsChanged = buyInstead(planned.plans, steps, canCraft, overrides, supply);
    const donePartsChanged = buyInstead(planned.doneParts, doneSteps, canCraft, overrides, supply);
    const laterPartsChanged = buyInstead(planned.laterParts, steps, canCraft, overrides, supply);
    if (!stepsChanged && !donePartsChanged && !laterPartsChanged) {
      break;
    }
    planned = planSteps(steps, overrides, options, routes, progress, supply);
  }
  markUncraftable(planned.plans, steps, canCraft, supply);
  markUncraftable(planned.laterParts, steps, canCraft, supply);
  return planned;
}
