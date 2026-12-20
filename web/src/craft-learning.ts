import "./legacy.ts";
import { buyOneListedOffer } from "./crafting-plan.ts";
import type { Supply } from "./crafting-plan.ts";
import { isTaughtByTrainer, learnCost, patternOf, recipeById } from "./profession-recipes.ts";
import type { Recipe } from "./crafting-plan.ts";
import type { ReputationRequirement } from "./types.ts";

export interface FavorItem {
  favor: number;
  tier?: number;
}

type LearnWay = "known" | "held" | "trainer" | "vendor" | "auction" | "favor" | "quest";

export interface CraftLearning {
  way: LearnWay;
  price: number;
  favor: number;
  reputation: ReputationRequirement | null;
  quest?: string;
}

export const KNOWN_CRAFT: CraftLearning = { way: "known", price: 0, favor: 0, reputation: null };
export const HELD_PATTERN: CraftLearning = { way: "held", price: 0, favor: 0, reputation: null };

function favorItemOf(itemId: number): FavorItem | null {
  const favorItems = window.FOREVER_FAVOR_ITEMS || {};
  return favorItems[itemId] || null;
}

function favorReputation(favorItem: FavorItem, factionType: string): ReputationRequirement | null {
  const factionId = window.GAME_RULES.favorFactionIds[factionType];
  if (favorItem.tier === undefined || factionId === undefined) {
    return null;
  }
  return { factionId: factionId, tier: favorItem.tier };
}

function favorLearning(patternId: number, factionType: string): CraftLearning | null {
  const favorItem = favorItemOf(patternId);
  if (favorItem === null) {
    return null;
  }
  return { way: "favor", price: 0, favor: favorItem.favor, reputation: favorReputation(favorItem, factionType) };
}

function goldLearning(patternId: number, supply: Supply): CraftLearning | null {
  const offer = buyOneListedOffer(patternId, supply);
  if (offer === null) {
    return null;
  }
  if (offer.where === "vendor") {
    return { way: "vendor", price: offer.price, favor: 0, reputation: null };
  }
  return { way: "auction", price: offer.price, favor: 0, reputation: null };
}

function patternLearning(recipe: Recipe, supply: Supply, factionType: string): CraftLearning | null {
  const patternId = patternOf(recipe);
  if (patternId === null) {
    return null;
  }
  return goldLearning(patternId, supply) || favorLearning(patternId, factionType);
}

export function recipeLearning(profession: string, recipeId: number, supply: Supply, factionType: string): CraftLearning | null {
  const recipe = recipeById(profession, recipeId);
  if (recipe === null) {
    return null;
  }
  if (isTaughtByTrainer(recipe)) {
    return { way: "trainer", price: learnCost(recipe, supply) || 0, favor: 0, reputation: null };
  }
  return patternLearning(recipe, supply, factionType);
}

export function patternIdOf(profession: string, recipeId: number): number | null {
  const recipe = recipeById(profession, recipeId);
  if (recipe === null) {
    return null;
  }
  return patternOf(recipe);
}
