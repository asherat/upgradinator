import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import type { PlanCost } from "../../web/src/ui/gear-plan.ts";
import type { Snapshot } from "../../web/src/types.ts";

const shown: { cost: PlanCost | null } = reactive({ cost: null });

vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return {
    gearPlanView: function view() {
      return { snapshot: {} as Snapshot, hasPicks: true, hasUpgrades: true, cost: shown.cost, groups: [] };
    },
    canUndoEmptyPlan: function canUndo() {
      return false;
    },
    addBestUpgrades: function addBest() {
      return undefined;
    },
    emptyPlan: function empty() {
      return undefined;
    },
    undoEmptyPlan: function undo() {
      return undefined;
    }
  };
});

const GearPlan = (await import("../../web/src/components/GearPlan.vue")).default;

function mountPlan() {
  return mount(GearPlan, { global: { stubs: { MoneyAmount: true, PlanEntry: true } } });
}

test("the plan's cost shows the character's gold only when it is short, with the red coin like the professions sidebar", async function goldOnlyWhenShort() {
  shown.cost = { total: 50000, moneyWhenShort: null, hasUnpriced: false };
  const view = mountPlan();
  expect(view.find(".plan-cost").text()).toContain("Buying it all:");
  expect(view.find(".plan-cost").text()).not.toContain("you have");
  expect(view.find(".summary-gold-short").exists()).toBe(false);
  shown.cost = { total: 50000, moneyWhenShort: 30000, hasUnpriced: false };
  await view.vm.$nextTick();
  const line = view.find(".plan-cost .summary-gold-short");
  expect(line.exists()).toBe(true);
  expect(line.find(".upgrade-too-expensive").exists()).toBe(true);
  expect(line.text()).toContain("you have");
  expect(line.find("money-amount-stub").attributes("copper")).toBe("30000");
});

test("the plan's cost says so when a craft in it has no price yet", async function unpricedPart() {
  shown.cost = { total: 50000, moneyWhenShort: null, hasUnpriced: false };
  const view = mountPlan();
  expect(view.find(".plan-cost").text()).not.toContain("unpriced");
  shown.cost = { total: 50000, moneyWhenShort: null, hasUnpriced: true };
  await view.vm.$nextTick();
  expect(view.find(".plan-cost").text()).toContain("+ unpriced");
});
