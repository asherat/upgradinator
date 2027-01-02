import { chosenSource, collectNodes, craftRecipeOf, isMadeByYourCrafter, recommendedSource, restTotal } from "./crafting-plan.ts";
import type { MaterialSource, Plan, PlanNode, Recipe, Supply } from "./crafting-plan.ts";
import { tickedPrepCount, wholeStepPlans } from "./profession-step-materials.ts";
import type { CrafterContext, PlannedStep } from "./profession-plan.ts";
import type { StepRoutes } from "./profession-step-materials.ts";

export interface MaterialNode {
  node: PlanNode;
  group: string;
  madeAbove: boolean;
  children: MaterialNode[];
}

export interface MaterialOption {
  source: MaterialSource;
  crafter: string | null;
  cost: number;
  chosen: boolean;
  recommended: boolean;
}

function summedTotal(first: number | null, second: number | null): number | null {
  if (first === null || second === null) {
    return null;
  }
  return first + second;
}

function combinedNode(first: PlanNode, second: PlanNode): PlanNode {
  return {
    itemId: first.itemId,
    quantity: first.quantity + second.quantity,
    available: first.available,
    mode: first.mode,
    taken: first.taken.concat(second.taken),
    ownUsed: first.ownUsed + second.ownUsed,
    buyQuantity: first.buyQuantity + second.buyQuantity,
    buyOffer: first.buyOffer || second.buyOffer,
    craftCount: first.craftCount + second.craftCount,
    recipe: first.recipe || second.recipe,
    children: combinedNodes(first.children.concat(second.children), []),
    cost: first.cost + second.cost,
    missingPrice: first.missingPrice || second.missingPrice,
    canCraft: first.canCraft || second.canCraft,
    vendorTotal: summedTotal(first.vendorTotal, second.vendorTotal),
    auctionTotal: summedTotal(first.auctionTotal, second.auctionTotal),
    craftTotal: summedTotal(first.craftTotal, second.craftTotal),
    restCraftTotal: summedTotal(first.restCraftTotal, second.restCraftTotal),
    crafter: first.crafter || second.crafter,
    recommended: first.recommended,
    stockOwner: first.stockOwner || second.stockOwner
  };
}

function isMadeAbove(node: PlanNode, madeAbove: number[]): boolean {
  return (node.craftCount > 0 || tickedPrepCount(node) > 0) && madeAbove.indexOf(node.itemId) !== -1;
}

function nodeGroup(node: PlanNode, madeAbove: number[]): string {
  if (isMadeAbove(node, madeAbove)) {
    return node.itemId + ":above";
  }
  return String(node.itemId);
}

function lastWithItem(nodes: PlanNode[], itemId: number): number {
  let last = -1;
  nodes.forEach(function checkItem(node, index) {
    if (node.itemId === itemId) {
      last = index;
    }
  });
  return last;
}

function combinedNodes(nodes: PlanNode[], madeAbove: number[]): PlanNode[] {
  const groups: string[] = [];
  const combined: PlanNode[] = [];
  for (const node of nodes) {
    const group = nodeGroup(node, madeAbove);
    const position = groups.indexOf(group);
    if (position === -1) {
      const after = lastWithItem(combined, node.itemId) + 1 || combined.length;
      groups.splice(after, 0, group);
      combined.splice(after, 0, node);
    } else {
      combined[position] = combinedNode(combined[position], node);
    }
  }
  return combined;
}

function materialNode(node: PlanNode, madeAbove: number[]): MaterialNode {
  const isAbove = isMadeAbove(node, madeAbove);
  const children: MaterialNode[] = [];
  if (!isAbove && node.craftCount > 0) {
    for (const child of node.children) {
      children.push(materialNode(child, []));
    }
  }
  return { node: node, group: nodeGroup(node, madeAbove), madeAbove: isAbove, children: children };
}

function materialNodes(nodes: PlanNode[], madeAbove: number[]): MaterialNode[] {
  return combinedNodes(nodes, madeAbove).map(function nodeOf(node) {
    return materialNode(node, madeAbove);
  });
}

function itemIdOf(part: { itemId: number }): number {
  return part.itemId;
}

function madeAboveItemIds(planned: PlannedStep): number[] {
  return planned.prep.map(itemIdOf).concat(planned.firstCrafts.map(itemIdOf));
}

function isForTheRecipe(plan: Plan): boolean {
  return !plan.entry.forSkill;
}

