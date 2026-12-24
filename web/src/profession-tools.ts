import "./legacy.ts";
import type { Recipe } from "./crafting-plan.ts";

export interface ToolCategory {
  name: string;
  type: number;
  mask: number;
  itemId: number | null;
}

export interface Tools {
  categories: Record<string, ToolCategory>;
  items: Record<string, number>;
}

export function toolCategory(categoryId: number): ToolCategory {
  return window.FOREVER_TOOLS.categories[categoryId];
}

export function toolCategoryOfItem(itemId: number): number | undefined {
  return window.FOREVER_TOOLS.items[itemId];
}

export function isToolItem(itemId: number): boolean {
  return toolCategoryOfItem(itemId) !== undefined;
}

export function toolsFirst<Row>(rows: Row[], itemIdOf: (row: Row) => number): Row[] {
  function isATool(row: Row): boolean {
    return isToolItem(itemIdOf(row));
  }
  function isNotATool(row: Row): boolean {
    return !isATool(row);
  }
  return rows.filter(isATool).concat(rows.filter(isNotATool));
}

function toolCovers(have: number, need: number): boolean {
  const owned = toolCategory(have);
  const wanted = toolCategory(need);
  return owned.type === wanted.type && (owned.mask & wanted.mask) === wanted.mask;
}

export function missingTools(recipe: Recipe, obtained: number[]): number[] {
  return (recipe.tools || []).filter(function isMissing(need) {
    return !obtained.some(function covers(have) {
      return toolCovers(have, need);
    });
  });
}

export function missingToolsCost(recipe: Recipe, obtained: number[], toolCosts: Map<number, number>): number | null {
  let total = 0;
  for (const need of missingTools(recipe, obtained)) {
    const price = toolCosts.get(need);
    if (price === undefined) {
      return null;
    }
    total += price;
  }
  return total;
}
