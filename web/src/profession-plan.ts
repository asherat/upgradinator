import { MADE_EARLIER, buyOffer, cheapestRecipeFor, collectNodes, isMadeByYourCrafter } from "./crafting-plan.ts";
import type { CrafterLookup, Holding, MaterialSource, Plan, Recipe, Supply } from "./crafting-plan.ts";
import type { PrepTick, SavedGuide } from "./types.ts";
import { heldValueOf } from "./money-back.ts";
import type { MoneyBack } from "./money-back.ts";
import { hasPrices } from "./prices.ts";
import { anyRecipeById, givesAPointEveryCraft, recipeById, recipeLevels, skillRankAt, skillUpChance, workingOvertimeBonus } from "./profession-recipes.ts";
import type { CraftCheck, RecipeLevels } from "./profession-recipes.ts";
import { isToolItem, toolsFirst } from "./profession-tools.ts";
import type { GuideStep } from "./profession-guide.ts";
import { WHOLE_TOLERANCE } from "./profession-bundles.ts";
import { TICKED_PREP, itemsCraftedForSkill, planStepMaterials, stepCraftCheck, wholeStep, wholeStepPlans } from "./profession-step-materials.ts";
import { firstBatch } from "./profession-batches.ts";
import type { MadeForStep, StepPlans, StepProgress, StepRoutes } from "./profession-step-materials.ts";
import { altsWithSmallMails, craftingAlts } from "./profession-tallies.ts";


export interface CrafterContext {
  name: string;
  skill: number | null;
  trainedTo: number;
  knownRecipeIds: number[];
  canCraft: CraftCheck;
  crafterElsewhere: CrafterLookup;
  ignoredCharacters: string[];
  inventoryAt?: number;
  mailboxAt?: number;
}

export interface PrepPart {
  itemId: number;
  recipe: Recipe;
  count: number;
  from: number;
  to: number;
  ticked: boolean;
  tick: PrepTick;
}

export interface CraftRun {
  itemId: number;
  crafts: number;
  made: number;
  mayGivePoints: boolean;
  ticked: boolean;
  tick: PrepTick;
}

export interface CraftCount {
  itemId: number;
  count: number;
}

export interface KeptFor {
  step: GuideStep;
  count: number;
  spareItemId: number | null;
}

export interface Cooldowns {
  crafts: number;
  waiting: number;
  longest: number;
}

export interface StepPart {
  kept: KeptFor[];
  used: CraftCount[];
  cooldowns: Cooldowns;
}

export interface StepMoneyBack {
  count: number;
  total: number;
  back: MoneyBack;
}

export interface PlannedStep {
  index: number;
  indexes: number[];
  step: GuideStep;
  from: number;
  done: boolean;
  prep: PrepPart[];
  firstCrafts: CraftRun[];
  parts: StepPart[];
  plans: Plan[];
  firstBatch: number | null;
  laterPlans: Plan[];
  moneyBack: StepMoneyBack | null;
}

export interface MailedPlans extends StepPlans {
  leftOut: string[];
}

export interface PlannedSteps extends MailedPlans {
  steps: PlannedStep[];
}

interface CraftedComponent {
  itemId: number;
  recipe: Recipe;
  count: number;
  givesSkill: boolean;
  ticked: boolean;
  madeBeforeSave: boolean;
}

function isStepDone(saved: SavedGuide, step: GuideStep, index: number, skill: number | null): boolean {
  if (saved.doneSteps.indexOf(index) !== -1) {
    return true;
  }
  return skill !== null && skill >= step.to;
}

export function skippedRecipesOf(saved: SavedGuide | null): number[] {
  if (saved === null || !saved.guide.skippedRecipeIds) {
    return [];
  }
  return saved.guide.skippedRecipeIds;
}

function unlearnedRecipesOf(saved: SavedGuide): number[] {
  return skippedRecipesOf(saved).concat(saved.guide.leftOutRecipeIds || []);
}

function isSamePrep(tick: PrepTick, other: PrepTick): boolean {
  return other.step === tick.step && other.itemId === tick.itemId;
}

export function toggledPrepTickList(ticks: PrepTick[], list: PrepTick[]): PrepTick[] {
  function isTicked(tick: PrepTick): boolean {
    return ticks.some(function matches(other) { return isSamePrep(tick, other); });
  }
  function isInList(tick: PrepTick): boolean {
    return list.some(function matches(other) { return isSamePrep(tick, other); });
  }
  if (list.every(isTicked)) {
    return ticks.filter(function isOther(tick) { return !isInList(tick); });
  }
  return ticks.concat(list.filter(function isNew(tick) { return !isTicked(tick); }));
}

