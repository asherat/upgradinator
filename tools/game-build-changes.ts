import type { Recipe } from "../web/src/crafting-plan.ts";
import { gameRecipeFiles } from "./build-recipe-levels.ts";
import type { GameRecipeFiles } from "./build-recipe-levels.ts";
import { publicData } from "./public-data.ts";
import { wagoBuilds, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";

export interface GameFiles extends GameRecipeFiles {
  reagents: WagoRow[];
}

interface ChangeSet {
  changed: string[];
  added: string[];
  removed: string[];
}

type RecipeLevels = Window["FOREVER_RECIPE_LEVELS"];

const REAGENT_SLOTS = 8;
const RECIPE_FIELD_NAMES: Record<string, string> = {
  TrivialSkillLineRankLow: "yellow",
  TrivialSkillLineRankHigh: "grey",
  MinSkillLineRank: "learnable from"
};

function rowsById(rows: WagoRow[], key: string): Map<string, WagoRow> {
  const byId = new Map<string, WagoRow>();
  for (const row of rows) {
    byId.set(row[key], row);
  }
  return byId;
}

function namesById(rows: WagoRow[], nameField: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of rows) {
    names.set(row.ID, row[nameField]);
  }
  return names;
}

function fieldChanges(old: WagoRow, current: WagoRow, fieldNames: Record<string, string>): string[] {
  const changes: string[] = [];
  for (const field of Object.keys(current)) {
    if (field in old && old[field] !== current[field]) {
      changes.push((fieldNames[field] ?? field) + " " + old[field] + " → " + current[field]);
    }
  }
  return changes;
}

function addCount(counts: Map<string, number>, itemId: string, count: number): void {
  counts.set(itemId, (counts.get(itemId) ?? 0) + count);
}

function reagentCounts(row: WagoRow | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  if (row === undefined) {
    return counts;
  }
  for (let slot = 0; slot < REAGENT_SLOTS; slot += 1) {
    if (row["Reagent_" + slot] !== "0") {
      addCount(counts, row["Reagent_" + slot], Number(row["ReagentCount_" + slot]));
    }
  }
  return counts;
}

function ourReagents(recipe: Recipe): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [itemId, count] of recipe.reagents) {
    addCount(counts, String(itemId), count);
  }
  return counts;
}

function reagentChanges(old: Map<string, number>, current: Map<string, number>, itemNames: Map<string, string>): string[] {
  const changes: string[] = [];
  for (const itemId of new Set([...old.keys(), ...current.keys()])) {
    const before = old.get(itemId) ?? 0;
    const after = current.get(itemId) ?? 0;
    if (before !== after) {
      changes.push((itemNames.get(itemId) ?? "item " + itemId) + " " + before + " → " + after);
    }
  }
  return changes;
}

function levelChanges(ours: number[] | undefined, ability: WagoRow): string[] {
  if (ours === undefined) {
    return [];
  }
  return fieldChanges({ TrivialSkillLineRankLow: String(ours[1]), TrivialSkillLineRankHigh: String(ours[3]) }, ability, RECIPE_FIELD_NAMES);
}

function isRecipe(ability: WagoRow): boolean {
  return Number(ability.TrivialSkillLineRankHigh) > 0;
}

function recipeKey(recipe: Recipe): string {
  return String(recipe.id);
}

function recipeLabel(ability: WagoRow, spellNames: Map<string, string>, professions: Map<string, string>): string {
  const name = spellNames.get(ability.Spell) ?? "spell " + ability.Spell;
  return name + " (" + ability.ID + ", " + (professions.get(ability.SkillLine) ?? "skill line " + ability.SkillLine) + ")";
}

function professionsBySkillLine(abilities: WagoRow[], recipes: Recipe[]): Map<string, string> {
  const abilityById = rowsById(abilities, "ID");
  const professions = new Map<string, string>();
  for (const recipe of recipes) {
    const ability = abilityById.get(recipeKey(recipe));
    if (ability !== undefined) {
      professions.set(ability.SkillLine, recipe.profession);
    }
  }
  return professions;
}

export function recipeChanges(old: GameFiles, current: GameFiles, recipes: Recipe[]): ChangeSet {
  const professions = professionsBySkillLine([...old.abilities, ...current.abilities], recipes);
  const spellNames = namesById(current.spellNames, "Name_lang");
  const oldSpellNames = namesById(old.spellNames, "Name_lang");
  const itemNames = namesById(current.items, "Display_lang");
  const oldAbilities = rowsById(old.abilities, "ID");
  const currentAbilities = rowsById(current.abilities, "ID");
  const oldReagents = rowsById(old.reagents, "SpellID");
  const currentReagents = rowsById(current.reagents, "SpellID");
  const known = new Set(recipes.map(recipeKey));
  const changes: ChangeSet = { changed: [], added: [], removed: [] };
  for (const ability of currentAbilities.values()) {
    const before = oldAbilities.get(ability.ID);
    if (before === undefined) {
      if (professions.has(ability.SkillLine) && isRecipe(ability)) {
        changes.added.push(recipeLabel(ability, spellNames, professions));
      }
      continue;
    }
    if (!known.has(ability.ID)) {
      continue;
    }
    const differences = fieldChanges(before, ability, RECIPE_FIELD_NAMES).concat(
      reagentChanges(reagentCounts(oldReagents.get(before.Spell)), reagentCounts(currentReagents.get(ability.Spell)), itemNames)
    );
    if (differences.length > 0) {
      changes.changed.push(recipeLabel(ability, spellNames, professions) + ": " + differences.join(", "));
    }
  }
  for (const ability of oldAbilities.values()) {
    if (known.has(ability.ID) && !currentAbilities.has(ability.ID)) {
      changes.removed.push(recipeLabel(ability, oldSpellNames, professions));
    }
  }
  return changes;
}

