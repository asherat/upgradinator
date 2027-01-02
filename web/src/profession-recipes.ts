import "./legacy.ts";
import { buyOneOffer, canBeCrafted } from "./crafting-plan.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import type { Recipe, Supply } from "./crafting-plan.ts";
import type { RankQuest } from "./types.ts";

export type RecipeLevels = [number, number, number, number];
export type RecipeColor = "orange" | "yellow" | "green" | "grey";

export interface SkillRank {
  name: string;
  from: number;
  to: number;
  trainFrom: number;
  characterLevel: number;
}

export const SKILL_RANKS: SkillRank[] = [
  { name: "Apprentice", from: 1, to: 75, trainFrom: 1, characterLevel: 5 },
  { name: "Journeyman", from: 75, to: 150, trainFrom: 50, characterLevel: 10 },
  { name: "Expert", from: 150, to: 225, trainFrom: 125, characterLevel: 20 },
  { name: "Artisan", from: 225, to: 300, trainFrom: 200, characterLevel: 35 }
];

export function recipeLevels(recipeId: number): RecipeLevels | null {
  return window.FOREVER_RECIPE_LEVELS[recipeId] || null;
}

export function stepName(recipeId: number, itemId: number | null): string {
  if (itemId !== null && window.FOREVER_CRAFTING_ITEMS[itemId]) {
    return window.FOREVER_CRAFTING_ITEMS[itemId].name;
  }
  return window.FOREVER_RECIPE_NAMES[recipeId] || "Recipe " + recipeId;
}

export function skillRankAt(skill: number): SkillRank {
  for (const rank of SKILL_RANKS) {
    if (skill < rank.to) {
      return rank;
    }
  }
  return SKILL_RANKS[SKILL_RANKS.length - 1];
}

export function recipeColor(levels: RecipeLevels, skill: number): RecipeColor {
  if (skill < levels[1]) {
    return "orange";
  }
  if (skill < levels[2]) {
    return "yellow";
  }
  if (skill < levels[3]) {
    return "green";
  }
  return "grey";
}

const WORKING_OVERTIME_CHANCE_PER_RANK = 0.04;

export function workingOvertimeBonus(rank: number | undefined): number {
  return (Number(rank) || 0) * WORKING_OVERTIME_CHANCE_PER_RANK;
}

export function skillUpChance(levels: RecipeLevels, skill: number, chanceBonus: number): number {
  if (skill >= levels[3]) {
    return 0;
  }
  if (skill < levels[1]) {
    return 1;
  }
  return Math.min(1, (levels[3] - skill) / (levels[3] - levels[1]) * (1 + chanceBonus));
}

export function givesAPointEveryCraft(levels: RecipeLevels, from: number, to: number, chanceBonus: number): boolean {
  return to <= from || skillUpChance(levels, to - 1, chanceBonus) >= 1;
}

export function professionRecipes(profession: string): Recipe[] {
  return window.FOREVER_RECIPES.filter(function isOfProfession(recipe) {
    return recipe.profession === profession && recipeLevels(recipe.id) !== null && canBeCrafted(recipe);
  });
}

export type CraftCheck = (recipe: Recipe) => boolean;

export interface TrainingCosts {
  recipes: Record<string, number>;
  ranks: Record<string, Record<string, number>>;
  rankTrainers?: Record<string, Record<string, number[]>>;
  recipeTrainers?: Record<string, number[]>;
  everyTrainerRecipes?: number[];
  rankBooks?: Record<string, Record<string, number>>;
  notFromTrainers?: number[];
}

const NO_TRAINING_COSTS: TrainingCosts = { recipes: {}, ranks: {} };

function trainingCosts(): TrainingCosts {
  return window.FOREVER_TRAINING_COSTS || NO_TRAINING_COSTS;
}

export function trainerFee(recipeId: number): number {
  return trainingCosts().recipes[recipeId] || 0;
}

export function rankFee(profession: string, rankName: string): number {
  return (trainingCosts().ranks[profession] || {})[rankName] || 0;
}

export function rankTrainerIds(profession: string, rankName: string): number[] {
  return ((trainingCosts().rankTrainers || {})[profession] || {})[rankName] || [];
}

export function recipeTrainerIds(recipeId: number): number[] | null {
  const costs = trainingCosts();
  const npcIds = (costs.recipeTrainers || {})[recipeId];
  if (npcIds !== undefined) {
    return npcIds;
  }
  if ((costs.everyTrainerRecipes || []).indexOf(recipeId) !== -1) {
    return null;
  }
  return [];
}

export interface TrainerGroup<Lesson> {
  lessons: Lesson[];
  trainers: number[] | null;
}

function sharedTrainers(first: number[] | null, second: number[] | null): number[] | null {
  if (first === null) {
    return second;
  }
  if (second === null) {
    return first;
  }
  return first.filter(function alsoTeaches(npcId) {
    return second.indexOf(npcId) !== -1;
  });
}

