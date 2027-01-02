import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { planNodeOf, planOf } from "../helpers/plan-nodes.ts";

interface Verdict {
  isForSale: boolean;
  readyMade: number;
  hasSaving: boolean;
  saving: number;
  hasLoss: boolean;
  loss: number;
}

const shared = vi.hoisted(function sharedState() {
  const calls: unknown[][] = [];
  const entry = {
    quantityId: "crafting-quantity-2",
    quantity: "3",
    moves: { upDisabled: false, downDisabled: true, showsMoves: true },
    isCrafted: true,
    verdict: { isForSale: true, readyMade: 1000, hasSaving: true, saving: 780, hasLoss: false, loss: 0 },
    requirements: { recipes: [] as unknown[], bindOnPickup: [] as unknown[], craftedIsBindOnPickup: false }
  };
  return { calls: calls, entry: entry, remove: function nothingLeaves() { return undefined; } };
});

vi.mock("../../web/src/ui/crafting-page.ts", function craftingPageMock() {
  return {
    craftingEntryView: function entryView() { return shared.entry; },
    changeQuantity: function change(index: number, value: string) {
      shared.calls.push(["quantity", index, value]);
      shared.entry.quantity = String(Math.max(1, Number(value)));
    },
    removeEntry: function remove(index: number) { shared.calls.push(["remove", index]); shared.remove(); },
    swapEntries: function swap(first: number, second: number) { shared.calls.push(["swap", first, second]); }
  };
});

const CraftingEntry = (await import("../../web/src/components/CraftingEntry.vue")).default;

const STUBS = { CraftingItemHover: true, CraftingItemLabel: true, PlanTreeNode: true, RecipeSourceLines: true, MoneyAmount: true };

beforeEach(function resetEntry() {
  shared.calls.length = 0;
  shared.entry.quantity = "3";
  shared.entry.isCrafted = true;
  shared.entry.moves = { upDisabled: false, downDisabled: true, showsMoves: true };
  shared.entry.requirements = { recipes: [], bindOnPickup: [], craftedIsBindOnPickup: false };
});

function entry(verdict: Verdict, missingPrice?: boolean) {
  shared.entry.verdict = verdict;
  const plan = planOf(planNodeOf({ itemId: 5000, quantity: 3, cost: 220, missingPrice: Boolean(missingPrice) }), verdict.readyMade);
  return mount(CraftingEntry, { props: { plan: plan, index: 2, moveUp: 1, moveDown: null }, global: { stubs: STUBS } });
}

function amounts(view: ReturnType<typeof entry>): (string | undefined)[] {
  return view.find(".crafting-verdict").findAll("money-amount-stub").map(function copperOf(stub) { return stub.attributes("copper"); });
}

test("a craft cheaper than buying it says what it costs, the ready-made price and what crafting saves", function verdictSaving() {
  const view = entry({ isForSale: true, readyMade: 1000, hasSaving: true, saving: 780, hasLoss: false, loss: 0 });
  expect(view.find(".crafting-verdict").text()).toBe("Your plan costs  · ready-made  · Crafting saves");
  expect(amounts(view)).toEqual(["220", "1000", "780"]);
  expect(view.find(".verdict-good").exists()).toBe(true);
});

test("a craft dearer than buying it says by how much buying is cheaper", function verdictLoss() {
  const view = entry({ isForSale: true, readyMade: 200, hasSaving: false, saving: 0, hasLoss: true, loss: 20 });
  expect(view.find(".verdict-bad").text()).toBe("Buying it is cheaper by");
  expect(amounts(view)).toEqual(["220", "200", "20"]);
});

test("a craft nobody has listed says it isn't for sale ready-made, and an unpriced part is marked", function verdictNotForSale() {
  const view = entry({ isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 }, true);
  expect(view.find(".crafting-verdict").text()).toBe("Your plan costs  + unpriced. Not for sale ready-made right now.");
});