function prepTicksOf(saved: SavedGuide, stepIndex: number): PrepTick[] {
  return (saved.donePrep || []).filter(function isForStep(tick) {
    return tick.step === stepIndex;
  });
}

function tickedComponents(saved: SavedGuide, stepIndex: number, madeAfter: number): CraftedComponent[] {
  const components: CraftedComponent[] = [];
  for (const tick of prepTicksOf(saved, stepIndex)) {
    const recipe = anyRecipeById(tick.recipeId);
    if (recipe !== null) {
      components.push({ itemId: tick.itemId, recipe: recipe, count: tick.count, givesSkill: recipe.profession === saved.guide.profession && !isToolItem(tick.itemId), ticked: true, madeBeforeSave: !isAfterInventory(tick.at, madeAfter) });
    }
  }
  return components;
}

function plannedItemId(plan: Plan): number {
  return plan.entry.itemId;
}

function craftedComponents(plans: Plan[], profession: string): CraftedComponent[] {
  const components = new Map<number, CraftedComponent>();
  for (const plan of toolsFirst(plans, plannedItemId)) {
    const isForATool = isToolItem(plan.entry.itemId);
    for (const node of collectNodes(plan.root, []).reverse()) {
      if (node.recipe !== null && isMadeByYourCrafter(node)) {
        const component = components.get(node.itemId) || { itemId: node.itemId, recipe: node.recipe, count: 0, givesSkill: false, ticked: false, madeBeforeSave: false };
        component.count += node.craftCount;
        component.givesSkill = component.givesSkill || (node.recipe.profession === profession && !isForATool);
        components.set(node.itemId, component);
      }
    }
  }
  return Array.from(components.values());
}

function isAfterInventory(tickedAt: number | undefined, inventoryAt: number): boolean {
  if (inventoryAt <= 0) {
    return true;
  }
  return tickedAt !== undefined && tickedAt > inventoryAt;
}

function madeCount(tick: PrepTick, inventoryAt: number): number {
  const recipe = anyRecipeById(tick.recipeId);
  if (recipe === null || !isAfterInventory(tick.at, inventoryAt)) {
    return 0;
  }
  return tick.count * recipe.quantity;
}

function madeForSteps(saved: SavedGuide, finished: boolean[], inventoryAt: number): MadeForStep[] {
  const made: MadeForStep[] = [];
  finished.forEach(function ticksOf(isFinished, position) {
    if (isFinished) {
      return;
    }
    for (const tick of prepTicksOf(saved, position)) {
      made.push({ position: position, itemId: tick.itemId, count: madeCount(tick, inventoryAt) });
    }
  });
  return made;
}

function isTickedSinceInventory(saved: SavedGuide, planned: PlannedStep, context: CrafterContext): boolean {
  const reached = context.skill !== null && context.skill >= planned.step.to;
  return planned.done && !reached && saved.doneSteps.indexOf(planned.index) !== -1 && isAfterInventory((saved.doneStepsAt || {})[String(planned.index)], context.inventoryAt || 0);
}

function isShownBySave(saved: SavedGuide, planned: PlannedStep, context: CrafterContext): boolean {
  return planned.done && !isTickedSinceInventory(saved, planned, context);
}

function componentChance(component: CraftedComponent, skill: number, chanceBonus: number): number {
  const levels = recipeLevels(component.recipe.id);
  if (!component.givesSkill || levels === null) {
    return 0;
  }
  return skillUpChance(levels, skill, chanceBonus);
}

function skillAfterSureComponent(component: CraftedComponent, from: number, step: GuideStep, chanceBonus: number): number {
  const levels = recipeLevels(component.recipe.id);
  const reached = Math.min(step.to - 1, from + component.count);
  if (!component.givesSkill || levels === null || !givesAPointEveryCraft(levels, from, reached, chanceBonus)) {
    return from;
  }
  return reached;
}

function prepTickOf(planned: PlannedStep, component: CraftedComponent): PrepTick {
  return { step: planned.index, itemId: component.itemId, recipeId: component.recipe.id, count: component.count };
}

