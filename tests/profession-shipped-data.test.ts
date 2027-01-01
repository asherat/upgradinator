import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, tsmPrices } from "./helpers/fixtures.ts";
import { collectNodes } from "../web/src/crafting-plan.ts";
import type { PlanNode, Recipe, Supply } from "../web/src/crafting-plan.ts";
import { buildGuide } from "../web/src/profession-guide.ts";
import type { Guide } from "../web/src/profession-guide.ts";
import type { CrafterContext, PlannedStep } from "../web/src/profession-plan.ts";
import { recipeLevels, skillUpChance, stepName } from "../web/src/profession-recipes.ts";
import type { CraftCheck } from "../web/src/profession-recipes.ts";
import { planStages } from "../web/src/profession-stages.ts";
import type { AuctionPrices } from "../web/src/price-source.ts";
import { currentSupply } from "../web/src/ui/price-scope.ts";
import { state } from "../web/src/state.ts";
import { runDataScripts } from "../tools/local-wow-folder.ts";

const PROFESSIONS = ["Alchemy", "Blacksmithing", "Cooking", "Enchanting", "Engineering", "First Aid", "Leatherworking", "Tailoring"];
const STARTING_SKILLS = [1, 75, 150, 225];
const HIGHEST_SKILL = 300;
const MADE_UP_PRICES = [{ spread: 2003, craftedMarkup: 1 }, { spread: 541, craftedMarkup: 4 }];

type MadeUpPrices = (typeof MADE_UP_PRICES)[number];

function madeItemId(recipe: Recipe): number | null {
  return recipe.itemId;
}

function pricesOf(madeUp: MadeUpPrices): AuctionPrices["prices"] {
  const prices: AuctionPrices["prices"] = {};
  const made = new Set(window.FOREVER_RECIPES.map(madeItemId));
  for (const key of Object.keys(window.FOREVER_CRAFTING_ITEMS)) {
    const itemId = Number(key);
    const price = 100 + itemId * madeUp.spread % 3000;
    if (made.has(itemId)) {
      prices[itemId] = auction(price * madeUp.craftedMarkup);
    } else if (!window.FOREVER_CRAFTING_ITEMS[itemId].bindOnPickup) {
      prices[itemId] = auction(price);
    }
  }
  return prices;
}

function shippedSupply(madeUp: MadeUpPrices): Supply {
  resetPlanner();
  runDataScripts(["recipes.js", "crafting-items.js", "recipe-levels.js", "training-costs.js", "tools.js", "craft-products.js", "stack-sizes.js", "vendor-stock.js", "later-items.js", "item-scan.js"]);
  state.tsm = tsmPrices({ prices: pricesOf(madeUp), scope: "Normal-Horde" });
  return currentSupply();
}

function isTaughtBy(guide: Guide, recipeId: number, skill: number, before: number): boolean {
  const levels = recipeLevels(recipeId);
  return levels !== null && levels[0] <= skill && guide.lessons.some(function teaches(lesson) {
    return lesson.recipeId === recipeId && lesson.learnAt < before;
  });
}

function hasCooldown(recipeId: number): boolean {
  return window.FOREVER_RECIPES.some(function isOnCooldown(recipe) {
    return recipe.id === recipeId && Boolean(recipe.cooldown);
  });
}

function stepProblems(guide: Guide): string[] {
  const problems: string[] = [];
  let skill = guide.from;
  for (const step of guide.steps) {
    const name = stepName(step.recipeId, step.itemId) + " " + step.from + "-" + step.to;
    const levels = recipeLevels(step.recipeId);
    if (step.from !== skill || step.to <= step.from) {
      problems.push(name + " doesn't follow on skill " + skill);
    }
    if (!isTaughtBy(guide, step.recipeId, step.from, step.from + 1)) {
      problems.push(name + " can't be learned by its first skill");
    }
    if (levels === null || skillUpChance(levels, step.to - 1, 0) <= 0) {
      problems.push(name + " is grey before it ends");
    }
    if (hasCooldown(step.recipeId)) {
      problems.push(name + " has a cooldown");
    }
    skill = step.to;
  }
  if (skill !== (guide.stuckAt ?? guide.to)) {
    problems.push("the steps end at " + skill);
  }
  return problems;
}

function craftedParts(planned: PlannedStep): Recipe[] {
  function nodesOf(plan: { root: PlanNode }): PlanNode[] {
    return collectNodes(plan.root, []);
  }
  return planned.plans.concat(planned.laterPlans).flatMap(nodesOf).flatMap(function craftedRecipe(node) {
    if (node.recipe === null || node.craftCount === 0) {
      return [];
    }
    return [node.recipe];
  });
}

function partProblems(guide: Guide, supply: Supply): string[] {
  const context: CrafterContext = { name: "Test Hero", skill: guide.from, trainedTo: 0, knownRecipeIds: [], canCraft: ownCraftsOf(guide.profession), crafterElsewhere: noCrafter, ignoredCharacters: [] };
  const problems: string[] = [];
  for (const stage of planStages({ createdAt: 0, guide: guide, doneSteps: [], boughtMaterials: [] }, context, supply)) {
    for (const planned of stage.steps) {
      for (const recipe of craftedParts(planned)) {
        const name = stepName(recipe.id, recipe.itemId) + " for " + stepName(planned.step.recipeId, planned.step.itemId) + " at " + planned.step.from;
        if (recipe.profession !== guide.profession || !isTaughtBy(guide, recipe.id, planned.step.from, planned.step.to)) {
          problems.push(name + " is crafted before it is learned");
        }
        if (recipe.cooldown) {
          problems.push(name + " has a cooldown");
        }
      }
    }
  }
  return problems;
}

function ownCraftsOf(profession: string): CraftCheck {
  return function isOwnCraft(recipe: Recipe): boolean {
    return recipe.profession === profession;
  };
}

function noCrafter(): null {
  return null;
}

test("every plan over the shipped recipes has steps and parts the player can make by then, with no gaps, grey recipes or cooldowns", function shippedPlansHold() {
  const problems: string[] = [];
  for (const madeUp of MADE_UP_PRICES) {
    const supply = shippedSupply(madeUp);
    for (const profession of PROFESSIONS) {
      for (const from of STARTING_SKILLS) {
        const guide = buildGuide(profession, from, HIGHEST_SKILL, { knownRecipeIds: [], canCraft: ownCraftsOf(profession), ownedTools: [] }, supply);
        for (const problem of stepProblems(guide).concat(partProblems(guide, supply))) {
          problems.push(profession + " from " + from + ": " + problem);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});
