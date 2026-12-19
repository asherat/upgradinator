import fs from "node:fs";
import { professionOfSkillLine } from "../web/src/skill-lines.ts";
import { RECIPE_SPELLS_FILE, recipeSpellsBySkillLine } from "./build-recipe-spells.ts";
import type { SpellPair } from "./build-recipe-spells.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import { publicData } from "./public-data.ts";

const SKILL_LINE_BLOCK = /\[(\d+)\]\s*=\s*\{([^}]*)\}/g;
const NUMBER = /\d+/g;
const SHOWN_RECIPES = 5;
const REBUILD_STEPS = "Run `node tools/build-recipe-spells.ts`, then release a new addon version.";

export interface SkillLineDifference {
  skillLine: number;
  added: number[];
  removed: number[];
}

function pairsOf(block: string): SpellPair[] {
  const numbers = (block.match(NUMBER) || []).map(Number);
  const pairs: SpellPair[] = [];
  for (let position = 0; position + 1 < numbers.length; position += 2) {
    pairs.push([numbers[position], numbers[position + 1]]);
  }
  return pairs;
}

export function parseRecipeSpellsLua(text: string): Map<number, SpellPair[]> {
  const groups = new Map<number, SpellPair[]>();
  for (const match of text.matchAll(SKILL_LINE_BLOCK)) {
    groups.set(Number(match[1]), pairsOf(match[2]));
  }
  return groups;
}

function pairKey(pair: SpellPair): string {
  return pair[0] + ":" + pair[1];
}

function recipesMissingFrom(pairs: SpellPair[], other: SpellPair[]): number[] {
  const otherKeys = new Set(other.map(pairKey));
  const missing: number[] = [];
  for (const pair of pairs) {
    if (!otherKeys.has(pairKey(pair))) {
      missing.push(pair[1]);
    }
  }
  return missing;
}

function byNumber(first: number, second: number): number {
  return first - second;
}

export function recipeSpellDifferences(expected: Map<number, SpellPair[]>, shipped: Map<number, SpellPair[]>): SkillLineDifference[] {
  const skillLines = Array.from(new Set(Array.from(expected.keys()).concat(Array.from(shipped.keys())))).sort(byNumber);
  const differences: SkillLineDifference[] = [];
  for (const skillLine of skillLines) {
    const wanted = expected.get(skillLine) || [];
    const listed = shipped.get(skillLine) || [];
    const difference = { skillLine: skillLine, added: recipesMissingFrom(wanted, listed), removed: recipesMissingFrom(listed, wanted) };
    if (difference.added.length > 0 || difference.removed.length > 0) {
      differences.push(difference);
    }
  }
  return differences;
}

function examples(recipeIds: number[]): string {
  let text = recipeIds.slice(0, SHOWN_RECIPES).join(", ");
  if (recipeIds.length > SHOWN_RECIPES) {
    text += ", …";
  }
  return text;
}

function changeText(count: number, verb: string, recipeIds: number[]): string {
  return count + " to " + verb + " (recipe " + examples(recipeIds) + ")";
}

function differenceLine(difference: SkillLineDifference): string {
  const changes: string[] = [];
  if (difference.added.length > 0) {
    changes.push(changeText(difference.added.length, "add", difference.added));
  }
  if (difference.removed.length > 0) {
    changes.push(changeText(difference.removed.length, "remove", difference.removed));
  }
  return "- " + (professionOfSkillLine(difference.skillLine) || "Skill line " + difference.skillLine) + ": " + changes.join(", ");
}

export function dueText(differences: SkillLineDifference[]): string {
  return ["The addon's recipe spell list is out of date:", ""].concat(differences.map(differenceLine), ["", REBUILD_STEPS]).join("\n");
}

async function main(): Promise<void> {
  const abilities = await wagoTable("SkillLineAbility", await latestBuild());
  const expected = recipeSpellsBySkillLine(publicData("recipes.js", "FOREVER_RECIPES"), abilities);
  const shipped = parseRecipeSpellsLua(fs.readFileSync(RECIPE_SPELLS_FILE, "utf8"));
  const differences = recipeSpellDifferences(expected, shipped);
  if (differences.length > 0) {
    console.log(dueText(differences));
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error("Couldn't check the recipe spell list: " + error.message);
    process.exitCode = 1;
  });
}
