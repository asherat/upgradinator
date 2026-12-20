import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ProfessionPlanNotices from "../../web/src/components/ProfessionPlanNotices.vue";
import type { NewPlanHint } from "../../web/src/ui/profession-page.ts";
import type { RouteSaving } from "../../web/src/ui/profession-stage-rows.ts";

interface NoticeProps {
  undoesNewPlan: boolean;
  routeSaving: RouteSaving | null;
  newPlan: NewPlanHint | null;
  busy: boolean;
  freshPlanLabel: string;
}

function notices(props: Partial<NoticeProps>) {
  return mount(ProfessionPlanNotices, { props: Object.assign({ undoesNewPlan: false, routeSaving: null, newPlan: null, busy: false, freshPlanLabel: "Make it" }, props) });
}

test("a plan with nothing new to say shows no lines", function noNotices() {
  expect(notices({}).findAll("p")).toHaveLength(0);
});

test("the Switch line says what moved, and a click passes on the ways to switch", async function switchLine() {
  const choices = { 0: { 2996: "craft" as const }, 1: { 2996: "ah" as const } };
  const view = notices({ routeSaving: { text: "Prices moved: getting 1 material another way now saves 9g.", choices: choices } });
  const line = view.find(".guide-route-saving");
  expect(line.text()).toBe("Prices moved: getting 1 material another way now saves 9g. Switch");
  await line.find("button").trigger("click");
  expect(view.emitted("switchRoutes")).toEqual([[choices]]);
});

test("the new-plan line offers a fresh plan, held back while a plan is being made", async function newPlanLine() {
  const view = notices({ newPlan: { from: 120, text: "A new plan from 120 would cost about 3g less with today's prices, counting the money back." } });
  const line = view.find(".guide-new-plan");
  expect(line.text()).toBe("A new plan from 120 would cost about 3g less with today's prices, counting the money back. Make it");
  await line.find("button").trigger("click");
  expect(view.emitted("freshPlan")).toEqual([[]]);
  expect(notices({ newPlan: { from: 120, text: "A new plan." }, busy: true }).find(".guide-new-plan button").attributes("disabled")).toBeDefined();
});

test("after a new plan, Undo puts the old one back", async function undoLine() {
  const view = notices({ undoesNewPlan: true });
  const line = view.find(".undo-notice");
  expect(line.attributes("role")).toBe("status");
  expect(line.text()).toBe("Made a new plan. Undo");
  await line.find("button").trigger("click");
  expect(view.emitted("undo")).toEqual([[]]);
});
