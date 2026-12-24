import { heldValueOf, moneyBackOf } from "./money-back.ts";
import type { MoneyBack } from "./money-back.ts";
import { MAX_RECIPE_DEPTH, buyOffer, buyOneOffer, cheapestRecipeFor, isOnAnUnusedCooldown, listedAuctionOffer } from "./crafting-plan.ts";
import type { Offer, Recipe, Supply } from "./crafting-plan.ts";
import { learnCost, patternOf, professionRecipes, recipeLevels, skillUpChance } from "./profession-recipes.ts";
import type { CraftCheck, RecipeLevels } from "./profession-recipes.ts";
import { isTierWithinReach, patternReputation } from "./reputations.ts";

export interface RecipeInfo {
  recipe: Recipe;
  levels: RecipeLevels;
  learnCost: number | null;
  isKnown: boolean;
  chanceBonus: number;
}

export interface Part {
  info: RecipeInfo;
  perCraft: number;
}

export interface CandidateInput {
  itemId: number;
  quantity: number;
  unitCost: number;
  parts: Part[];
  ownCraft: OwnCraft | null;
}

interface OwnCraft {
  unitCost: number;
  parts: Part[];
}

export interface Candidate {
  info: RecipeInfo;
  inputs: CandidateInput[];
  moneyBack: MoneyBack;
}

interface Priced {
  cost: number;
  recipe: Recipe | null;
}

export interface Pricing {
  profession: string;
  canCraft: CraftCheck;
  countsAuctionSales: boolean;
  infos: Map<number, RecipeInfo>;
  cache: Map<string, Priced | null>;
}

export function chanceOf(info: RecipeInfo, skill: number): number {
  return skillUpChance(info.levels, skill, info.chanceBonus);
}

export function patternOfferWithinReach(patternId: number, supply: Supply): Offer | null {
  const reputation = patternReputation(patternId);
  if (reputation === null || isTierWithinReach(supply, reputation.factionId, reputation.tier)) {
    return buyOneOffer(patternId, supply);
  }
  return listedAuctionOffer(patternId, supply);
}

function learnCostUnlessSkipped(recipe: Recipe, skipped: boolean, held: Map<number, number>, supply: Supply): number | null {
  if (skipped) {
    return null;
  }
  const pattern = patternOf(recipe);
  if (pattern === null) {
    return learnCost(recipe, supply);
  }
  if (held.has(pattern)) {
    return heldValueOf(pattern, supply);
  }
  const offer = patternOfferWithinReach(pattern, supply);
  if (offer === null) {
    return null;
  }
  return offer.price;
}

export function recipeInfos(profession: string, knownRecipeIds: number[], chanceBonus: number, skippedRecipeIds: number[], held: Map<number, number>, supply: Supply): Map<number, RecipeInfo> {
  const infos = new Map<number, RecipeInfo>();
  const known = new Set(knownRecipeIds);
  const skippedIds = new Set(skippedRecipeIds);
  for (const recipe of professionRecipes(profession)) {
    const skipped = skippedIds.has(recipe.id);
    infos.set(recipe.id, { recipe: recipe, levels: recipeLevels(recipe.id) as RecipeLevels, learnCost: learnCostUnlessSkipped(recipe, skipped, held, supply), isKnown: known.has(recipe.id) && !skipped, chanceBonus: chanceBonus });
  }
  return infos;
}

function isLearnedBy(info: RecipeInfo | undefined, skill: number): boolean {
  return info === undefined || info.isKnown || (info.learnCost !== null && info.levels[0] <= skill);
}

function canCraftAt(pricing: Pricing, recipe: Recipe, skill: number, supply: Supply): boolean {
  if (isOnAnUnusedCooldown(recipe, supply) || !pricing.canCraft(recipe)) {
    return false;
  }
  return recipe.profession !== pricing.profession || isLearnedBy(pricing.infos.get(recipe.id), skill);
}

function craftedPrice(pricing: Pricing, recipe: Recipe, skill: number, path: number[], supply: Supply): number | null {
  let total = 0;
  for (const reagent of recipe.reagents) {
    const reagentPrice = priceAt(pricing, reagent[0], skill, path, supply);
    if (reagentPrice === null) {
      return null;
    }
    total += reagentPrice.cost * reagent[1];
  }
  return total / recipe.quantity;
}

