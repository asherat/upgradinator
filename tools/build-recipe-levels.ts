import fs from "node:fs";
import path from "node:path";
import type { Recipe } from "../web/src/crafting-plan.ts";
import { SKILL_RANKS } from "../web/src/profession-recipes.ts";
import { ROOT, latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";

export interface WowheadRecipe {
  colors?: number[];
  learnedAt?: number;
  trainingCost: number;
  source: number[];
}

export interface WowheadRecipes {
  ranks: Record<string, Record<string, number>>;
  rankTrainers: Record<string, Record<string, number[]>>;
  recipeTrainers: Record<string, number[]>;
  recipes: Record<string, WowheadRecipe>;
}

export interface GameRecipeFiles {
  abilities: WagoRow[];
  items: WagoRow[];
  spellNames: WagoRow[];
}

interface ColorCheck {
  compared: number;
  mismatched: number;
  withoutLearnLevel: number;
}

interface RecipeData {
  levels: Record<string, [number, number, number, number]>;
  names: Record<string, string>;
  recipeCosts: Record<string, number>;
  recipeTrainers: Record<string, number[]>;
  everyTrainerRecipes: number[];
  notFromTrainers: number[];
  rankBooks: Record<string, Record<string, number>>;
  check: ColorCheck;
}

type ColoredRecipe = WowheadRecipe & { colors: number[] };

export const WOWHEAD_RECIPES_FILE = path.join(ROOT, "data", "wowhead-recipes.json");
const OUTPUT_FILE = "recipe-levels.js";
const TRAINING_FILE = "training-costs.js";
const MAXIMUM_MISMATCH_SHARE = 0.05;
const LEARNED_WITH_PROFESSION = "1";
const TRAINER_SOURCE = 6;
const FIRST_AID_DOCTORS = [12920, 12939];
const TRAINERS_WOWHEAD_LACKS: Record<string, number[]> = { 10841: FIRST_AID_DOCTORS, 18629: FIRST_AID_DOCTORS, 18630: FIRST_AID_DOCTORS };
export const PROFESSIONS: Record<string, number> = {
  Alchemy: 171,
  Blacksmithing: 164,
  Cooking: 185,
  Enchanting: 333,
  Engineering: 202,
  "First Aid": 129,
  Leatherworking: 165,
  Tailoring: 197
};

function professionAbilities(abilities: WagoRow[]): WagoRow[] {
  const skillLines = Object.values(PROFESSIONS).map(String);
  return abilities.filter(function isRankedRecipe(ability) {
    return skillLines.indexOf(ability.SkillLine) !== -1 && Number(ability.TrivialSkillLineRankHigh) > 0;
  });
}

function unnamedRecipeNames(recipes: Recipe[], craftingItems: Window["FOREVER_CRAFTING_ITEMS"], spellNames: WagoRow[], abilities: WagoRow[]): Record<string, string> {
  const names = new Map<string, string>();
  for (const name of spellNames) {
    names.set(name.ID, name.Name_lang);
  }
  const spells = new Map<string, string>();
  for (const ability of abilities) {
    spells.set(ability.ID, ability.Spell);
  }
  const unnamed: Record<string, string> = {};
  for (const recipe of recipes) {
    const spellName = names.get(spells.get(String(recipe.id)) || "");
    if (!craftingItems[String(recipe.itemId)] && spellName) {
      unnamed[recipe.id] = spellName;
    }
  }
  return unnamed;
}

function patternSkillRanks(recipes: Recipe[], items: WagoRow[]): Map<string, number> {
  const requiredRanks = new Map<string, number>();
  for (const item of items) {
    requiredRanks.set(item.ID, Number(item.RequiredSkillRank));
  }
  const ranks = new Map<string, number>();
  for (const recipe of recipes) {
    const requiredRank = requiredRanks.get(String(recipe.teachingItemId)) || 0;
    if (recipe.teachingItemId && requiredRank > 0) {
      ranks.set(String(recipe.id), requiredRank);
    }
  }
  return ranks;
}

function hasColors(row: WowheadRecipe): row is ColoredRecipe {
  return Array.isArray(row.colors) && row.colors.length === 4;
}

function learnLevel(row: WowheadRecipe | undefined, yellow: number): number {
  if (row === undefined || !hasColors(row)) {
    return yellow;
  }
  if (row.colors[0] > 0) {
    return Math.min(row.colors[0], yellow);
  }
  return Math.min(row.learnedAt || yellow, yellow);
}

function recipeLevels(ability: WagoRow, row: WowheadRecipe | undefined, patternRank: number | undefined): [number, number, number, number] {
  const yellow = Number(ability.TrivialSkillLineRankLow);
  const grey = Number(ability.TrivialSkillLineRankHigh);
  let learnedAt = learnLevel(row, yellow);
  if (patternRank !== undefined) {
    learnedAt = patternRank;
  }
  if (ability.AcquireMethod === LEARNED_WITH_PROFESSION) {
    learnedAt = 1;
  }
  return [learnedAt, yellow, Math.floor((yellow + grey) / 2), grey];
}

export function hasTrainerSource(row: WowheadRecipe): boolean {
  return row.source.indexOf(TRAINER_SOURCE) !== -1;
}

function isLearnedElsewhere(spell: string, wowhead: WowheadRecipes): boolean {
  const row = wowhead.recipes[spell];
  return TRAINERS_WOWHEAD_LACKS[spell] === undefined && (row === undefined || !hasTrainerSource(row));
}

function trainerFees(abilities: WagoRow[], wowhead: WowheadRecipes): Record<string, number> {
  const fees: Record<string, number> = {};
  for (const ability of abilities) {
    const row = wowhead.recipes[ability.Spell];
    if (row !== undefined && row.trainingCost > 0) {
      fees[ability.ID] = row.trainingCost;
    }
  }
  return fees;
}

function recipesNotFromTrainers(recipes: Recipe[], abilities: WagoRow[], wowhead: WowheadRecipes, recipeCosts: Record<string, number>): number[] {
  const spells = new Map<number, string>();
  for (const ability of abilities) {
    spells.set(Number(ability.ID), ability.Spell);
  }
  return recipes.filter(function isNotTrained(recipe) {
    const spell = spells.get(recipe.id);
    return spell !== undefined && !recipe.teachingItemId && recipeCosts[recipe.id] === undefined && isLearnedElsewhere(spell, wowhead);
  }).map(function idOf(recipe) {
    return recipe.id;
  }).sort(function byNumber(first, second) {
    return first - second;
  });
}

export function trainersOfRanks(rankLists: number[][]): number[] {
  return Array.from(new Set(rankLists.flat()));
}

function trainersByProfession(rankTrainers: WowheadRecipes["rankTrainers"]): Map<string, number[]> {
  const trainers = new Map<string, number[]>();
  for (const name of Object.keys(rankTrainers)) {
    trainers.set(String(PROFESSIONS[name]), trainersOfRanks(Object.values(rankTrainers[name])));
  }
  return trainers;
}

function isTaughtByEveryTrainer(npcIds: number[], professionTrainers: number[]): boolean {
  return professionTrainers.length > 0 && professionTrainers.every(function teaches(npcId) {
    return npcIds.indexOf(npcId) !== -1;
  });
}

interface RecipeTrainers {
  lists: Record<string, number[]>;
  everyTrainer: number[];
}

function recipeTrainers(abilities: WagoRow[], wowhead: WowheadRecipes): RecipeTrainers {
  const professionTrainers = trainersByProfession(wowhead.rankTrainers);
  const trainers: RecipeTrainers = { lists: {}, everyTrainer: [] };
  for (const ability of abilities) {
    const npcIds = wowhead.recipeTrainers[ability.Spell] || TRAINERS_WOWHEAD_LACKS[ability.Spell];
    if (npcIds === undefined) {
      continue;
    }
    if (isTaughtByEveryTrainer(npcIds, professionTrainers.get(ability.SkillLine) || [])) {
      trainers.everyTrainer.push(Number(ability.ID));
    } else {
      trainers.lists[ability.ID] = npcIds;
    }
  }
  trainers.everyTrainer.sort(function byNumber(first, second) {
    return first - second;
  });
  return trainers;
}

function rankBooks(craftingItems: Window["FOREVER_CRAFTING_ITEMS"]): Record<string, Record<string, number>> {
  const professions = new Map<number, string>();
  for (const name of Object.keys(PROFESSIONS)) {
    professions.set(PROFESSIONS[name], name);
  }
  const books: Record<string, Record<string, number>> = {};
  for (const itemId of Object.keys(craftingItems)) {
    const teaches = craftingItems[itemId].teachesRank;
    if (teaches === undefined) {
      continue;
    }
    const profession = professions.get(teaches[0]);
    const rank = SKILL_RANKS[teaches[1] - 1];
    if (profession !== undefined && rank !== undefined) {
      books[profession] = Object.assign(books[profession] || {}, { [rank.name]: Number(itemId) });
    }
  }
  return books;
}

function colorCheck(abilities: WagoRow[], wowhead: WowheadRecipes): ColorCheck {
  const check = { compared: 0, mismatched: 0, withoutLearnLevel: 0 };
  for (const ability of abilities) {
    const row = wowhead.recipes[ability.Spell];
    if (row === undefined || !hasColors(row)) {
      check.withoutLearnLevel += 1;
      continue;
    }
    check.compared += 1;
    if (Number(ability.TrivialSkillLineRankLow) !== row.colors[1] || Number(ability.TrivialSkillLineRankHigh) !== row.colors[3]) {
      check.mismatched += 1;
    }
  }
  return check;
}

export function hasTooManyMismatches(check: ColorCheck): boolean {
  return check.compared === 0 || check.mismatched / check.compared > MAXIMUM_MISMATCH_SHARE;
}

export function recipeData(recipes: Recipe[], craftingItems: Window["FOREVER_CRAFTING_ITEMS"], files: GameRecipeFiles, wowhead: WowheadRecipes): RecipeData {
  const abilities = professionAbilities(files.abilities);
  const patternRanks = patternSkillRanks(recipes, files.items);
  const levels: Record<string, [number, number, number, number]> = {};
  for (const ability of abilities) {
    levels[ability.ID] = recipeLevels(ability, wowhead.recipes[ability.Spell], patternRanks.get(ability.ID));
  }
  const recipeCosts = trainerFees(abilities, wowhead);
  const trainers = recipeTrainers(abilities, wowhead);
  return {
    levels: levels,
    names: unnamedRecipeNames(recipes, craftingItems, files.spellNames, abilities),
    recipeCosts: recipeCosts,
    recipeTrainers: trainers.lists,
    everyTrainerRecipes: trainers.everyTrainer,
    notFromTrainers: recipesNotFromTrainers(recipes, abilities, wowhead, recipeCosts),
    rankBooks: rankBooks(craftingItems),
    check: colorCheck(abilities, wowhead)
  };
}

export async function gameRecipeFiles(build?: string): Promise<GameRecipeFiles> {
  const gameBuild = build ?? await latestBuild();
  return { abilities: await wagoTable("SkillLineAbility", gameBuild), items: await wagoTable("ItemSparse", gameBuild), spellNames: await wagoTable("SpellName", gameBuild) };
}

export function reportCheck(check: ColorCheck): void {
  console.error("Checked against the game files: " + check.mismatched + " of " + check.compared + " recipes differ in yellow or grey");
  console.error(check.withoutLearnLevel + " recipes have no learn level on Wowhead; they start at yellow");
}

export function writeRecipeData(data: RecipeData, wowhead: WowheadRecipes): void {
  writePublicData(OUTPUT_FILE, { FOREVER_RECIPE_LEVELS: data.levels, FOREVER_RECIPE_NAMES: data.names });
  console.error("Wrote " + Object.keys(data.levels).length + " recipes to web/public/data/" + OUTPUT_FILE);
  writePublicData(TRAINING_FILE, { FOREVER_TRAINING_COSTS: { recipes: data.recipeCosts, ranks: wowhead.ranks, rankTrainers: wowhead.rankTrainers, recipeTrainers: data.recipeTrainers, everyTrainerRecipes: data.everyTrainerRecipes, rankBooks: data.rankBooks, notFromTrainers: data.notFromTrainers } });
  console.error("Wrote trainer fees for " + Object.keys(data.recipeCosts).length + " recipes, the ranks, trainers and books of " + Object.keys(wowhead.ranks).length + " professions, the trainers of " + Object.keys(data.recipeTrainers).length + " recipes not every trainer teaches and " + data.everyTrainerRecipes.length + " recipes every trainer does, and " + data.notFromTrainers.length + " recipes no trainer teaches, to web/public/data/" + TRAINING_FILE);
}

async function main(): Promise<void> {
  const wowhead: WowheadRecipes = JSON.parse(fs.readFileSync(WOWHEAD_RECIPES_FILE, "utf8"));
  const data = recipeData(publicData("recipes.js", "FOREVER_RECIPES"), publicData("crafting-items.js", "FOREVER_CRAFTING_ITEMS"), await gameRecipeFiles(), wowhead);
  reportCheck(data.check);
  if (hasTooManyMismatches(data.check)) {
    console.log("::warning title=Wowhead recipe data is out of date::" + data.check.mismatched + " of " + data.check.compared + " recipes differ from the game files in yellow or grey. Run node tools/read-wowhead-recipes.ts by hand.");
  }
  writeRecipeData(data, wowhead);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
