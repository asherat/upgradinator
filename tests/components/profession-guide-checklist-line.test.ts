import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import type { LessonRow, SkipNote } from "../../web/src/ui/profession-checklist.ts";
import ProfessionGuideChecklistLine from "../../web/src/components/ProfessionGuideChecklistLine.vue";
import { planning } from "../../web/src/ui/planning.ts";

function patternLine(skipNote: SkipNote | null) {
  const pattern: LessonRow = { key: 7, itemId: 5633, patternItemId: 13492, name: "Great Rage Potion", where: "from skill 186", cost: 1800, hasCost: true, source: { text: "", lines: [] }, skipNote: skipNote, fromVendor: false, heldBy: null };
  return mount(ProfessionGuideChecklistLine, {
    props: { line: { key: "Expert:pattern:7", tick: "task", done: false, label: "Buy and learn", labelStart: "Buy and learn", person: "", personClass: "", labelEnd: "", note: "", items: [], hasCost: true, hasPrice: true, cost: 1800, postage: 0, pattern: pattern } },
    global: { stubs: { CraftingItemLabel: true, MoneyAmount: true, RecipeSourceLines: true } }
  });
}

test("a pattern says what skipping it does to the plan, and Skip asks for the plan without it", async function skipAsksForPlan() {
  const view = patternLine({ text: "the plan costs ", copper: 12000, after: " more" });
  const skip = view.find(".guide-check-skip");
  expect(skip.text()).toBe("Skip this pattern: the plan costs  more");
  expect(skip.find("money-amount-stub").attributes("copper")).toBe("12000");
  await skip.find("button").trigger("click");
  expect(view.emitted("skipPattern")).toEqual([[7]]);
});

test("a pattern from a plan made before skip costs shows only Skip", function oldPlanSkipOnly() {
  const view = patternLine(null);
  expect(view.find(".guide-check-skip").text()).toBe("Skip this pattern");
});

test("while skipping a pattern makes the plan again, its button says so, its note hides and other skips wait", async function skipWhilePlanning() {
  planning.busy = true;
  planning.key = "skip:7";
  try {
    const view = patternLine({ text: "the plan costs ", copper: 12000, after: " more" });
    const button = view.find(".guide-check-skip button");
    expect(button.text()).toBe("Making the plan…");
    expect(button.attributes("disabled")).toBeDefined();
    expect(view.find(".guide-check-skip").text()).toBe("Making the plan…");
    planning.key = "skip:8";
    await view.vm.$nextTick();
    expect(button.text()).toBe("Skip this pattern");
    expect(button.attributes("disabled")).toBeDefined();
    expect(view.find(".guide-check-skip").text()).toBe("Skip this pattern: the plan costs  more");
  } finally {
    planning.busy = false;
    planning.key = "";
  }
});

test("a pattern the plan can't do without says where the plan stops", function planStops() {
  const view = patternLine({ text: "the plan stops at 205 without it", copper: null, after: "" });
  expect(view.find(".guide-check-skip").text()).toBe("Skip this pattern: the plan stops at 205 without it");
  expect(view.find(".guide-check-skip money-amount-stub").exists()).toBe(false);
});

test("a pattern shows the item it makes, linked to the pattern", function patternItem() {
  const label = patternLine(null).find("crafting-item-label-stub");
  expect(label.attributes("itemid")).toBe("5633");
  expect(label.attributes("linkitemid")).toBe("13492");
});

test("a line shows what it is given below its text", function lineSlot() {
  const view = mount(ProfessionGuideChecklistLine, {
    props: { line: { key: "Expert:first:3:4377", tick: "task", done: false, label: "First craft", labelStart: "First craft", person: "", personClass: "", labelEnd: "", note: "no skill", items: [], hasCost: false, hasPrice: false, cost: 0, postage: 0, pattern: null } },
    slots: { default: "<ul class=\"material-tree\"><li>Heavy Stone</li></ul>" }
  });
  expect(view.find("li > .material-tree").text()).toBe("Heavy Stone");
});