function splitOffComponents(planned: PlannedStep, components: CraftedComponent[], chanceBonus: number): void {
  let skill = planned.step.from;
  for (const component of components) {
    if (component.madeBeforeSave) {
      planned.firstCrafts.push({ itemId: component.itemId, crafts: component.count, made: component.count * component.recipe.quantity, mayGivePoints: false, ticked: true, tick: prepTickOf(planned, component) });
      continue;
    }
    const reached = skillAfterSureComponent(component, skill, planned.step, chanceBonus);
    if (reached > skill) {
      planned.prep.push({ itemId: component.itemId, recipe: component.recipe, count: component.count, from: skill, to: reached, ticked: component.ticked, tick: prepTickOf(planned, component) });
      skill = reached;
      continue;
    }
    planned.firstCrafts.push({ itemId: component.itemId, crafts: component.count, made: component.count * component.recipe.quantity, mayGivePoints: componentChance(component, skill, chanceBonus) > 0, ticked: component.ticked, tick: prepTickOf(planned, component) });
  }
  planned.from = skill;
}

function prepTicksCountedAfter(saved: SavedGuide, planned: PlannedStep, context: CrafterContext): number {
  if (planned.step.from === saved.guide.steps[planned.index].from) {
    return 0;
  }
  return context.inventoryAt || 0;
}

function stepCooldowns(profession: string, step: GuideStep, plans: Plan[]): Cooldowns {
  const cooldowns: Cooldowns = { crafts: 0, waiting: 0, longest: 0 };
  const recipe = recipeById(profession, step.recipeId);
  if (recipe !== null && recipe.cooldown) {
    cooldowns.crafts += step.crafts;
    cooldowns.waiting += recipe.cooldown * step.crafts;
    cooldowns.longest = recipe.cooldown;
  }
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (node.recipe !== null && node.recipe.cooldown && node.craftCount > 0) {
        cooldowns.crafts += node.craftCount;
        cooldowns.waiting += node.recipe.cooldown * node.craftCount;
        cooldowns.longest = Math.max(cooldowns.longest, node.recipe.cooldown);
      }
    }
  }
  return cooldowns;
}

function addCount(counts: CraftCount[], itemId: number, count: number): void {
  for (const entry of counts) {
    if (entry.itemId === itemId) {
      entry.count += count;
      return;
    }
  }
  counts.push({ itemId: itemId, count: count });
}

function spareItemOf(producer: PlannedStep, itemId: number): number | null {
  if (producer.step.itemId === itemId) {
    return null;
  }
  return itemId;
}

function producerOf(stepsPlanned: PlannedStep[], finished: boolean[], taken: Holding): PlannedStep | null {
  if (taken.character === MADE_EARLIER && taken.place !== TICKED_PREP) {
    return stepsPlanned[Number(taken.place)];
  }
  if (taken.madeInStep !== undefined && !finished[taken.madeInStep]) {
    return stepsPlanned[taken.madeInStep];
  }
  return null;
}

function noteKeptProducts(stepsPlanned: PlannedStep[], finished: boolean[], consumer: PlannedStep, plans: Plan[]): void {
  const kept = new Map<PlannedStep, Map<number, number>>();
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      for (const taken of node.taken) {
        const producer = producerOf(stepsPlanned, finished, taken);
        if (producer !== null) {
          addCount(consumer.parts[0].used, node.itemId, taken.count);
          const counts = kept.get(producer) || new Map<number, number>();
          counts.set(node.itemId, (counts.get(node.itemId) || 0) + taken.count);
          kept.set(producer, counts);
        }
      }
    }
  }
  kept.forEach(function noteOn(counts, producer) {
    counts.forEach(function noteItem(count, itemId) {
      producer.parts[0].kept.push({ step: consumer.step, count: count, spareItemId: spareItemOf(producer, itemId) });
    });
  });
}

function craftsForPoint(levels: RecipeLevels | null, skill: number, chanceBonus: number): number {
  if (levels === null) {
    return 1;
  }
  const chance = skillUpChance(levels, skill, chanceBonus);
  if (chance <= 0) {
    return 1;
  }
  return 1 / chance;
}

function expectedCrafts(recipeId: number, from: number, to: number, chanceBonus: number): number {
  const levels = recipeLevels(recipeId);
  let crafts = 0;
  for (let skill = from; skill < to; skill += 1) {
    crafts += craftsForPoint(levels, skill, chanceBonus);
  }
  return crafts;
}

function partsGivePoints(step: GuideStep, chanceBonus: number): boolean {
  return itemsCraftedForSkill(step).length > 0 || step.crafts < Math.floor(expectedCrafts(step.recipeId, step.from, step.to, chanceBonus) + WHOLE_TOLERANCE);
}

