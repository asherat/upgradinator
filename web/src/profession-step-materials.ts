import { MADE_EARLIER, MAX_RECIPE_DEPTH, aggregatePlans, buyOffer, cheapestRecipeFor, collectNodes, createStockPool, holdingKey, isOnAnUnusedCooldown, keepSpareParts, planEntries, stockAvailable } from "./crafting-plan.ts";
import type { CraftingEntry, Holding, MaterialSource, Plan, PlanMode, PlanNode, PlanOptions, Recipe, StockPool, Supply } from "./crafting-plan.ts";
import { recipeLevels } from "./profession-recipes.ts";
import type { CraftCheck } from "./profession-recipes.ts";
import { isToolItem, missingTools, toolCategory, toolCategoryOfItem, toolsFirst } from "./profession-tools.ts";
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

function isTaughtForStep(recipe: Recipe, lessons: GuideLesson[], step: GuideStep): boolean {
  const levels = recipeLevels(recipe.id);
  return (levels === null || levels[0] <= step.from) && lessons.some(function teaches(lesson) {
    return lesson.recipeId === recipe.id && lesson.learnAt < step.to;
  });
}

export function stepCraftCheck(profession: string, knownRecipeIds: number[], lessons: GuideLesson[], canCraft: CraftCheck, skippedRecipeIds: number[], supply: Supply): StepCraftCheck {
  function isLearnedBy(recipe: Recipe, step: GuideStep): boolean {
    return !skippedRecipeIds.includes(recipe.id) && (knownRecipeIds.includes(recipe.id) || isTaughtForStep(recipe, lessons, step));
  }
  return function canCraftInStep(recipe: Recipe, step: GuideStep): boolean {
    return !isOnAnUnusedCooldown(recipe, supply) && canCraft(recipe) && (recipe.profession !== profession || isLearnedBy(recipe, step));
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

function tickedHolding(entry: MadeForStep): Holding {
  return { character: MADE_EARLIER, place: TICKED_PREP, count: entry.count, usedFirst: true };
}

function addMadeForStep(pool: StockPool, made: MadeForStep[], ticked: Holding[], position: number): void {
  made.forEach(function addTicked(entry, index) {
    if (entry.position === position) {
      pool.set(entry.itemId, (pool.get(entry.itemId) || []).concat([ticked[index]]));
    }
  });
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

function setAsideUnmadeParts(pool: StockPool, step: GuideStep, made: MadeForStep[], position: number): SetAside[] {
  const aside: SetAside[] = [];
  for (const [itemId, count] of step.partsMade || []) {
    if (!isMadeForStep(made, position, itemId)) {
      setAsideFrom(pool.get(itemId) || [], stockAvailable(pool, itemId) - count, aside);
    }
  }
  return aside;
}

function setAsideMadeAfter(pool: StockPool, position: number): SetAside[] {
  const aside: SetAside[] = [];
  for (const holding of Array.from(pool.values()).flat()) {
    if (isMadeEarlier(holding) && Number(holding.place) > position) {
      aside.push({ holding: holding, count: holding.count });
      holding.count = 0;
    }
  }
  return aside;
}

function returnSetAside(aside: SetAside[]): void {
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

function needsTool(recipe: Recipe | null, toolId: number): boolean {
  return recipe !== null && missingTools(recipe, [toolCategoryOfItem(toolId) as number]).length < (recipe.tools || []).length;
}

function partsBoughtForTool(itemId: number, supply: Supply): Record<string, PlanMode> {
  const modes: Record<string, PlanMode> = {};
  const recipe = cheapestRecipeFor(itemId, supply);
  if (recipe === null || !isToolItem(itemId)) {
    return modes;
  }
  for (const [partId] of recipe.reagents) {
    if (needsTool(cheapestRecipeFor(partId, supply), itemId) && buyOffer(partId, supply) !== null) {
      modes[partId] = "buy";
    }
  }
  return modes;
}

function entryItemId(entry: CraftingEntry): number {
  return entry.itemId;
}

function planStepEntries(step: GuideStep, pool: StockPool, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const entries = stepEntries(step);
  const plans = toolsFirst(entries, entryItemId).flatMap(function planned(entry) {
    return planEntries([entry], pool, Object.assign({}, overrides, partsBoughtForTool(entry.itemId, supply)), options, supply);
  });
  return plans.sort(function inStepOrder(one, other) {
    return entries.indexOf(one.entry) - entries.indexOf(other.entry);
  });
}

function planFinishedStep(finished: StockPool, step: GuideStep, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const plans = planStepEntries(step, finished, overrides, options, supply);
  keepProducts(finished, step, position);
  keepSpareParts(finished, plans, String(position));
  return plans;
}

function donePartPlans(products: StockPool, progress: StepProgress, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const part = progress.doneParts[position];
  if (part === undefined || part === null) {
    return [];
  }
  return planFinishedStep(products, part, position, Object.assign(craftModes(itemsCraftedForSkill(part)), overrides), options, supply);
}

function planInStock(pool: StockPool, products: StockPool, step: GuideStep, position: number, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const aside = setAsideKept(pool, step);
  const plans = planStepEntries(step, pool, overrides, options, supply);
  returnSetAside(aside);
  countFinishedProducts(plans, products);
  keepSpareParts(pool, plans, String(position));
  return plans;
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

export function wholeStep(first: GuideStep, later: GuideStep | null | undefined): GuideStep {
  if (!later) {
    return first;
  }
  return Object.assign({}, first, { crafts: first.crafts + later.crafts, cost: first.cost + later.cost });
}

function isCraftedBefore(routes: StepRoutes, position: number, itemId: string): boolean {
  return Object.keys(routes).some(function craftsItem(step) {
    return Number(step) < position && routes[step][itemId] === "craft";
  });
}

function routedOptions(options: PlanOptions, routes: StepRoutes, step: GuideStep, position: number): PlanOptions {
  const route = Object.assign({}, routes[position]);
  for (const itemId of Object.keys(route)) {
    if (route[itemId] !== "craft" && isCraftedBefore(routes, position, itemId)) {
      delete route[itemId];
    }
  }
  const restChoices: Record<string, PlanMode> = Object.assign({}, route, options.restChoices);
  if (step.partsMade !== undefined) {
    Object.assign(restChoices, craftModes(itemsCraftedForSkill(step)));
  }
  return Object.assign({}, options, { restChoices: restChoices });
}

function noPlans(): Plan[] {
  return [];
}

function keepForAlts(pool: StockPool, keptForAlts: Map<string, number>): void {
  const toKeep = new Map(keptForAlts);
  for (const [itemId, holdings] of pool) {
    pool.set(itemId, holdings.flatMap(function keptAndSpare(holding) {
      const key = holdingKey(itemId, holding.character);
      const needed = toKeep.get(key) || 0;
      const kept = Math.min(needed, holding.count);
      toKeep.set(key, needed - kept);
      return [Object.assign({}, holding, { count: kept, keptForAlt: true }), Object.assign({}, holding, { count: holding.count - kept })];
    }));
  }
}

function planSteps(steps: GuideStep[], overrides: Record<string, PlanMode>[], options: PlanOptions, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const pool = createStockPool(options.crafterName, options.ignoredCharacters, supply);
  if (options.keptForAlts !== undefined) {
    keepForAlts(pool, options.keptForAlts);
  }
  const products: StockPool = new Map();
  const ticked = progress.made.map(tickedHolding);
  const planned: StepPlans = { plans: [], doneParts: [], laterParts: steps.map(noPlans) };
  function planPart(part: GuideStep, position: number): Plan[] {
    const aside = setAsideUnmadeParts(pool, part, progress.made, position);
    addMadeForStep(pool, progress.made, ticked, position);
    const plans = planInStock(pool, products, part, position, overrides[position], routedOptions(options, routes, part, position), supply);
    dropMadeForStep(pool, progress.made, position);
    returnSetAside(aside);
    return plans;
  }
  steps.forEach(function planFirstPart(step, position) {
    if (progress.finished[position] === true) {
      planned.plans.push(planFinishedStep(products, step, position, overrides[position], options, supply));
      planned.doneParts.push([]);
      return;
    }
    planned.doneParts.push(donePartPlans(products, progress, position, overrides[position], options, supply));
    planned.plans.push(planPart(step, position));
    keepProducts(pool, wholeStep(step, progress.laterParts[position]), position);
  });
  progress.laterParts.forEach(function planLaterPart(later, position) {
    if (later !== null) {
      const aside = setAsideMadeAfter(pool, position);
      planned.laterParts[position] = planPart(later, position);
      returnSetAside(aside);
    }
  });
  return planned;
}

function planBatches(steps: GuideStep[], overrides: Record<string, PlanMode>[], options: PlanOptions, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const planned = planSteps(steps, overrides, options, routes, progress, supply);
  const held = progress.laterParts.map(function whenHeld(later, position) {
    if (buysAnything(planned.laterParts[position])) {
      return null;
    }
    return later;
  });
  if (!held.some(Boolean)) {
    return planned;
  }
  const whole = steps.map(function withHeldPart(step, position) {
    return wholeStep(step, held[position]);
  });
  const laterParts = progress.laterParts.map(function stillLater(later, position) {
    if (held[position] !== null) {
      return null;
    }
    return later;
  });
  return planBatches(whole, overrides, options, routes, Object.assign({}, progress, { laterParts: laterParts }), supply);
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

function canMakeFor(node: PlanNode, recipe: Recipe, step: GuideStep, canCraft: StepCraftCheck, options: PlanOptions): boolean {
  return canCraft(recipe, step) && (node.stockOwner === null || options.crafters(recipe, node.stockOwner) !== null);
}

function markUncraftable(planned: Plan[][], steps: GuideStep[], canCraft: StepCraftCheck, options: PlanOptions, supply: Supply): void {
  planned.forEach(function mark(plans, position) {
    for (const plan of plans) {
      for (const node of collectNodes(plan.root, [])) {
        const recipe = cheapestRecipeFor(node.itemId, supply);
        if (node.recipe === null && recipe !== null && !canMakeFor(node, recipe, steps[position], canCraft, options)) {
          node.canCraft = false;
        }
      }
    }
  });
}

export function itemsCraftedForSkill(step: GuideStep): number[] {
  return step.craftedForPoints || [];
}

function craftModes(itemIds: number[]): Record<string, PlanMode> {
  const modes: Record<string, PlanMode> = {};
  for (const itemId of itemIds) {
    modes[itemId] = "craft";
  }
  return modes;
}

function forcedModes(step: GuideStep, made: MadeForStep[], position: number): Record<string, PlanMode> {
  if (step.partsMade !== undefined) {
    return {};
  }
  return craftModes(itemsCraftedForSkill(step).filter(function isNotMade(itemId) {
    return !isMadeForStep(made, position, itemId);
  }));
}

function planWith(options: PlanOptions, steps: GuideStep[], canCraft: StepCraftCheck, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const overrides = steps.map(function forcedAt(step, position) {
    return forcedModes(step, progress.made, position);
  });
  const doneSteps = steps.map(function donePartOrStep(step, position) {
    return progress.doneParts[position] || step;
  });
  let planned = planBatches(steps, overrides, options, routes, progress, supply);
  for (let round = 0; round < MAX_RECIPE_DEPTH; round += 1) {
    const stepsChanged = buyInstead(planned.plans, steps, canCraft, overrides, supply);
    const donePartsChanged = buyInstead(planned.doneParts, doneSteps, canCraft, overrides, supply);
    const laterPartsChanged = buyInstead(planned.laterParts, steps, canCraft, overrides, supply);
    if (!stepsChanged && !donePartsChanged && !laterPartsChanged) {
      break;
    }
    planned = planBatches(steps, overrides, options, routes, progress, supply);
  }
  markUncraftable(planned.plans, steps, canCraft, options, supply);
  markUncraftable(planned.laterParts, steps, canCraft, options, supply);
  return planned;
}

interface AltParts {
  mailed: Map<string, number>;
  makers: Map<number, string>;
}

function addNeedsOfAlts(mailed: Map<string, number>, nodes: PlanNode[]): void {
  for (const node of nodes) {
    const key = holdingKey(node.itemId, node.stockOwner || "");
    const needed = mailed.get(key);
    if (needed !== undefined) {
      mailed.set(key, needed + node.quantity);
    }
  }
}

function altPartsIn(nodes: PlanNode[], crafterName: string): AltParts {
  const parts: AltParts = { mailed: new Map(), makers: new Map() };
  for (const node of nodes) {
    if (node.recipe === null || node.crafter === null || node.craftCount === 0) {
      continue;
    }
    if (node.stockOwner === null) {
      parts.makers.set(node.recipe.id, node.crafter);
    } else if (node.crafter === crafterName) {
      parts.mailed.set(holdingKey(node.itemId, node.stockOwner), 0);
    }
  }
  addNeedsOfAlts(parts.mailed, nodes);
  return parts;
}

function undoesAltPart(node: PlanNode, parts: AltParts): boolean {
  const maker = node.recipe !== null && node.craftCount > 0 && parts.makers.get(node.recipe.id);
  if (maker && maker !== node.crafter) {
    return true;
  }
  return node.stockOwner === null && node.taken.some(function isMailed(holding) {
    return parts.mailed.has(holdingKey(node.itemId, holding.character));
  });
}

function withOneMaker(options: PlanOptions, parts: AltParts): PlanOptions {
  function crafterOf(recipe: Recipe, consumer: string | null): string | null {
    return parts.makers.get(recipe.id) || options.crafters(recipe, consumer);
  }
  return Object.assign({}, options, { crafters: crafterOf, keptForAlts: parts.mailed });
}

export function planStepMaterials(steps: GuideStep[], canCraft: StepCraftCheck, options: PlanOptions, routes: StepRoutes, progress: StepProgress, supply: Supply): StepPlans {
  const planned = planWith(options, steps, canCraft, routes, progress, supply);
  const nodes = planned.plans.concat(planned.laterParts).flat().flatMap(function nodesOf(plan) {
    return collectNodes(plan.root, []);
  });
  const parts = altPartsIn(nodes, options.crafterName);
  if (!nodes.some(function isUndone(node) { return undoesAltPart(node, parts); })) {
    return planned;
  }
  return planWith(withOneMaker(options, parts), steps, canCraft, routes, progress, supply);
}
