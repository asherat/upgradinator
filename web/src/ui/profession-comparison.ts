import { reactive } from "vue";
import { supplyInputs } from "../crafting-plan.ts";
import { entriesFor, keyedCache } from "../keyed-cache.ts";
import { COMPARED_SKILLS, levelingCosts } from "../profession-guide.ts";
import type { CraftCheck } from "../profession-recipes.ts";
import { anyPlayerSupply, currentPriceScope } from "./price-scope.ts";
import type { Recipe } from "../crafting-plan.ts";
import { state } from "../state.ts";
import type { Character } from "../types.ts";
import { PROFESSIONS, countsSalesOn, isSecondary, openPlanPath, professionChoices } from "./profession-page.ts";
import type { PlanPath } from "../types.ts";

interface ComparisonCell {
  key: number;
  copper: number;
  hasCost: boolean;
}

export interface ComparisonRow {
  key: string;
  name: string;
  cells: ComparisonCell[];
  choosable: boolean;
}

export const comparison = reactive({ scope: "", place: "", path: "easy" as PlanPath, rows: [] as ComparisonRow[] });

const COMPARED_PROFESSIONS = PROFESSIONS.filter(function isPrimary(name) {
  return !isSecondary(name);
});

export const COMPARED_RANGES = COMPARED_SKILLS.map(function rangeOf(skill) {
  return "1 → " + skill;
});

function ownCraftsOnly(profession: string): CraftCheck {
  return function canCraft(recipe: Recipe): boolean {
    return recipe.profession === profession;
  };
}

function comparisonRow(profession: string): ComparisonRow {
  const costs = levelingCosts(profession, ownCraftsOnly(profession), 0, countsSalesOn(comparison.path), anyPlayerSupply());
  return {
    key: profession,
    name: profession,
    cells: costs.map(function cellOf(cost, index) {
      return { key: COMPARED_SKILLS[index], copper: cost || 0, hasCost: cost !== null };
    }),
    choosable: false
  };
}

function fullCost(row: ComparisonRow): number {
  const last = row.cells[row.cells.length - 1];
  if (!last.hasCost) {
    return Infinity;
  }
  return last.copper;
}

export function compareRowsByCost(first: ComparisonRow, second: ComparisonRow): number {
  return fullCost(first) - fullCost(second);
}

const comparedRows = keyedCache<ComparisonRow[], PlanPath>();

function rowsOnPath(path: PlanPath): ComparisonRow[] {
  const entries = entriesFor(comparedRows, supplyInputs(anyPlayerSupply()));
  let rows = entries.get(path);
  if (rows === undefined) {
    rows = COMPARED_PROFESSIONS.map(comparisonRow).sort(compareRowsByCost);
    entries.set(path, rows);
  }
  return rows;
}

export function compareProfessions(): void {
  if (state.tsm === null || state.tsm.scope === null) {
    return;
  }
  const scope = currentPriceScope();
  comparison.path = openPlanPath();
  comparison.rows = rowsOnPath(comparison.path);
  comparison.scope = state.tsm.scope;
  comparison.place = scope.ruleset + " · " + scope.faction;
}

export function hideComparison(): void {
  comparison.rows = [];
}

export function refreshComparison(): void {
  if (comparison.rows.length > 0) {
    compareProfessions();
  }
}

export function comparisonNote(path: PlanPath): string {
  if (path === "profit") {
    return "minus what you'd get back selling what you make on the auction house";
  }
  return "minus what a vendor pays for what you make";
}

export function comparisonRows(character: Character | null): ComparisonRow[] {
  if (state.tsm === null || state.tsm.scope !== comparison.scope || comparison.path !== openPlanPath()) {
    return [];
  }
  const choices = professionChoices(character);
  return comparison.rows.map(function withChoice(row) {
    return {
      key: row.key,
      name: row.name,
      cells: row.cells,
      choosable: choices.some(function isOffered(choice) {
        return choice.name === row.name;
      })
    };
  });
}