export function isTickCounted(ticked: string[], times: Record<string, number> | undefined, key: string, savedAt: number): boolean {
  if (ticked.indexOf(key) === -1) {
    return false;
  }
  const tickedAt = (times || {})[key];
  return tickedAt === undefined || isAfterInventory(tickedAt, savedAt);
}

export function isBoughtTick(saved: SavedGuide, key: string, savedAt: number): boolean {
  return isTickCounted(saved.boughtMaterials, saved.boughtAt, key, savedAt);
}

export function boughtKeyOf(rankName: string, itemId: number): string {
  return rankName + ":" + itemId;
}

function buysSeenAt(itemId: number, context: CrafterContext, supply: Supply): number {
  const offer = buyOffer(itemId, supply);
  if (offer !== null && offer.where === "vendor") {
    return context.inventoryAt || 0;
  }
  return context.mailboxAt || 0;
}

function wasBoughtBefore(saved: SavedGuide, key: string, savedAt: number): boolean {
  return saved.boughtMaterials.some(function isItsOldTick(ticked) {
    return (ticked === key || ticked.indexOf(key + ":") === 0) && !isBoughtTick(saved, ticked, savedAt);
  });
}

function withoutBoughtKept(saved: SavedGuide, step: GuideStep, context: CrafterContext, supply: Supply): GuideStep {
  const kept = step.keptToSell || [];
  const rankName = skillRankAt(step.from).name;
  const stillKept = kept.filter(function isNotBought(itemId) {
    return !wasBoughtBefore(saved, boughtKeyOf(rankName, itemId), buysSeenAt(itemId, context, supply));
  });
  if (stillKept.length === kept.length) {
    return step;
  }
  return Object.assign({}, step, { keptToSell: stillKept });
}

function partsMadeBy(step: GuideStep, skill: number, chanceBonus: number, supply: Supply): [number, number][] {
  const made: [number, number][] = [];
  for (const itemId of itemsCraftedForSkill(step)) {
    const recipe = cheapestRecipeFor(itemId, supply);
    if (recipe !== null) {
      made.push([itemId, Math.ceil(expectedCrafts(recipe.id, step.from, skill, chanceBonus) - WHOLE_TOLERANCE) * recipe.quantity]);
    }
  }
  return made;
}

export function partLeft(step: GuideStep, skill: number | null, chanceBonus: number, supply: Supply): GuideStep {
  if (skill === null || skill <= step.from || skill >= step.to) {
    return step;
  }
  let wholeCrafts = expectedCrafts(step.recipeId, step.from, step.to, chanceBonus);
  if (partsGivePoints(step, chanceBonus)) {
    wholeCrafts = step.crafts;
  }
  const share = Math.min(1, expectedCrafts(step.recipeId, skill, step.to, chanceBonus) / wholeCrafts);
  const crafts = Math.min(step.crafts, Math.max(1, Math.ceil(step.crafts * share - WHOLE_TOLERANCE)));
  return Object.assign({}, step, { from: skill, crafts: crafts, cost: step.cost * share, partsMade: partsMadeBy(step, skill, chanceBonus, supply) });
}

function partDone(step: GuideStep, left: GuideStep): GuideStep | null {
  if (left === step) {
    return null;
  }
  return Object.assign({}, step, { to: left.from, crafts: step.crafts - left.crafts, cost: step.cost - left.cost, tools: [], extraCrafts: [] });
}

function batchPart(step: GuideStep, crafts: number): GuideStep {
  return Object.assign({}, step, { crafts: crafts, cost: step.cost * crafts / step.crafts });
}

function laterBatchPart(step: GuideStep, first: number): GuideStep {
  return Object.assign(batchPart(step, step.crafts - first), { tools: [], extraCrafts: [] });
}

function firstBatchOf(planned: PlannedStep, step: GuideStep, chanceBonus: number): number | null {
  if (planned.done || planned.step.from !== step.from || partsGivePoints(step, chanceBonus)) {
    return null;
  }
  return firstBatch(step, chanceBonus);
}

function firstBatchIfLater(first: number | null, laterPlans: Plan[]): number | null {
  if (laterPlans.length === 0) {
    return null;
  }
  return first;
}

function unplannedStep(saved: SavedGuide, step: GuideStep, index: number, skill: number | null, stepLeft: GuideStep): PlannedStep {
  const done = isStepDone(saved, step, index, skill);
  let left = step;
  if (!done) {
    left = Object.assign({}, stepLeft, { cost: step.cost });
  }
  return {
    index: index,
    indexes: [index],
    step: left,
    from: left.from,
    done: done,
    prep: [],
    firstCrafts: [],
    parts: [{ kept: [], used: [], cooldowns: stepCooldowns(saved.guide.profession, left, []) }],
    plans: [],
    firstBatch: null,
    laterPlans: [],
    moneyBack: null
  };
}