function priceAt(pricing: Pricing, itemId: number, skill: number, path: number[], supply: Supply): Priced | null {
  const key = itemId + ":" + skill + ":" + path.join(",");
  if (pricing.cache.has(key)) {
    return pricing.cache.get(key) || null;
  }
  const isOnPath = path.indexOf(itemId) !== -1;
  const offer = buyOffer(itemId, supply);
  let best: Priced | null = null;
  if (offer !== null) {
    best = { cost: offer.price, recipe: null };
  }
  const recipe = cheapestRecipeFor(itemId, supply);
  if (recipe !== null && !isOnPath && path.length < MAX_RECIPE_DEPTH && canCraftAt(pricing, recipe, skill, supply)) {
    const crafted = craftedPrice(pricing, recipe, skill, path.concat([itemId]), supply);
    if (crafted !== null && (best === null || crafted < best.cost)) {
      best = { cost: crafted, recipe: recipe };
    }
  }
  pricing.cache.set(key, best);
  return best;
}

function addRecipeParts(pricing: Pricing, recipe: Recipe, quantity: number, skill: number, path: number[], parts: Part[], supply: Supply): void {
  const perCraft = quantity / recipe.quantity;
  const info = pricing.infos.get(recipe.id);
  if (info !== undefined && recipe.profession === pricing.profession) {
    parts.push({ info: info, perCraft: perCraft });
  }
  for (const reagent of recipe.reagents) {
    addParts(pricing, reagent[0], reagent[1] * perCraft, skill, path, parts, supply);
  }
}

function addParts(pricing: Pricing, itemId: number, quantity: number, skill: number, path: number[], parts: Part[], supply: Supply): void {
  const price = priceAt(pricing, itemId, skill, path, supply);
  if (price !== null && price.recipe !== null) {
    addRecipeParts(pricing, price.recipe, quantity, skill, path.concat([itemId]), parts, supply);
  }
}

function ownCraftOf(pricing: Pricing, itemId: number, quantity: number, skill: number, supply: Supply): OwnCraft | null {
  const recipe = cheapestRecipeFor(itemId, supply);
  if (recipe === null || recipe.profession !== pricing.profession || !pricing.infos.has(recipe.id) || !canCraftAt(pricing, recipe, skill, supply)) {
    return null;
  }
  const unitCost = craftedPrice(pricing, recipe, skill, [itemId], supply);
  if (unitCost === null) {
    return null;
  }
  const parts: Part[] = [];
  addRecipeParts(pricing, recipe, quantity, skill, [itemId], parts, supply);
  return { unitCost: unitCost, parts: parts };
}

function candidateFor(pricing: Pricing, info: RecipeInfo, from: number, supply: Supply): Candidate | null {
  if (isOnAnUnusedCooldown(info.recipe, supply) || (!info.isKnown && info.learnCost === null)) {
    return null;
  }
  const skill = Math.max(info.levels[0], from);
  const inputs: CandidateInput[] = [];
  for (const reagent of info.recipe.reagents) {
    const price = priceAt(pricing, reagent[0], skill, [], supply);
    if (price === null) {
      return null;
    }
    const parts: Part[] = [];
    addParts(pricing, reagent[0], reagent[1], skill, [], parts, supply);
    let ownCraft: OwnCraft | null = null;
    if (price.recipe === null) {
      ownCraft = ownCraftOf(pricing, reagent[0], reagent[1], skill, supply);
    }
    inputs.push({ itemId: reagent[0], quantity: reagent[1], unitCost: price.cost, parts: parts, ownCraft: ownCraft });
  }
  return { info: info, inputs: inputs, moneyBack: moneyBackOf(info.recipe.itemId, supply, pricing.countsAuctionSales) };
}

export function candidatesFor(pricing: Pricing, from: number, supply: Supply): Candidate[] {
  const candidates: Candidate[] = [];
  pricing.infos.forEach(function addCandidate(info) {
    const candidate = candidateFor(pricing, info, from, supply);
    if (candidate !== null) {
      candidates.push(candidate);
    }
  });
  return candidates;
}
