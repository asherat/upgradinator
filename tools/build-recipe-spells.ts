import fs from "node:fs";
import path from "node:path";
import type { Recipe } from "../web/src/crafting-plan.ts";
import { professionOfSkillLine } from "../web/src/skill-lines.ts";
import { ROOT, latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData } from "./public-data.ts";

export const RECIPE_SPELLS_FILE = path.join(ROOT, "addons", "Upgradinator", "RecipeSpells.lua");
const PAIRS_PER_LINE = 10;

export type SpellPair = [number, number];

function abilitiesById(abilities: WagoRow[]): Map<number, WagoRow> {
  const byId = new Map<number, WagoRow>();
  for (const ability of abilities) {
    byId.set(Number(ability.ID), ability);
  }
  return byId;
}

function byRecipeId(first: SpellPair, second: SpellPair): number {
  return first[1] - second[1];
}

function bySkillLine(first: [number, SpellPair[]], second: [number, SpellPair[]]): number {
  return first[0] - second[0];
}

export function recipeSpellsBySkillLine(recipes: Recipe[], abilities: WagoRow[]): Map<number, SpellPair[]> {
  const byId = abilitiesById(abilities);
  const groups = new Map<number, SpellPair[]>();
  for (const recipe of recipes) {
    const ability = byId.get(recipe.id);
    if (ability === undefined || Number(ability.Spell) <= 0 || professionOfSkillLine(Number(ability.SkillLine)) === null) {
      continue;
    }
    const skillLine = Number(ability.SkillLine);
    const spell = Number(ability.Spell);
    const pairs = groups.get(skillLine) || [];
    pairs.push([spell, recipe.id]);
    groups.set(skillLine, pairs);
  }
  for (const pairs of groups.values()) {
    pairs.sort(byRecipeId);
  }
  return new Map(Array.from(groups.entries()).sort(bySkillLine));
}

function pairText(pair: SpellPair): string {
  return pair[0] + ", " + pair[1];
}

function pairLines(pairs: SpellPair[]): string[] {
  const lines: string[] = [];
  for (let start = 0; start < pairs.length; start += PAIRS_PER_LINE) {
    lines.push("    " + pairs.slice(start, start + PAIRS_PER_LINE).map(pairText).join(", ") + ",");
  }
  return lines;
}

export function recipeSpellsLua(groups: Map<number, SpellPair[]>): string {
  let lines = ["UpgradinatorRecipeSpells = {"];
  for (const [skillLine, pairs] of groups) {
    lines = lines.concat(["  [" + skillLine + "] = {"], pairLines(pairs), ["  },"]);
  }
  return lines.concat(["}", ""]).join("\r\n");
}

function pairCount(total: number, pairs: SpellPair[]): number {
  return total + pairs.length;
}

export async function expectedRecipeSpells(): Promise<Map<number, SpellPair[]>> {
  const abilities = await wagoTable("SkillLineAbility", await latestBuild());
  return recipeSpellsBySkillLine(publicData("recipes.js", "FOREVER_RECIPES"), abilities);
}

async function main(): Promise<void> {
  const groups = await expectedRecipeSpells();
  fs.writeFileSync(RECIPE_SPELLS_FILE, recipeSpellsLua(groups));
  console.error("Wrote " + Array.from(groups.values()).reduce(pairCount, 0) + " recipe spells of " + groups.size + " professions to " + path.relative(ROOT, RECIPE_SPELLS_FILE));
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