function openPlans(planned: StepPlans, progress: StepProgress): Plan[] {
  const plans: Plan[] = [];
  planned.plans.forEach(function addOpen(stepPlans, index) {
    if (progress.finished[index] !== true) {
      plans.push(...stepPlans, ...(planned.laterParts[index] || []));
    }
  });
  return plans;
}

function openStepsCost(steps: GuideStep[], progress: StepProgress): number {
  let total = 0;
  steps.forEach(function addOpen(step, index) {
    if (progress.finished[index] !== true) {
      total += wholeStep(step, progress.laterParts[index]).cost;
    }
  });
  return total;
}

function routesToFollow(saved: SavedGuide, supply: Supply): StepRoutes {
  const routes = saved.stepRoutes || {};
  if (hasPrices(supply.tsm)) {
    return routes;
  }
  const bought: Record<string, MaterialSource> = {};
  for (const itemId of saved.boughtReadyMade || []) {
    bought[itemId] = "ah";
  }
  const followed: StepRoutes = {};
  for (const index of saved.guide.steps.keys()) {
    followed[index] = Object.assign({}, bought, routes[index]);
  }
  return followed;
}

export function planMaterials(saved: SavedGuide, context: CrafterContext, supply: Supply, steps: GuideStep[], routes: StepRoutes, progress: StepProgress): MailedPlans {
  const craftCheck = stepCraftCheck(saved.guide.profession, context.knownRecipeIds, saved.guide.lessons, context.canCraft, unlearnedRecipesOf(saved), supply);
  function stockValue(itemId: number): number {
    return heldValueOf(itemId, supply);
  }
  function plannedWithout(leftOut: string[]): StepPlans {
    const options = { crafterName: context.name, crafters: context.crafterElsewhere, restChoices: Object.assign({}, saved.materialChoices || {}), ignoredCharacters: context.ignoredCharacters.concat(leftOut), stockValue: stockValue };
    return planStepMaterials(steps, craftCheck, options, routes, progress, supply);
  }
  const needed = new Set<string>();
  function isNotNeeded(name: string): boolean {
    return !needed.has(name);
  }
  let leftOut: string[] = [];
  let planned = plannedWithout(leftOut);
  for (let round = 0; round < supply.stock.length; round += 1) {
    const small = altsWithSmallMails(openPlans(planned, progress), context.name, openStepsCost(steps, progress), supply).filter(isNotNeeded);
    if (small.length === 0) {
      break;
    }
    leftOut = leftOut.concat(small);
    planned = plannedWithout(leftOut);
    for (const name of craftingAlts(openPlans(planned, progress), context.name)) {
      needed.add(name);
    }
    if (!leftOut.every(isNotNeeded)) {
      leftOut = leftOut.filter(isNotNeeded);
      planned = plannedWithout(leftOut);
    }
  }
  return Object.assign({}, planned, { leftOut: leftOut });
}

export function planSteps(saved: SavedGuide, context: CrafterContext, supply: Supply): PlannedSteps {
  const profession = saved.guide.profession;
  const chanceBonus = workingOvertimeBonus(saved.guide.workingOvertimeRank);
  const lefts = saved.guide.steps.map(function leftOf(step) {
    return partLeft(step, context.skill, chanceBonus, supply);
  });
  const steps = saved.guide.steps.map(function stepOf(step, index) {
    return unplannedStep(saved, step, index, context.skill, lefts[index]);
  });
  const batches = steps.map(function batchOf(entry, index) {
    return firstBatchOf(entry, saved.guide.steps[index], chanceBonus);
  });
  const finished = steps.map(function isFinished(entry) {
    return isShownBySave(saved, entry, context);
  });
  const planning = saved.guide.steps.map(function planningStep(step, index) {
    if (finished[index]) {
      return step;
    }
    return lefts[index];
  });
  const doneParts = saved.guide.steps.map(function donePartOf(step, index) {
    return partDone(step, planning[index]);
  });
  const laterParts = batches.map(function laterPartOf(first, index) {
    if (first === null) {
      return null;
    }
    return withoutBoughtKept(saved, laterBatchPart(planning[index], first), context, supply);
  });
  const batched = planning.map(function firstPartOf(step, index) {
    const first = batches[index];
    if (first === null) {
      return withoutBoughtKept(saved, step, context, supply);
    }
    return withoutBoughtKept(saved, batchPart(step, first), context, supply);
  });
  const planned = planMaterials(saved, context, supply, batched, routesToFollow(saved, supply), { made: madeForSteps(saved, finished, context.inventoryAt || 0), finished: finished, doneParts: doneParts, laterParts: laterParts });
  steps.forEach(function attach(entry, index) {
    if (entry.done) {
      return;
    }
    const plans = planned.plans[index];
    splitOffComponents(entry, tickedComponents(saved, entry.index, prepTicksCountedAfter(saved, entry, context)).concat(craftedComponents(plans, profession)), chanceBonus);
    entry.plans = plans;
    entry.laterPlans = planned.laterParts[index];
    entry.parts[0].cooldowns = stepCooldowns(profession, entry.step, wholeStepPlans(entry));
    noteKeptProducts(steps, finished, entry, wholeStepPlans(entry));
    entry.firstBatch = firstBatchIfLater(batches[index], entry.laterPlans);
  });
  return Object.assign({}, planned, { steps: steps });
}