function isGear(row: WagoRow): boolean {
  return row.InventoryType !== "0";
}

function itemLabel(row: WagoRow): string {
  return row.Display_lang + " (" + row.ID + ")";
}

export function itemChanges(old: GameFiles, current: GameFiles, knownItemIds: Set<string>): ChangeSet {
  const oldItems = rowsById(old.items, "ID");
  const currentItems = rowsById(current.items, "ID");
  const changes: ChangeSet = { changed: [], added: [], removed: [] };
  for (const item of currentItems.values()) {
    const before = oldItems.get(item.ID);
    if (before === undefined) {
      if (isGear(item)) {
        changes.added.push(itemLabel(item));
      }
      continue;
    }
    if (!knownItemIds.has(item.ID)) {
      continue;
    }
    const differences = fieldChanges(before, item, {});
    if (differences.length > 0) {
      changes.changed.push(itemLabel(item) + ": " + differences.join(", "));
    }
  }
  for (const item of oldItems.values()) {
    if (knownItemIds.has(item.ID) && !currentItems.has(item.ID)) {
      changes.removed.push(itemLabel(item));
    }
  }
  return changes;
}

export function dataMismatches(current: GameFiles, recipes: Recipe[], levels: RecipeLevels): string[] {
  const professions = professionsBySkillLine(current.abilities, recipes);
  const spellNames = namesById(current.spellNames, "Name_lang");
  const itemNames = namesById(current.items, "Display_lang");
  const abilities = rowsById(current.abilities, "ID");
  const reagents = rowsById(current.reagents, "SpellID");
  const mismatches: string[] = [];
  for (const recipe of recipes) {
    const ability = abilities.get(recipeKey(recipe));
    if (ability === undefined) {
      mismatches.push(recipe.profession + " recipe " + recipe.id + ": not in the game files");
      continue;
    }
    const differences = levelChanges(levels[recipeKey(recipe)], ability).concat(
      reagentChanges(ourReagents(recipe), reagentCounts(reagents.get(ability.Spell)), itemNames)
    );
    if (differences.length > 0) {
      mismatches.push(recipeLabel(ability, spellNames, professions) + ": " + differences.join(", "));
    }
  }
  return mismatches;
}

function section(title: string, entries: string[]): string[] {
  if (entries.length === 0) {
    return [];
  }
  const lines = ["", title + " (" + entries.length + ")"];
  for (const entry of entries) {
    lines.push("  " + entry);
  }
  return lines;
}

export function changeLines(title: string, changes: ChangeSet): string[] {
  return section(title + " changed", changes.changed).concat(section(title + " new", changes.added), section(title + " removed", changes.removed));
}

async function gameFiles(build: string): Promise<GameFiles> {
  return { ...await gameRecipeFiles(build), reagents: await wagoTable("SpellReagents", build) };
}

function knownItemIds(): Set<string> {
  const ids = new Set(Object.keys(publicData("crafting-items.js", "FOREVER_CRAFTING_ITEMS")));
  for (const item of publicData("items.js", "FOREVER_ITEMS")) {
    ids.add(String(item.id));
  }
  return ids;
}

async function main(): Promise<void> {
  const builds = await wagoBuilds();
  const oldBuild = process.argv[2] ?? builds[1].version;
  const newBuild = process.argv[3] ?? builds[0].version;
  const recipes = publicData("recipes.js", "FOREVER_RECIPES");
  const old = await gameFiles(oldBuild);
  const current = await gameFiles(newBuild);
  const lines = ["Game files of Forever " + oldBuild + " → " + newBuild]
    .concat(changeLines("Recipes", recipeChanges(old, current, recipes)), changeLines("Items", itemChanges(old, current, knownItemIds())))
    .concat(section("Our data against " + newBuild + " (ours → game files)", dataMismatches(current, recipes, publicData("recipe-levels.js", "FOREVER_RECIPE_LEVELS"))));
  if (lines.length === 1) {
    lines.push("Nothing the planner uses changed, and our recipes match the game files.");
  }
  console.log(lines.join("\n"));
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error(error.message);
    process.exitCode = 1;
  });
}
