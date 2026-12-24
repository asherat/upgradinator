import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ProfessionPlanTabs from "../../web/src/components/ProfessionPlanTabs.vue";
import type { PlanPath } from "../../web/src/types.ts";
import type { PlanTab } from "../../web/src/ui/profession-stage-rows.ts";

function tab(path: PlanPath, title: string, open: boolean, extra?: Partial<PlanTab>): PlanTab {
  return Object.assign({ path: path, title: title, open: open, hasPlan: true, busy: false, total: 269300, moneyBack: 29100, net: 240200, salesBack: 0, showsRisk: false, numbersTitle: "What the plan costs", sameAsEasy: false }, extra);
}

function tabs(list: PlanTab[]) {
  return mount(ProfessionPlanTabs, { props: { tabs: list }, global: { stubs: { MoneyAmount: true } } });
}

test("both plans sit side by side with the net first, then what each costs and pays back, and the open one is marked", async function tabsSideBySide() {
  const view = tabs([tab("easy", "Sell to vendors", true), tab("profit", "Use the auction house", false, { total: 514000, moneyBack: 450800, net: 63200, salesBack: 391200, showsRisk: true })]);
  const buttons = view.findAll("button");
  expect(buttons.map(function titleOf(button) { return button.find(".guide-tab-title").text(); })).toEqual(["Sell to vendors", "Use the auction house"]);
  expect(view.find("[role=tab], [role=tablist]").exists()).toBe(false);
  expect(view.find("[role=group]").attributes("aria-label")).toBe("Plan");
  expect(buttons[0].attributes("aria-pressed")).toBe("true");
  expect(buttons[0].classes()).toContain("guide-tab-open");
  expect(buttons[1].attributes("aria-pressed")).toBe("false");
  expect(buttons[0].find(".guide-tab-net money-amount-stub").attributes("copper")).toBe("240200");
  expect(buttons[0].find(".guide-tab-numbers").text()).toMatch(/^costs\s+· pays back$/);
  expect(buttons[0].find(".guide-tab-numbers").attributes("title")).toBe("What the plan costs");
  expect(buttons[0].findAll(".guide-tab-numbers money-amount-stub").map(function copperOf(stub) { return stub.attributes("copper"); })).toEqual(["269300", "29100"]);
  expect(buttons[0].find(".guide-tab-risk").exists()).toBe(false);
  expect(buttons[1].find(".guide-tab-risk").text()).toBe("of that needs auction house sales");
  expect(buttons[1].find(".guide-tab-risk money-amount-stub").attributes("copper")).toBe("391200");
  await buttons[1].trigger("click");
  expect(view.emitted("choose")).toEqual([["profit"]]);
});

test("a plan that earns gold says what comes back instead of a net below zero", function earningTab() {
  const net = tabs([tab("easy", "Sell to vendors", true, { total: 27200, moneyBack: 30927, net: -3727 })]).find(".guide-tab-net");
  expect(net.find(".gain-positive").text()).toBe("+ back");
  expect(net.text()).not.toContain("net");
  expect(net.find("money-amount-stub").attributes("copper")).toBe("3727");
});

test("a tab without a plan says so, and one being made says it's making the plan", function tabsWithoutPlan() {
  const view = tabs([tab("easy", "Sell to vendors", true, { hasPlan: false }), tab("profit", "Use the auction house", false, { hasPlan: false, busy: true })]);
  const heads = view.findAll(".guide-tab-head");
  expect(heads[0].text()).toMatch(/^Sell to vendors\s*No plan yet$/);
  expect(heads[1].text()).toMatch(/^Use the auction house\s*Making the plan…$/);
  expect(view.findAll(".guide-tab-numbers")).toHaveLength(0);
});

test("an auction house plan that is the same as the vendor plan says so instead of repeating the numbers", function sameAsEasyTab() {
  const view = tabs([tab("easy", "Sell to vendors", true), tab("profit", "Use the auction house", false, { sameAsEasy: true })]);
  const buttons = view.findAll("button");
  expect(buttons[1].find(".guide-tab-head").text()).toMatch(/^Use the auction house\s*same plan$/);
  expect(buttons[1].find(".guide-tab-numbers").text()).toBe("Nothing here sells for more on the auction house.");
  expect(buttons[1].find(".guide-tab-numbers money-amount-stub").exists()).toBe(false);
  expect(buttons[0].find(".guide-tab-net money-amount-stub").attributes("copper")).toBe("240200");
});