test("an item that needs no crafting shows no verdict", function noVerdictWhenBought() {
  shared.entry.isCrafted = false;
  expect(entry({ isForSale: true, readyMade: 1000, hasSaving: false, saving: 0, hasLoss: false, loss: 0 }).find(".crafting-verdict").exists()).toBe(false);
});

test("each requirement is a row: a known recipe names who knows it, an unknown one its cost and sources", function requirementRows() {
  shared.entry.requirements = {
    recipes: [
      { key: "recipe-1", profession: "Leatherworking recipe: ", itemId: 5000, knownBy: "Pell knows this recipe", source: null, learnCost: null },
      { key: "recipe-2", profession: "Leatherworking recipe: ", itemId: 5001, knownBy: "", source: { text: "", lines: [] }, learnCost: 5000 }
    ],
    bindOnPickup: [{ key: "bind-7082", itemId: 7082, text: " ×3 bind on pickup: gather or craft it on the crafting character" }],
    craftedIsBindOnPickup: true
  };
  const rows = entry({ isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 }).findAll(".requirement");
  expect(rows).toHaveLength(4);
  expect(rows[0].find(".requirement-met").text()).toBe("(Pell knows this recipe)");
  expect(rows[1].find(".requirement-missing").text()).toBe("·  to learn");
  expect(rows[1].find("recipe-source-lines-stub").exists()).toBe(true);
  expect(rows[2].text()).toBe("×3 bind on pickup: gather or craft it on the crafting character");
  expect(rows[3].text()).toBe("Bind on pickup: the character who crafts it keeps it.");
});

test("an amount the list can't use is replaced in the box by the one it uses", async function showsUsedAmount() {
  shared.entry.quantity = "1";
  const field = entry({ isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 }).find<HTMLInputElement>("#crafting-quantity-2");
  for (const typed of ["0", "-3", ""]) {
    field.element.value = typed;
    await field.trigger("change");
    expect(field.element.value).toBe("1");
  }
});

test("the move buttons swap with the craft above or below, and Remove and the amount report this entry", async function entryActions() {
  const view = entry({ isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 });
  const moves = view.findAll(".crafting-move button");
  expect(moves.map(function disabledOf(button) { return button.attributes("disabled") !== undefined; })).toEqual([false, true]);
  await moves[0].trigger("click");
  const quantity = view.find<HTMLInputElement>("#crafting-quantity-2");
  expect(quantity.element.value).toBe("3");
  quantity.element.value = "5";
  await quantity.trigger("change");
  await view.find("button.link").trigger("click");
  expect(shared.calls).toEqual([["swap", 2, 1], ["quantity", 2, "5"], ["remove", 2]]);
});

test("a craft that can't move has no move buttons", function noMoves() {
  shared.entry.moves = { upDisabled: true, downDisabled: true, showsMoves: false };
  expect(entry({ isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 }).find(".crafting-move").exists()).toBe(false);
});

test("after Remove the keyboard goes on at the next craft, and at the search once none is left", async function keepsKeyboardPlace() {
  const verdict = { isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 };
  const search = document.createElement("input");
  search.id = "crafting-search";
  const places = [document.createElement("div"), document.createElement("div")];
  document.body.append(search, ...places);
  const views = places.map(function mountAt(place) {
    return mount(CraftingEntry, { attachTo: place, props: { plan: planOf(planNodeOf({ itemId: 5000, quantity: 3, cost: 220, missingPrice: false }), verdict.readyMade), index: 0, moveUp: null, moveDown: null }, global: { stubs: STUBS } });
  });
  const second = views[1].find<HTMLElement>(".crafting-entry-remove").element;
  for (const view of views) {
    shared.remove = function leaves() { view.unmount(); return undefined; };
    await view.find(".crafting-entry-remove").trigger("click");
    await nextTick();
    if (view === views[0]) {
      expect(document.activeElement).toBe(second);
    }
  }
  expect(document.activeElement).toBe(search);
  search.remove();
});
