import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { planNodeOf } from "../helpers/plan-nodes.ts";

const calls = vi.hoisted(function sharedCalls() {
  const chosen: [number, string][] = [];
  return { chosen: chosen };
});

vi.mock("../../web/src/ui/crafting-page.ts", async function craftingPageMock(importOriginal) {
  const actual = await importOriginal<typeof import("../../web/src/ui/crafting-page.ts")>();
  return Object.assign({}, actual, { chooseMode: function choose(itemId: number, mode: string) { calls.chosen.push([itemId, mode]); } });
});

const PlanTreeNode = (await import("../../web/src/components/PlanTreeNode.vue")).default;

const LEATHER = 2318;
const THREAD = 2320;

beforeEach(function resetCalls() {
  calls.chosen.length = 0;
});

function tree() {
  const leather = planNodeOf({ itemId: LEATHER, quantity: 4, available: 3, mode: "own", ownUsed: 3, buyQuantity: 1, buyOffer: { price: 50, where: "auction house" }, cost: 50, auctionTotal: 200 });
  const thread = planNodeOf({ itemId: THREAD, quantity: 2, buyQuantity: 2, buyOffer: { price: 10, where: "vendor" }, cost: 20, vendorTotal: 20, auctionTotal: 10 });
  const root = planNodeOf({ itemId: 5000, quantity: 1, mode: "craft", craftCount: 1, recipe: { id: 1, profession: "Leatherworking", itemId: 5000, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2]] }, canCraft: true, recommended: "craft", children: [leather, thread], cost: 70, missingPrice: true, craftTotal: 70 });
  return mount(PlanTreeNode, { props: { node: root }, global: { stubs: { CraftingItemLabel: true, MoneyAmount: true } } });
}

test("a craft shows its amount, what the plan does and each material under it", function treeRows() {
  const view = tree();
  const rows = view.findAll(".tree-row");
  expect(rows).toHaveLength(3);
  expect(rows[0].find(".tree-quantity").text()).toBe("×1");
  expect(view.findAll(".tree-explanation").map(function textOf(line) { return line.text(); })).toEqual(["craft 1×", "use 3 you have · buy 1 from the auction house", "buy 2 from the vendor"]);
  expect(rows[0].text()).toContain("+ unpriced");
});

test("a material's buttons show how to get what your characters don't have, the plan's way pressed and priced for that", function treeChoices() {
  const leatherButtons = tree().findAll(".tree-row")[1].findAll("button");
  expect(leatherButtons.map(function labelOf(button) { return [button.text(), button.attributes("aria-pressed"), button.find("money-amount-stub").attributes("copper")]; })).toEqual([["AH", "true", "50"]]);
});

test("the craft itself keeps Have among its buttons", function rootKeepsHave() {
  const rootButtons = tree().findAll(".tree-row")[0].findAll("button");
  expect(rootButtons.map(function labelOf(button) { return button.text(); })).toEqual(["Craft"]);
  const held = planNodeOf({ itemId: 5000, quantity: 1, available: 1, mode: "own", ownUsed: 1, canCraft: true, recommended: "craft", craftTotal: 70 });
  const view = mount(PlanTreeNode, { props: { node: held }, global: { stubs: { CraftingItemLabel: true, MoneyAmount: true } } });
  expect(view.findAll("button").map(function labelOf(button) { return [button.text(), button.attributes("aria-pressed")]; })).toEqual([["Have 1", "true"], ["Craft", "false"]]);
});

test("clicking a way to get a material chooses it for that material", async function treeChooses() {
  const view = tree();
  await view.findAll(".tree-row")[2].findAll("button")[1].trigger("click");
  expect(calls.chosen).toEqual([[THREAD, "ah"]]);
});
