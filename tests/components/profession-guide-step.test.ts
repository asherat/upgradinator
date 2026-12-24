import { beforeEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ProfessionGuideStep from "../../web/src/components/ProfessionGuideStep.vue";
import MoneyAmount from "../../web/src/components/MoneyAmount.vue";
import type { StepMoneyBackView } from "../../web/src/ui/profession-step-rows.ts";

beforeEach(function setGlobals() {
  window.FOREVER_CRAFTING_ITEMS = {};
  window.FOREVER_RECIPE_NAMES = { 1: "Green Silk Pack" };
});

function step(moneyBack: StepMoneyBackView | null, firstBatch = "") {
  return mount(ProfessionGuideStep, {
    props: {
      step: { recipeId: 1, itemId: 100, from: 170, to: 180, crafts: 17, unitCost: 0, cost: 91375, color: "yellow", reagents: [] },
      from: 170, craftsText: "about 17×", craftsHint: "", firstBatch: firstBatch, firstBatchHint: "Buy for 14 crafts first", bar: { background: "", title: "", name: "", ranges: [], sureText: "" }, done: false, keep: "", uses: "", moneyBack: moneyBack, cooldown: "", recipe: { title: "", titleClass: "", subtitle: "", lines: [] }, materialTree: []
    },
    global: { stubs: { ProfessionGuideSkillBar: true, CraftingItemLabel: true, ComparisonTooltip: true, ProfessionGuideMaterialTree: true, MoneyAmount: true } }
  });
}

test("a step with money back shows its net on the right, with cost, money back and the details on hover", function stepNetOnRight() {
  const view = step({ total: 89516, label: "Money back (auction house)", net: 1859, detail: "17 × about 52s 66c: auction house 56s 1c after the cut, sells 87%, vendor 30s", hover: "Cost 9g 13s 75c · Money back (auction house) 8g 95s 16c · Net 18s 59c\n17 × about 52s 66c: auction house 56s 1c after the cut, sells 87%, vendor 30s" });
  const net = view.find(".guide-step-net");
  expect(net.text()).toBe("net");
  expect(net.find("money-amount-stub").attributes("copper")).toBe("1859");
  expect(net.attributes("title")).toContain("Money back (auction house) 8g 95s 16c");
  expect(net.attributes("title")).toContain("sells 87%");
});

test("a step that earns money shows it as money back, in green", function stepEarns() {
  const earning = step({ total: 112000, label: "Money back (vendor)", net: -21306, detail: "", hover: "" }).find(".guide-step-net");
  expect(earning.find(".gain-positive").text()).toBe("+ back");
  expect(earning.text()).not.toContain("net");
  expect(earning.find("money-amount-stub").attributes("copper")).toBe("21306");
  const costing = step({ total: 89516, label: "Money back (vendor)", net: 1859, detail: "", hover: "" });
  expect(costing.find(".guide-step-net .gain-positive").exists()).toBe(false);
});

test("a step bought in two batches says how many to buy for first, with how it works on hover", function stepFirstBatch() {
  const batch = step(null, "14 first").find(".guide-step-batch");
  expect(batch.text()).toBe("· 14 first");
  expect(batch.attributes("title")).toBe("Buy for 14 crafts first");
  expect(step(null).find(".guide-step-batch").exists()).toBe(false);
});

test("a step without money back shows only its cost", function stepCostOnly() {
  const view = step(null);
  expect(view.find(".guide-step-net").exists()).toBe(false);
  expect(view.find(".guide-step-cost money-amount-stub").attributes("copper")).toBe("91375");
});

test("an amount below zero gets one minus sign", function oneMinus() {
  const view = mount(MoneyAmount, { props: { copper: -1635839 } });
  expect(view.findAll(".money-sign")).toHaveLength(1);
  expect(view.text()).toContain("minus 163g 58s 39c");
  expect(view.text()).not.toContain("-");
});

test("a step's Skip asks to plan without its recipe", async function skipsStep() {
  const view = step(null);
  const skip = view.find("button.guide-step-skip");
  expect(skip.text()).toBe("Skip");
  await skip.trigger("click");
  expect(view.emitted("skipRecipe")).toEqual([[1]]);
});
