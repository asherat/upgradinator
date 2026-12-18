import { MADE_EARLIER, collectNodes } from "./crafting-plan.ts";
import type { CrafterLookup, Plan, Recipe, Supply } from "./crafting-plan.ts";
import type { PrepTick, SavedGuide } from "./types.ts";
import type { MoneyBack } from "./money-back.ts";
import { anyRecipeById, givesAPointEveryCraft, recipeById, recipeLevels, skillUpChance, workingOvertimeBonus } from "./profession-recipes.ts";
import type { CraftCheck } from "./profession-recipes.ts";
import { isToolItem } from "./profession-tools.ts";
import type { GuideStep } from "./profession-guide.ts";
import { TICKED_PREP, planStepMaterials, stepCraftCheck } from "./profession-step-materials.ts";
import type { MadeForStep } from "./profession-step-materials.ts";

export interface CrafterContext {
  name: string;
  skill: number | null;
  trainedTo: number;
  knownRecipeIds: number[];
  canCraft: CraftCheck;
  crafterElsewhere: CrafterLookup;
  ignoredCharacters: string[];
  inventoryAt?: number;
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
  moneyBack: StepMoneyBack | null;
}

export interface PlannedSteps {
  steps: PlannedStep[];
  plans: Plan[][];
}

interface CraftedComponent {
  itemId: number;
  recipe: Recipe;
  count: number;
  givesSkill: boolean;
  ticked: boolean;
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

export function toggledPrepTicks(ticks: PrepTick[], tick: PrepTick): PrepTick[] {
  function isOtherTick(other: PrepTick): boolean {
    return other.step !== tick.step || other.itemId !== tick.itemId;
  }
  const others = ticks.filter(isOtherTick);
  if (others.length === ticks.length) {
    return ticks.concat([tick]);
  }
  return others;
}

function prepTicksOf(saved: SavedGuide, stepIndex: number): PrepTick[] {
  return (saved.donePrep || []).filter(function isForStep(tick) {
    return tick.step === stepIndex;
  });
}

function tickedComponents(saved: SavedGuide, stepIndex: number): CraftedComponent[] {
  const components: CraftedComponent[] = [];
  for (const tick of prepTicksOf(saved, stepIndex)) {
    const recipe = anyRecipeById(tick.recipeId);
    if (recipe !== null) {
      components.push({ itemId: tick.itemId, recipe: recipe, count: tick.count, givesSkill: recipe.profession === saved.guide.profession && !isToolItem(tick.itemId), ticked: true });
    }
  }
  return components;
}

function craftedComponents(plans: Plan[], profession: string): CraftedComponent[] {
  const components = new Map<number, CraftedComponent>();
  for (const plan of plans) {
    const isForATool = isToolItem(plan.entry.itemId);
    for (const node of collectNodes(plan.root, []).reverse()) {
      if (node.recipe !== null && node.craftCount > 0) {
        const component = components.get(node.itemId) || { itemId: node.itemId, recipe: node.recipe, count: 0, givesSkill: false, ticked: false };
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

function splitOffComponents(planned: PlannedStep, components: CraftedComponent[], chanceBonus: number, context: CrafterContext): void {
  let skill = planned.step.from;
  for (const component of components) {
    const reached = skillAfterSureComponent(component, skill, planned.step, chanceBonus);
    if (reached > skill) {
      planned.prep.push({ itemId: component.itemId, recipe: component.recipe, count: component.count, from: skill, to: reached, ticked: component.ticked, tick: prepTickOf(planned, component) });
      skill = reached;
      continue;
    }
    if (component.ticked || context.crafterElsewhere(component.recipe) === null) {
      planned.firstCrafts.push({ itemId: component.itemId, crafts: component.count, made: component.count * component.recipe.quantity, mayGivePoints: componentChance(component, skill, chanceBonus) > 0, ticked: component.ticked, tick: prepTickOf(planned, component) });
    }
  }
  planned.from = skill;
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

function noteKeptProducts(stepsPlanned: PlannedStep[], consumer: PlannedStep, plans: Plan[]): void {
  const kept = new Map<PlannedStep, Map<number, number>>();
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      for (const taken of node.taken) {
        if (taken.character === MADE_EARLIER && taken.place !== TICKED_PREP) {
          const producer = stepsPlanned[Number(taken.place)];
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

function unplannedStep(saved: SavedGuide, step: GuideStep, index: number, skill: number | null): PlannedStep {
  return {
    index: index,
    indexes: [index],
    step: step,
    from: step.from,
    done: isStepDone(saved, step, index, skill),
    prep: [],
    firstCrafts: [],
    parts: [{ kept: [], used: [], cooldowns: stepCooldowns(saved.guide.profession, step, []) }],
    plans: [],
    moneyBack: null
  };
}

export function planMaterials(saved: SavedGuide, context: CrafterContext, supply: Supply, steps: GuideStep[], made: MadeForStep[], finished: boolean[]): Plan[][] {
  const craftCheck = stepCraftCheck(saved.guide.profession, context.knownRecipeIds, context.canCraft, Boolean(saved.guide.usesCooldowns), unlearnedRecipesOf(saved), supply);
  const options = { crafterName: context.name, crafters: context.crafterElsewhere, restChoices: saved.materialChoices || {}, ignoredCharacters: context.ignoredCharacters };
  return planStepMaterials(steps, craftCheck, options, made, finished, supply);
}

export function planSteps(saved: SavedGuide, context: CrafterContext, supply: Supply): PlannedSteps {
  const profession = saved.guide.profession;
  const steps = saved.guide.steps.map(function stepOf(step, index) {
    return unplannedStep(saved, step, index, context.skill);
  });
  const finished = steps.map(function isFinished(entry) {
    return isShownBySave(saved, entry, context);
  });
  const plans = planMaterials(saved, context, supply, saved.guide.steps, madeForSteps(saved, finished, context.inventoryAt || 0), finished);
  const chanceBonus = workingOvertimeBonus(saved.guide.workingOvertimeRank);
  steps.forEach(function attach(entry, index) {
    if (entry.done) {
      return;
    }
    splitOffComponents(entry, tickedComponents(saved, entry.index).concat(craftedComponents(plans[index], profession)), chanceBonus, context);
    entry.parts[0].cooldowns = stepCooldowns(profession, entry.step, plans[index]);
    noteKeptProducts(steps, entry, plans[index]);
    entry.plans = plans[index];
  });
  return { steps: steps, plans: plans };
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

function addedCount(counts: CraftCount[], entry: CraftCount): CraftCount[] {
  const same = counts.findIndex(function isSameItem(other) {
    return other.itemId === entry.itemId;
  });
  if (same === -1) {
    return counts.concat([Object.assign({}, entry)]);
  }
  counts[same] = { itemId: entry.itemId, count: counts[same].count + entry.count };
  return counts;
}

function addedPart(total: StepPart, part: StepPart): StepPart {
  return {
    kept: part.kept.reduce(addedKept, total.kept),
    used: part.used.reduce(addedCount, total.used),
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

function mergedStep(planned: PlannedStep, next: PlannedStep): PlannedStep {
  const step = Object.assign({}, planned.step, { to: next.step.to, crafts: planned.step.crafts + next.step.crafts, cost: planned.step.cost + next.step.cost });
  return Object.assign({}, planned, { step: step, indexes: planned.indexes.concat(next.indexes), parts: planned.parts.concat(next.parts), plans: planned.plans.concat(next.plans), moneyBack: mergedMoneyBack(planned.moneyBack, next.moneyBack) });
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