function hasTrainer(trainers: number[] | null): boolean {
  return trainers === null || trainers.length > 0;
}

export function bySharedTrainer<Lesson extends { recipeId: number }>(lessons: Lesson[], trainersOf: (recipeId: number) => number[] | null): TrainerGroup<Lesson>[] {
  const groups: TrainerGroup<Lesson>[] = [];
  for (const lesson of lessons) {
    const trainers = trainersOf(lesson.recipeId);
    const group = groups.find(function canJoin(entry) {
      return hasTrainer(sharedTrainers(entry.trainers, trainers));
    });
    if (group === undefined) {
      groups.push({ lessons: [lesson], trainers: trainers });
    } else {
      group.lessons.push(lesson);
      group.trainers = sharedTrainers(group.trainers, trainers);
    }
  }
  return groups;
}

export function rankQuestOf(profession: string, rankName: string): RankQuest | null {
  return (window.GAME_RULES.rankQuests[profession] || {})[rankName] || null;
}

export function rankBookOf(profession: string, rankName: string): number | null {
  return ((trainingCosts().rankBooks || {})[profession] || {})[rankName] || null;
}

function teachingItemPrice(itemId: number, supply: Supply): number | null {
  const offer = buyOneOffer(itemId, supply);
  if (offer === null) {
    return null;
  }
  return offer.price;
}

function rankBookPrice(profession: string, rankName: string, supply: Supply): number {
  const book = rankBookOf(profession, rankName);
  if (book === null) {
    return 0;
  }
  return teachingItemPrice(book, supply) || 0;
}

export function needsRankTraining(rank: SkillRank, planFrom: number, trainedTo: number): boolean {
  return rank !== SKILL_RANKS[0] && planFrom <= rank.from && trainedTo < rank.to;
}

export function rankCost(profession: string, rank: SkillRank, planFrom: number, trainedTo: number, supply: Supply): number {
  if (!needsRankTraining(rank, planFrom, trainedTo)) {
    return 0;
  }
  return rankFee(profession, rank.name) + rankBookPrice(profession, rank.name, supply);
}

export function ranksBelow(to: number): SkillRank[] {
  return SKILL_RANKS.filter(function startsBelow(rank) {
    return rank.from < to;
  });
}

export function rankFeesFor(profession: string, from: number, to: number, trainedTo: number, supply: Supply): number {
  let total = 0;
  for (const rank of ranksBelow(to)) {
    total += rankCost(profession, rank, from, trainedTo, supply);
  }
  return total;
}

function hasTrainerFee(recipe: Recipe): boolean {
  return trainingCosts().recipes[recipe.id] !== undefined;
}

function comesWithProfession(recipe: Recipe): boolean {
  const levels = recipeLevels(recipe.id);
  return levels !== null && levels[0] <= 1;
}

export function patternOf(recipe: Recipe): number | null {
  if (hasTrainerFee(recipe) || !recipe.teachingItemId) {
    return null;
  }
  return recipe.teachingItemId;
}

function isNotFromTrainers(recipe: Recipe): boolean {
  return (trainingCosts().notFromTrainers || []).indexOf(recipe.id) !== -1;
}

export function isTaughtByTrainer(recipe: Recipe): boolean {
  if (hasTrainerFee(recipe)) {
    return true;
  }
  if (recipe.teachingItemId) {
    return false;
  }
  return comesWithProfession(recipe) || !isNotFromTrainers(recipe);
}

export function learnCost(recipe: Recipe, supply: Supply): number | null {
  const pattern = patternOf(recipe);
  if (pattern !== null) {
    return teachingItemPrice(pattern, supply);
  }
  if (isTaughtByTrainer(recipe)) {
    return trainerFee(recipe.id);
  }
  return null;
}

const recipesById = keyedCache<Recipe>();

function leveledRecipesById(): Map<number, Recipe> {
  const byId = entriesFor(recipesById, [window.FOREVER_RECIPES, window.FOREVER_RECIPE_LEVELS]);
  if (byId.size === 0) {
    for (const recipe of window.FOREVER_RECIPES) {
      if (!byId.has(recipe.id) && recipeLevels(recipe.id) !== null) {
        byId.set(recipe.id, recipe);
      }
    }
  }
  return byId;
}

const allRecipesById = keyedCache<Recipe>();

export function anyRecipeById(recipeId: number): Recipe | null {
  const byId = entriesFor(allRecipesById, [window.FOREVER_RECIPES]);
  if (byId.size === 0) {
    for (const recipe of window.FOREVER_RECIPES) {
      if (!byId.has(recipe.id)) {
        byId.set(recipe.id, recipe);
      }
    }
  }
  return byId.get(recipeId) || null;
}

export function recipeById(profession: string, recipeId: number): Recipe | null {
  const recipe = leveledRecipesById().get(recipeId);
  if (recipe === undefined || recipe.profession !== profession) {
    return null;
  }
  return recipe;
}
