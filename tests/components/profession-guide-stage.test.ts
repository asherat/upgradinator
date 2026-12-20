import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import type { StageRow } from "../../web/src/ui/profession-stage-rows.ts";
import ProfessionGuideStage from "../../web/src/components/ProfessionGuideStage.vue";

function stage(finished: boolean, progress: string): StageRow {
  return {
    key: "Apprentice", title: "Apprentice (1–75)", training: "", cost: 0, moneyBack: 0, salesBack: 0, runningTotal: 0,
    steps: [], requirements: [], hasRequirements: false, groups: [], craftNumber: 1, craftLook: { icon: "", nameClass: "" }, craftName: "Test Hero",
    progress: progress, finished: finished, materials: [], hasMaterials: false, taking: [], altCrafts: [], allBought: false, tickAllLabel: "Tick all",
    stillToBuy: 0, exportName: "Tailoring Apprentice", toBuy: [], hasToBuy: false, routeSaving: null
  } as StageRow;
}

function mounted(entry: StageRow) {
  return mount(ProfessionGuideStage, {
    props: { stage: entry, showsTotals: false },
    global: { stubs: { ClassIcon: true, MoneyAmount: true, ProfessionGuideChecklistGroup: true, ProfessionGuideChecklistLine: true, ProfessionGuideLearnStep: true, ProfessionGuideMaterialTree: true, ProfessionGuidePrepStep: true, ProfessionGuideStep: true, RecipeSourceLines: true } }
  });
}

test("a finished stage folds to its heading with a chevron and keeps its title and count", function finishedStageFolds() {
  const view = mounted(stage(true, "12 of 12 done"));
  const details = view.find("details.guide-stage");
  expect(details.exists()).toBe(true);
  expect(details.attributes("open")).toBeUndefined();
  const heading = details.find("summary.guide-stage-header");
  expect(heading.find(".guide-stage-chevron").exists()).toBe(true);
  expect(heading.find("h2").text()).toBe("Apprentice (1–75)");
  expect(heading.find(".guide-stage-progress").text()).toBe("12 of 12 done");
});

test("clicking a folded stage's heading opens it, and clicking again folds it", async function clickOpensStage() {
  const view = mounted(stage(true, "12 of 12 done"));
  const details = view.find("details.guide-stage");
  (details.element as HTMLDetailsElement).open = true;
  await details.trigger("toggle");
  expect((details.element as HTMLDetailsElement).open).toBe(true);
  expect(details.find(".guide-steps").exists()).toBe(true);
  (details.element as HTMLDetailsElement).open = false;
  await details.trigger("toggle");
  expect((details.element as HTMLDetailsElement).open).toBe(false);
});

test("a stage that isn't finished stays open and has no chevron", function unfinishedStageOpen() {
  const view = mounted(stage(false, "3 of 15 done"));
  expect(view.find("details").exists()).toBe(false);
  expect(view.find("section.guide-stage .guide-stage-header").exists()).toBe(true);
  expect(view.find(".guide-stage-chevron").exists()).toBe(false);
});

test("a stage whose materials are now cheaper another way says so once, and Switch hands over the choices", async function routeSavingLine() {
  expect(mounted(stage(false, "0 of 4 done")).find(".guide-route-saving").exists()).toBe(false);
  const entry = Object.assign(stage(false, "0 of 4 done"), { routeSaving: { text: "Prices moved: crafting 2 materials yourself now saves 1g 20s.", choices: { 2840: "craft", 3576: "craft" } } });
  const view = mounted(entry as StageRow);
  const line = view.find(".guide-route-saving");
  expect(line.text()).toContain("Prices moved: crafting 2 materials yourself now saves 1g 20s.");
  await line.find("button").trigger("click");
  expect(view.emitted("switchRoutes")).toEqual([[{ 2840: "craft", 3576: "craft" }]]);
});
