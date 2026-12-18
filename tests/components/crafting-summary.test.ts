import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PlanTotals } from "../../web/src/crafting-plan.ts";

const shared = vi.hoisted(function sharedState() {
  const calls: unknown[][] = [];
  const summary = {
    hasLearning: false,
    shopping: [] as unknown[],
    hasNoShopping: true,
    hasShopping: false,
    shoppingExport: [] as unknown[],
    taking: [] as unknown[],
    hasTaking: false,
    crafters: [] as unknown[],
    hasCrafters: false,
    useInventory: true,
    isLocked: false,
    missingInventoryText: "",
    inventoryCharacters: [] as unknown[]
  };
  return { calls: calls, summary: summary, start: Object.assign({}, summary) };
});

vi.mock("../../web/src/ui/crafting-page.ts", function craftingPageMock() {
  return {
    craftingSummaryView: function summaryView() { return shared.summary; },
    includeCharacter: function include(name: string, isIncluded: boolean) { shared.calls.push(["include", name, isIncluded]); },
    useInventory: function use(isUsed: boolean) { shared.calls.push(["inventory", isUsed]); }
  };
});

const CraftingSummary = (await import("../../web/src/components/CraftingSummary.vue")).default;

beforeEach(function resetSummary() {
  shared.calls.length = 0;
  Object.assign(shared.summary, shared.start);
});

function totals(total: number, missing: boolean): PlanTotals {
  return { shopping: [], taking: [], professions: [], total: total, missing: missing };
}

function summary(planTotals: PlanTotals, learning: number) {
  return mount(CraftingSummary, { props: { totals: planTotals, learning: learning }, global: { stubs: { CraftingItemLabel: true, MoneyAmount: true, ShoppingCopyButtons: true } } });
}

test("the total says what you'll spend, marks unpriced parts and adds recipes to learn only when there are any", function totalPanel() {
  let view = summary(totals(1500, true), 0);
  expect(view.find("#crafting-total").text()).toBe("Gold you'll spend:  + unpriced");
  expect(view.text()).not.toContain("Plus recipes to learn");
  shared.summary.hasLearning = true;
  view = summary(totals(1500, false), 5000);
  expect(view.find("#crafting-total").text()).toBe("Gold you'll spend:");
  expect(view.text()).toContain("Plus recipes to learn");
});

test("the shopping list prices each line and where to buy it, says when one has no price, and when there's nothing to buy", function shoppingList() {
  expect(summary(totals(0, false), 0).find("#shopping-list").text()).toBe("Nothing to buy.");
  Object.assign(shared.summary, {
    hasNoShopping: false,
    hasShopping: true,
    shopping: [
      { key: 2318, itemId: 2318, quantity: " ×4", hasPrice: true, cost: 200, where: " auction house" },
      { key: 7082, itemId: 7082, quantity: " ×2", hasPrice: false, cost: 0, where: "" }
    ]
  });
  const view = summary(totals(200, true), 0);
  const rows = view.findAll("#shopping-list .summary-row");
  expect(rows.map(function textOf(row) { return row.text(); })).toEqual(["×4 auction house", "×2no price"]);
  expect(view.find("shopping-copy-buttons-stub").exists()).toBe(true);
});

test("what to take from your characters and who can craft show only when there is any", function takingAndCrafters() {
  expect(summary(totals(0, false), 0).find("#take-list").exists()).toBe(false);
  Object.assign(shared.summary, {
    hasTaking: true,
    taking: [{ key: "Pell|2318", itemId: 2318, count: " ×3", places: "3 in bags" }],
    hasCrafters: true,
    crafters: [{ profession: "Alchemy", names: "none of your characters", classes: "summary-value verdict-bad" }]
  });
  const view = summary(totals(0, false), 0);
  expect(view.find("#take-list").text()).toBe("×33 in bags");
  expect(view.find("#crafter-list .verdict-bad").text()).toBe("none of your characters");
});

test("the inventory switches report what changed, and characters can't be ticked while inventory is off", async function inventorySwitches() {
  Object.assign(shared.summary, { useInventory: false, isLocked: true, inventoryCharacters: [{ key: "Pell", name: "Pell", label: " Pell ", money: 1500, included: true }] });
  let view = summary(totals(0, false), 0);
  expect(view.find<HTMLInputElement>("#inventory-characters input").element.disabled).toBe(true);
  await view.find("#use-inventory").setValue(true);
  Object.assign(shared.summary, { useInventory: true, isLocked: false });
  view = summary(totals(0, false), 0);
  await view.find("#inventory-characters input").setValue(false);
  expect(shared.calls).toEqual([["inventory", true], ["include", "Pell", false]]);
});

test("without saved bags the options say how to get them", function missingInventory() {
  shared.summary.missingInventoryText = "Connect your WoW folder to use what your characters have.";
  expect(summary(totals(0, false), 0).find("#inventory-characters").text()).toBe("Connect your WoW folder to use what your characters have.");
});