function keptKey(entry: KeptFor): string {
  return [entry.step.recipeId, entry.step.from, entry.step.to, entry.spareItemId].join(":");
}

function addedKept(kept: KeptFor[], entry: KeptFor): KeptFor[] {
  const same = kept.findIndex(function isSameTarget(other) {
    return keptKey(other) === keptKey(entry);
  });
  if (same === -1) {
    return kept.concat([Object.assign({}, entry)]);
  }
  kept[same] = Object.assign({}, kept[same], { count: kept[same].count + entry.count });
  return kept;
}

function withCounts(total: CraftCount[], added: CraftCount[]): CraftCount[] {
  for (const entry of added) {
    addCount(total, entry.itemId, entry.count);
  }
  return total;
}

function addedPart(total: StepPart, part: StepPart): StepPart {
  return {
    kept: part.kept.reduce(addedKept, total.kept),
    used: withCounts(total.used, part.used),
    cooldowns: { crafts: total.cooldowns.crafts + part.cooldowns.crafts, waiting: total.cooldowns.waiting + part.cooldowns.waiting, longest: Math.max(total.cooldowns.longest, part.cooldowns.longest) }
  };
}

export function combinedPart(parts: StepPart[]): StepPart {
  return parts.reduce(addedPart, { kept: [], used: [], cooldowns: { crafts: 0, waiting: 0, longest: 0 } });
}

function continuesSameCraft(planned: PlannedStep, next: PlannedStep): boolean {
  return planned.step.recipeId === next.step.recipeId && planned.done === next.done && next.prep.length === 0 && next.firstCrafts.length === 0;
}

function mergedMoneyBack(first: StepMoneyBack | null, second: StepMoneyBack | null): StepMoneyBack | null {
  if (first === null) {
    return second;
  }
  if (second === null) {
    return first;
  }
  return { count: first.count + second.count, total: first.total + second.total, back: first.back };
}

function batchOrCrafts(planned: PlannedStep): number {
  if (planned.firstBatch === null) {
    return planned.step.crafts;
  }
  return planned.firstBatch;
}

function mergedFirstBatch(planned: PlannedStep, next: PlannedStep): number | null {
  if (planned.firstBatch === null && next.firstBatch === null) {
    return null;
  }
  return batchOrCrafts(planned) + batchOrCrafts(next);
}

function mergedStep(planned: PlannedStep, next: PlannedStep): PlannedStep {
  const step = Object.assign({}, planned.step, { to: next.step.to, crafts: planned.step.crafts + next.step.crafts, cost: planned.step.cost + next.step.cost });
  return Object.assign({}, planned, { step: step, indexes: planned.indexes.concat(next.indexes), parts: planned.parts.concat(next.parts), plans: planned.plans.concat(next.plans), firstBatch: mergedFirstBatch(planned, next), laterPlans: planned.laterPlans.concat(next.laterPlans), moneyBack: mergedMoneyBack(planned.moneyBack, next.moneyBack) });
}

export function mergeSameCraftSteps(steps: PlannedStep[]): PlannedStep[] {
  const merged: PlannedStep[] = [];
  for (const planned of steps) {
    const last = merged[merged.length - 1];
    if (last !== undefined && continuesSameCraft(last, planned)) {
      merged[merged.length - 1] = mergedStep(last, planned);
    } else {
      merged.push(planned);
    }
  }
  return merged;
}