export function stepMaterials(planned: PlannedStep): MaterialNode[] {
  return materialNodes(planned.plans.filter(isForTheRecipe).map(function rootOf(plan) {
    return plan.root;
  }), madeAboveItemIds(planned));
}

function prepNodes(planned: PlannedStep, itemId: number): PlanNode[] {
  const children: PlanNode[] = [];
  for (const plan of planned.plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (node.itemId === itemId && isMadeByYourCrafter(node)) {
        children.push(...node.children);
      }
    }
  }
  return children;
}

export function prepMaterials(planned: PlannedStep, itemId: number): MaterialNode[] {
  return materialNodes(prepNodes(planned, itemId), []);
}

export function stagePrepMaterials(steps: PlannedStep[], itemId: number): MaterialNode[] {
  return materialNodes(steps.flatMap(function nodesOf(planned) {
    return prepNodes(planned, itemId);
  }), []);
}

export function craftedHere(node: PlanNode): number {
  return Math.min(madeBy(node), Math.max(0, node.quantity - node.ownUsed));
}

export function madeAboveCount(node: PlanNode): number {
  return craftedHere(node) + tickedPrepCount(node);
}

export function isCraftedInThisPlan(node: PlanNode, profession: string): boolean {
  return node.craftCount > 0 && node.recipe !== null && node.recipe.profession === profession;
}

interface SourceCandidate {
  source: MaterialSource;
  crafter: string | null;
  total: number;
}

function makerOf(node: PlanNode, recipe: Recipe, context: CrafterContext): string | null {
  if (node.craftCount > 0) {
    return node.crafter;
  }
  return context.crafterElsewhere(recipe, node.stockOwner);
}

function sourceCandidates(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): SourceCandidate[] {
  const candidates: SourceCandidate[] = [];
  if (node.vendorTotal !== null) {
    candidates.push({ source: "vendor", crafter: null, total: node.vendorTotal });
  } else if (node.auctionTotal !== null) {
    candidates.push({ source: "ah", crafter: null, total: node.auctionTotal });
  }
  const recipe = craftRecipeOf(node, supply);
  if (recipe !== null && recipe.profession !== profession && node.craftTotal !== null && node.canCraft && context.canCraft(recipe)) {
    candidates.push({ source: "craft", crafter: makerOf(node, recipe, context), total: node.craftTotal });
  }
  return candidates;
}

function cheapestCandidate(candidates: SourceCandidate[]): MaterialSource {
  let cheapest = candidates[0];
  for (const candidate of candidates) {
    if (candidate.total < cheapest.total) {
      cheapest = candidate;
    }
  }
  return cheapest.source;
}

function stepNodes(planned: PlannedStep): PlanNode[] {
  const nodes: PlanNode[] = [];
  for (const plan of wholeStepPlans(planned)) {
    collectNodes(plan.root, nodes);
  }
  return nodes;
}

export function isOpenStep(planned: PlannedStep): boolean {
  return !planned.done;
}

function routeOf(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): MaterialSource | null {
  if (materialOptions(node, context, profession, supply).length < 2) {
    return null;
  }
  return chosenSource(node);
}

function isChosenOption(option: MaterialOption): boolean {
  return option.chosen;
}

function isRecommendedOption(option: MaterialOption): boolean {
  return option.recommended;
}

interface CheaperOption {
  source: MaterialSource;
  saving: number;
}

function cheaperOption(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): CheaperOption | null {
  const options = materialOptions(node, context, profession, supply);
  const current = options.find(isChosenOption);
  const best = options.find(isRecommendedOption);
  if (current === undefined || best === undefined || best.cost >= current.cost) {
    return null;
  }
  return { source: best.source, saving: current.cost - best.cost };
}

function recommendedOf(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): MaterialSource | null {
  const best = materialOptions(node, context, profession, supply).find(isRecommendedOption);
  if (best === undefined) {
    return null;
  }
  return best.source;
}

function isCraftedNode(node: PlanNode): boolean {
  return node.craftCount > 0;
}

type NodeRoute = (node: PlanNode, planned: PlannedStep) => MaterialSource | null;

function agreedRoute(planned: PlannedStep, routeOfNode: NodeRoute): Record<string, MaterialSource> {
  const route: Record<string, MaterialSource> = {};
  const mixed: number[] = [];
  for (const node of stepNodes(planned)) {
    const source = routeOfNode(node, planned);
    if (source === null) {
      continue;
    }
    if (route[node.itemId] !== undefined && route[node.itemId] !== source) {
      mixed.push(node.itemId);
    }
    route[node.itemId] = source;
  }
  for (const itemId of mixed) {
    delete route[itemId];
  }
  return route;
}

