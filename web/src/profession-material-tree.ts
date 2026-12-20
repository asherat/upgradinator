import { cheapestRecipeFor, collectNodes, recommendedSource } from "./crafting-plan.ts";
import type { MaterialSource, Plan, PlanNode, Supply } from "./crafting-plan.ts";
import { tickedPrepCount } from "./profession-step-materials.ts";
import type { CrafterContext, PlannedStep } from "./profession-plan.ts";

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
      if (node.itemId === itemId && node.craftCount > 0) {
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

function chosenSource(node: PlanNode): MaterialSource | null {
  if (node.craftCount > 0) {
    return "craft";
  }
  if (node.buyQuantity > 0 && node.buyOffer !== null && node.buyOffer.where === "vendor") {
    return "vendor";
  }
  if (node.buyQuantity > 0) {
    return "ah";
  }
  return null;
}

interface SourceCandidate {
  source: MaterialSource;
  crafter: string | null;
  total: number;
}

function sourceCandidates(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): SourceCandidate[] {
  const candidates: SourceCandidate[] = [];
  if (node.vendorTotal !== null) {
    candidates.push({ source: "vendor", crafter: null, total: node.vendorTotal });
  } else if (node.auctionTotal !== null) {
    candidates.push({ source: "ah", crafter: null, total: node.auctionTotal });
  }
  const recipe = node.recipe || cheapestRecipeFor(node.itemId, supply);
  if (recipe !== null && recipe.profession !== profession && node.craftTotal !== null && context.canCraft(recipe)) {
    candidates.push({ source: "craft", crafter: context.crafterElsewhere(recipe), total: node.craftTotal });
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

function openStepNodes(steps: PlannedStep[]): PlanNode[] {
  const nodes: PlanNode[] = [];
  for (const planned of steps) {
    if (planned.done) {
      continue;
    }
    for (const plan of planned.plans) {
      collectNodes(plan.root, nodes);
    }
  }
  return nodes;
}

function routeOf(node: PlanNode, context: CrafterContext, profession: string, supply: Supply): MaterialSource | null {
  if (materialOptions(node, context, profession, supply).length < 2) {
    return null;
  }
  return chosenSource(node);
}

export interface CheaperRoutes {
  saving: number;
  choices: Record<string, MaterialSource>;
}

function isChosenOption(option: MaterialOption): boolean {
  return option.chosen;
}

function isRecommendedOption(option: MaterialOption): boolean {
  return option.recommended;
}

function addCheaperRoute(found: CheaperRoutes, node: PlanNode, context: CrafterContext, profession: string, supply: Supply): void {
  const options = materialOptions(node, context, profession, supply);
  const current = options.find(isChosenOption);
  const best = options.find(isRecommendedOption);
  if (current === undefined || best === undefined || best.cost >= current.cost) {
    return;
  }
  found.saving += current.cost - best.cost;
  found.choices[node.itemId] = best.source;
}

export function cheaperRoutes(steps: PlannedStep[], context: CrafterContext, profession: string, supply: Supply): CheaperRoutes {
  const found: CheaperRoutes = { saving: 0, choices: {} };
  for (const node of openStepNodes(steps)) {
    addCheaperRoute(found, node, context, profession, supply);
  }
  return found;
}

export function summedRoutes(all: CheaperRoutes[]): CheaperRoutes {
  const found: CheaperRoutes = { saving: 0, choices: {} };
  for (const routes of all) {
    found.saving += routes.saving;
    Object.assign(found.choices, routes.choices);
  }
  return found;
}

export function stepRoutes(steps: PlannedStep[], context: CrafterContext, profession: string, supply: Supply): Record<string, MaterialSource> {
  const routes: Record<string, MaterialSource> = {};
  for (const node of openStepNodes(steps)) {
    const route = routeOf(node, context, profession, supply);
    if (route !== null && routes[node.itemId] === undefined) {
      routes[node.itemId] = route;
    }
  }
  return routes;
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
    return { source: candidate.source, crafter: candidate.crafter, cost: Math.round(candidate.total * remaining / node.quantity), chosen: candidate.source === chosen, recommended: candidate.source === recommended };
  });
}

export function madeBy(node: PlanNode): number {
  if (node.recipe === null) {
    return node.craftCount;
  }
  return node.craftCount * node.recipe.quantity;
}