function addStepRoute(routes: StepRoutes, step: string, route: Record<string, MaterialSource>): void {
  if (Object.keys(route).length > 0) {
    routes[step] = Object.assign({}, routes[step] || {}, route);
  }
}

function routesOfOpenSteps(steps: PlannedStep[], routeOfNode: NodeRoute): StepRoutes {
  const routes: StepRoutes = {};
  for (const planned of steps.filter(isOpenStep)) {
    addStepRoute(routes, String(planned.index), agreedRoute(planned, routeOfNode));
  }
  return routes;
}

export function mergedRoutes(all: StepRoutes[]): StepRoutes {
  const merged: StepRoutes = {};
  for (const routes of all) {
    for (const step of Object.keys(routes)) {
      addStepRoute(merged, step, routes[step]);
    }
  }
  return merged;
}

export function routeCount(routes: StepRoutes): number {
  let count = 0;
  for (const route of Object.values(routes)) {
    count += Object.keys(route).length;
  }
  return count;
}

export function stepRoutesOf(steps: PlannedStep[], context: CrafterContext, profession: string, supply: Supply): StepRoutes {
  return routesOfOpenSteps(steps, function chosenRoute(node) {
    return routeOf(node, context, profession, supply);
  });
}

export function boughtReadyMadeOf(steps: PlannedStep[], supply: Supply): number[] {
  const nodes = steps.flatMap(stepNodes);
  const crafted = new Set(nodes.filter(isCraftedNode).map(itemIdOf));
  return Array.from(new Set(nodes.filter(function isBoughtReadyMade(node) {
    return node.buyQuantity > 0 && !crafted.has(node.itemId) && craftRecipeOf(node, supply) !== null;
  }).map(itemIdOf)));
}

export interface CheaperRoutes {
  estimate: number;
  choices: StepRoutes;
}

export function cheaperRoutes(steps: PlannedStep[], context: CrafterContext, profession: string, supply: Supply, picks: Record<string, MaterialSource>): CheaperRoutes {
  let estimate = 0;
  const choices = routesOfOpenSteps(steps, function cheaperRoute(node) {
    if (picks[node.itemId] !== undefined) {
      return null;
    }
    const cheaper = cheaperOption(node, context, profession, supply);
    if (cheaper === null) {
      return null;
    }
    estimate += cheaper.saving;
    return cheaper.source;
  });
  return { estimate: estimate, choices: choices };
}

export function agreeingRoutes(steps: PlannedStep[], choices: StepRoutes, context: CrafterContext, profession: string, supply: Supply): StepRoutes {
  const recommended = routesOfOpenSteps(steps, function recommendedRoute(node, planned) {
    if ((choices[planned.index] || {})[node.itemId] === undefined) {
      return null;
    }
    return recommendedOf(node, context, profession, supply);
  });
  const kept: StepRoutes = {};
  for (const step of Object.keys(choices)) {
    const route: Record<string, MaterialSource> = {};
    for (const itemId of Object.keys(choices[step])) {
      if ((recommended[step] || {})[itemId] === choices[step][itemId]) {
        route[itemId] = choices[step][itemId];
      }
    }
    addStepRoute(kept, step, route);
  }
  return kept;
}

export function materialOptions(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): MaterialOption[] {
  const remaining = node.quantity - node.ownUsed;
  const candidates = sourceCandidates(node, context, profession, supply);
  if (remaining <= 0 || candidates.length === 0 || isCraftedInThisPlan(node, profession)) {
    return [];
  }
  let recommended = recommendedSource(node);
  if (!candidates.some(function offersRecommended(candidate) { return candidate.source === recommended; })) {
    recommended = cheapestCandidate(candidates);
  }
  const chosen = chosenSource(node);
  return candidates.map(function optionOf(candidate): MaterialOption {
    return { source: candidate.source, crafter: candidate.crafter, cost: restTotal(node, candidate.source) as number, chosen: candidate.source === chosen, recommended: candidate.source === recommended };
  });
}

export function madeBy(node: PlanNode): number {
  if (node.recipe === null) {
    return node.craftCount;
  }
  return node.craftCount * node.recipe.quantity;
}
