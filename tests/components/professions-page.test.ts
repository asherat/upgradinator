import { beforeEach, expect, test, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";

type View = Record<string, unknown>;

const calls = vi.hoisted(function sharedCalls() {
  const log: unknown[][] = [];
  const controlsArguments: unknown[][] = [];
  const shared: { log: unknown[][]; controlsArguments: unknown[][]; openPath: string; form: Record<string, unknown>; plan: Record<string, unknown> | null; otherPlan: Record<string, unknown> | null; controls: Record<string, unknown>; busyKey: string; whileMaking: () => void; saving: Promise<void>; waitedFor: unknown[] } = { saving: Promise.resolve(), waitedFor: [], busyKey: "", whileMaking: function nothing() { return; }, log: log, controlsArguments: controlsArguments, openPath: "easy", form: {}, plan: null, otherPlan: null, controls: {} };
  return shared;
});

const guideForm = reactive({ profession: "Tailoring", from: 1, to: 300, usesCooldowns: false });

vi.mock("../../web/src/legacy.ts", function legacyMock() {
  return {};
});
vi.mock("../../web/src/ui/profession-page.ts", function professionPageMock() {
  return {
    chooseCharacter: function character(slug: string) { calls.log.push(["chooseCharacter", slug]); },
    choosePlanPath: function planPath(path: string) { calls.log.push(["choosePlanPath", path]); },
    chooseProfession: function profession(name: string) { calls.log.push(["chooseProfession", name]); },
    discardGuide: function discard(profession: string, path: string) { calls.log.push(["discardGuide", profession, path]); },
    guideForm: guideForm,
    makeGuide: function make(asked: unknown, path: string, isSecond?: boolean) {
      calls.log.push(["makeGuide", asked, path, isSecond]);
      calls.whileMaking();
      return calls.saving;
    },
    openPlanPath: function openPath() { return calls.openPath; },
    otherPlanPath: function otherPath(path: string) {
      if (path === "easy") {
        return "profit";
      }
      return "easy";
    },
    planAsked: function asked() { return Object.assign({}, guideForm); },
    professionFormView: function formView() { return calls.form; },
    remakeFromSkill: function remake(saved: unknown, from: number) {
      calls.log.push(["remakeFromSkill", saved, from]);
      return calls.saving;
    },
    skipRecipe: function skip(saved: unknown, recipeId: number) {
      calls.log.push(["skipRecipe", saved, recipeId]);
      return calls.saving;
    },
    switchRoutes: function routes(saved: unknown, choices: unknown) { calls.log.push(["switchRoutes", saved, choices]); },
    toggleBought: function bought(saved: unknown, key: string, isBought: boolean) { calls.log.push(["toggleBought", saved, key, isBought]); },
    toggleIgnoredCharacter: function ignored(saved: unknown, name: string) { calls.log.push(["toggleIgnoredCharacter", saved, name]); },
    togglePreps: function preps(saved: unknown, ticks: unknown) { calls.log.push(["togglePreps", saved, ticks]); },
    toggleSteps: function steps(saved: unknown, indexes: number[]) { calls.log.push(["toggleSteps", saved, indexes]); },
    toggleTask: function task(saved: unknown, key: string, done: boolean) { calls.log.push(["toggleTask", saved, key, done]); },
    undoNewPlan: function undo() { calls.log.push(["undoNewPlan"]); },
    unskipRecipe: function unskip(saved: unknown, recipeId: number) {
      calls.log.push(["unskipRecipe", saved, recipeId]);
      return calls.saving;
    }
  };
});
vi.mock("../../web/src/ui/profession-comparison.ts", function comparisonMock() {
  return {
    compareProfessions: function compare() { calls.log.push(["compareProfessions"]); },
    hideComparison: function hide() { calls.log.push(["hideComparison"]); },
    refreshComparison: function refresh() { calls.log.push(["refreshComparison"]); }
  };
});
vi.mock("../../web/src/ui/planning.ts", function planningMock() {
  return {
    planningLabel: function label(key: string, text: string) {
      if (key === calls.busyKey) {
        return "Making the plan…";
      }
      return text;
    },
    whilePlanning: function planning(key: string, work: () => unknown) {
      calls.log.push(["whilePlanning", key]);
      calls.waitedFor.push(work());
      return Promise.resolve();
    }
  };
});
vi.mock("../../web/src/ui/profession-checklist.ts", function checklistMock() {
  return {
    skipPlanningKey: function skipKey(recipeId: number) { return "skip:" + recipeId; }
  };
});
vi.mock("../../web/src/ui/profession-stage-rows.ts", function stageRowsMock() {
  return {
    otherPlanView: function otherPlan() { return calls.otherPlan; },
    planControlsView: function controls(plan: unknown, otherPlan: unknown) {
      calls.controlsArguments.push([plan, otherPlan]);
      return calls.controls;
    },
    professionPlanView: function plan() { return calls.plan; },
    toggleStageBought: function stageBought(saved: unknown, stage: unknown) { calls.log.push(["toggleStageBought", saved, stage]); }
  };
});

const ProfessionsPage = (await import("../../web/src/components/ProfessionsPage.vue")).default;

const STUBS = { DataStatusChip: true, FolderPermissionNotice: true, MissingDataNotices: true, ProfessionComparison: true, ProfessionPlanNotices: true, ProfessionPlanTabs: true, ProfessionGuideSidebar: true, ProfessionGuideStage: true };

const SAVED = { profession: "Tailoring", made: "the saved Tailoring plan" };
const FIRST_STAGE = { key: "stage-1", title: "Apprentice" };
const SECOND_STAGE = { key: "stage-2", title: "Journeyman" };
const ASKED = { profession: "Tailoring", from: 1, to: 300, usesCooldowns: false };
const ROUTE_CHOICES = { 4: { 2589: "craft" } };

function formFixture(): View {
  return {
    selectedSlug: "mira-stonebrook",
    characters: [{ slug: "mira-stonebrook", name: "Mira Stonebrook" }, { slug: "doran-kettleby", name: "Doran Kettleby" }],
    professions: [{ name: "Tailoring", label: "Tailoring (112)" }, { name: "Cooking", label: "Cooking" }],
    maxFrom: 299,
    maxTo: 300,
    makeDisabled: false,
    makeLabel: "Make a plan",
    hasNoPrices: false,
    perksLine: ""
  };
}

function controlsFixture(): View {
  return {
    showsTabs: false,
    tabs: [],
    hasComparison: false,
    comparedRows: [],
    comparedPlace: "",
    comparedNote: "",
    isMissingPlan: false,
    missingPlanText: "",
    missingPlanLabel: "Make this plan",
    freshPlanLabel: "Make a new plan",
    busy: false,
    hasSkippedRecipes: false,
    skippedRecipes: [],
    removedPlan: ""
  };
}

function planFixture(): View {
  return {
    saved: SAVED,
    summary: { title: "Tailoring 112 → 300", total: 450000, moneyBack: 120000, stuck: "" },
    made: "Made 3 Dec, 14:02",
    newPlan: null,
    routeSaving: null,
    undoesNewPlan: false,
    stages: [FIRST_STAGE, SECOND_STAGE],
    showsStageTotals: true,
    stillToBuy: 330000,
    crafterMoney: 250000,
    shopping: [],
    otherCharacters: [],
    bank: []
  };
}

beforeEach(function resetPage() {
  calls.log.length = 0;
  calls.controlsArguments.length = 0;
  calls.waitedFor.length = 0;
  calls.openPath = "easy";
  calls.form = formFixture();
  calls.plan = null;
  calls.otherPlan = null;
  calls.controls = controlsFixture();
  calls.whileMaking = function nothing() { return; };
  Object.assign(guideForm, { profession: "Tailoring", from: 1, to: 300, usesCooldowns: false });
});

function page() {
  return mount(ProfessionsPage, { global: { stubs: STUBS } });
}

function pageWithPlan() {
  calls.plan = planFixture();
  return page();
}

function textOf(wrapper: { text: () => string }): string {
  return wrapper.text();
}

test("the form lists your characters and professions with the selected ones chosen", function formChoices() {
  const selects = page().findAll<HTMLSelectElement>(".guide-form select");
  expect(selects[0].findAll("option").map(textOf)).toEqual(["Mira Stonebrook", "Doran Kettleby"]);
  expect(selects[0].element.value).toBe("mira-stonebrook");
  expect(selects[1].findAll("option").map(textOf)).toEqual(["Tailoring (112)", "Cooking"]);
  expect(selects[1].element.value).toBe("Tailoring");
});

test("picking another character switches to it, and picking another profession switches the profession", async function formSelects() {
  const selects = page().findAll(".guide-form select");
  await selects[0].setValue("doran-kettleby");
  expect(calls.log).toEqual([["chooseCharacter", "doran-kettleby"]]);
  await selects[1].setValue("Cooking");
  expect(calls.log).toEqual([["chooseCharacter", "doran-kettleby"], ["chooseProfession", "Cooking"]]);
});

test("the skill range, capped by the form, and the cooldown tick box fill in the form", async function skillRange() {
  const view = page();
  const from = view.find("input[aria-label='From skill']");
  const to = view.find("input[aria-label='To skill']");
  expect(from.attributes("max")).toBe("299");
  expect(to.attributes("max")).toBe("300");
  await from.setValue("75");
  await to.setValue("225");
  await view.find(".guide-options input[type='checkbox']").setValue(true);
  expect(guideForm.from).toBe(75);
  expect(guideForm.to).toBe(225);
  expect(guideForm.usesCooldowns).toBe(true);
});

test("the perk ranks the addon read show under the form only when there are any", function perksLine() {
  expect(page().find(".guide-options .muted").exists()).toBe(false);
  calls.form.perksLine = "Working Overtime 2 · Bartering 1";
  expect(page().find(".guide-options .muted").text()).toBe("Working Overtime 2 · Bartering 1");
});

test("Make a plan makes the open tab's plan first and then the other tab's as the second plan", async function makesBothPlans() {
  const view = page();
  const button = view.find(".guide-form button.primary");
  expect(button.text()).toBe("Make a plan");
  await button.trigger("click");
  await flushPromises();
  expect(calls.log).toEqual([["whilePlanning", "form"], ["makeGuide", ASKED, "easy", undefined], ["whilePlanning", "tab:profit"], ["makeGuide", ASKED, "profit", true]]);
});

test("the second plan is for what the form asked at the click, also when the form changes while the first is made", async function secondPlanAsAsked() {
  calls.whileMaking = function chooseCooking() {
    guideForm.profession = "Cooking";
  };
  await page().find(".guide-form button.primary").trigger("click");
  await flushPromises();
  expect(calls.log).toEqual([["whilePlanning", "form"], ["makeGuide", ASKED, "easy", undefined], ["whilePlanning", "tab:profit"], ["makeGuide", ASKED, "profit", true]]);
});

test("Make new plans with the auction house tab open makes that one first and the vendor one second", async function makesOpenTabFirst() {
  calls.openPath = "profit";
  calls.form.makeLabel = "Make new plans";
  const view = page();
  const button = view.find(".guide-form button.primary");
  expect(button.text()).toBe("Make new plans");
  await button.trigger("click");
  await flushPromises();
  expect(calls.log).toEqual([["whilePlanning", "form"], ["makeGuide", ASKED, "profit", undefined], ["whilePlanning", "tab:easy"], ["makeGuide", ASKED, "easy", true]]);
});

test("every button that makes a plan keeps the buttons off until that plan is saved", async function waitsForEveryPlan() {
  Object.assign(calls.controls, { isMissingPlan: true, hasSkippedRecipes: true, skippedRecipes: [{ recipeId: 3840, name: "Heavy Woolen Gloves", separator: "", undoLabel: "Undo" }] });
  calls.plan = Object.assign(planFixture(), { newPlan: { from: 140, text: "" } });
  const view = page();
  await view.find(".guide-form button.primary").trigger("click");
  await view.find(".guide-missing-plan button").trigger("click");
  await view.find(".crafting-list-column > p.muted button").trigger("click");
  view.findComponent({ name: "ProfessionPlanNotices" }).vm.$emit("freshPlan");
  view.findComponent({ name: "ProfessionGuideStage" }).vm.$emit("skipRecipe", 3840);
  await flushPromises();
  expect(calls.waitedFor.map(function isThePlan(waited) { return waited === calls.saving; })).toEqual([true, true, true, true, true, true]);
});

test("Compare professions compares them as planning work and makes no plan", async function compares() {
  await page().find(".guide-form button.link").trigger("click");
  expect(calls.log).toEqual([["whilePlanning", "compare"], ["compareProfessions"]]);
});

test("Compare professions says it's working while it compares", function comparingLabel() {
  expect(page().find(".guide-form button.link").text()).toBe("Compare professions");
  calls.busyKey = "compare";
  expect(page().find(".guide-form button.link").text()).toBe("Making the plan…");
  calls.busyKey = "";
});

test("the make button is off while the form can't make a plan, and Compare professions without prices", function disabledButtons() {
  const ready = page();
  expect(ready.find<HTMLButtonElement>(".guide-form button.primary").element.disabled).toBe(false);
  expect(ready.find<HTMLButtonElement>(".guide-form button.link").element.disabled).toBe(false);
  calls.form.makeDisabled = true;
  const busy = page();
  expect(busy.find<HTMLButtonElement>(".guide-form button.primary").element.disabled).toBe(true);
  expect(busy.find<HTMLButtonElement>(".guide-form button.link").element.disabled).toBe(false);
  calls.form.makeDisabled = false;
  calls.form.hasNoPrices = true;
  const priceless = page();
  expect(priceless.find<HTMLButtonElement>(".guide-form button.primary").element.disabled).toBe(false);
  expect(priceless.find<HTMLButtonElement>(".guide-form button.link").element.disabled).toBe(true);
});

test("without a plan the page shows no tabs, comparison, missing-plan panel, notice or plan", function emptyPage() {
  const view = page();
  expect(view.findComponent({ name: "ProfessionPlanTabs" }).exists()).toBe(false);
  expect(view.findComponent({ name: "ProfessionComparison" }).exists()).toBe(false);
  expect(view.find(".guide-missing-plan").exists()).toBe(false);
  expect(view.find("#removed-plan-notice").exists()).toBe(false);
  expect(view.find(".crafting-layout").exists()).toBe(false);
  expect(calls.controlsArguments).toEqual([[null, null]]);
});

test("the tabs and notices are worked out from the open plan and the other tab's totals", function controlsInputs() {
  calls.otherPlan = { total: 510000, moneyBack: 300000 };
  pageWithPlan();
  expect(calls.controlsArguments).toHaveLength(1);
  expect(calls.controlsArguments[0][0]).toBe(calls.plan);
  expect(calls.controlsArguments[0][1]).toBe(calls.otherPlan);
});

test("choosing a tab opens that plan and prices the comparison for it", function tabChosen() {
  const tabs = [{ path: "easy", open: true }, { path: "profit", open: false }];
  Object.assign(calls.controls, { showsTabs: true, tabs: tabs });
  const planTabs = page().findComponent({ name: "ProfessionPlanTabs" });
  expect(planTabs.props("tabs")).toEqual(tabs);
  planTabs.vm.$emit("choose", "profit");
  expect(calls.log).toEqual([["choosePlanPath", "profit"], ["refreshComparison"]]);
});

test("the comparison shows its rows, picks the profession you choose and hides on request", function comparison() {
  const rows = [{ profession: "Leatherworking" }, { profession: "Blacksmithing" }];
  Object.assign(calls.controls, { hasComparison: true, comparedRows: rows, comparedPlace: "Normal Horde", comparedNote: "Counting vendor sales only" });
  const compared = page().findComponent({ name: "ProfessionComparison" });
  expect(compared.props()).toEqual({ rows: rows, place: "Normal Horde", note: "Counting vendor sales only" });
  compared.vm.$emit("choose", "Blacksmithing");
  expect(calls.log).toEqual([["chooseProfession", "Blacksmithing"]]);
  compared.vm.$emit("hide");
  expect(calls.log).toEqual([["chooseProfession", "Blacksmithing"], ["hideComparison"]]);
});

test("a tab without a plan says so and its button makes only that tab's plan", async function missingPlan() {
  calls.openPath = "profit";
  Object.assign(calls.controls, { isMissingPlan: true, missingPlanText: "There's no \"Use the auction house\" plan for these skills yet.", missingPlanLabel: "Make this plan" });
  const panel = page().find(".guide-missing-plan");
  expect(panel.find("p").text()).toBe("There's no \"Use the auction house\" plan for these skills yet.");
  expect(panel.find("button").text()).toBe("Make this plan");
  await panel.find("button").trigger("click");
  expect(calls.log).toEqual([["whilePlanning", "tab:profit"], ["makeGuide", ASKED, "profit", undefined]]);
});

test("the missing-plan button is off while the form can't make a plan", function missingPlanDisabled() {
  calls.controls.isMissingPlan = true;
  expect(page().find<HTMLButtonElement>(".guide-missing-plan button").element.disabled).toBe(false);
  calls.form.makeDisabled = true;
  expect(page().find<HTMLButtonElement>(".guide-missing-plan button").element.disabled).toBe(true);
});

test("after a plan is removed a notice says so and its Undo brings the plan back", async function removedPlan() {
  calls.controls.removedPlan = "Tailoring plan removed.";
  const notice = page().find("#removed-plan-notice");
  expect(notice.attributes("role")).toBe("status");
  expect(notice.text()).toContain("Tailoring plan removed.");
  expect(notice.find("button").text()).toBe("Undo");
  await notice.find("button").trigger("click");
  expect(calls.log.map(function nameOf(call) { return call[0]; })).toEqual(["undoNewPlan"]);
});

test("a plan shows its title, when it was made, and a stuck warning only when it is stuck", function planHeading() {
  const view = pageWithPlan();
  expect(view.find(".crafting-list-column h2").text()).toBe("Tailoring 112 → 300");
  expect(view.find(".crafting-list-column h2 + p").text()).toBe("Made 3 Dec, 14:02");
  expect(view.find(".verdict-bad").exists()).toBe(false);
  calls.plan = planFixture();
  Object.assign(calls.plan.summary as View, { stuck: "No recipe can be learned from 290." });
  expect(page().find(".verdict-bad").text()).toBe("No recipe can be learned from 290.");
});

test("the plan notices get the plan's hints and the busy state", function noticesProps() {
  calls.plan = planFixture();
  const routeSaving = { text: "Another way saves 4g", choices: ROUTE_CHOICES };
  const newPlan = { text: "A new plan saves 12g", from: 140 };
  Object.assign(calls.plan, { undoesNewPlan: true, routeSaving: routeSaving, newPlan: newPlan });
  Object.assign(calls.controls, { busy: true, freshPlanLabel: "Making the plan…" });
  const notices = page().findComponent({ name: "ProfessionPlanNotices" });
  expect(notices.props()).toEqual({ undoesNewPlan: true, routeSaving: routeSaving, newPlan: newPlan, busy: true, freshPlanLabel: "Making the plan…" });
});

test("the plan notices' Undo takes back the new plan", function noticesUndo() {
  pageWithPlan().findComponent({ name: "ProfessionPlanNotices" }).vm.$emit("undo");
  expect(calls.log).toEqual([["undoNewPlan"]]);
});

test("the plan notices' Switch changes the saved plan's routes to the cheaper ones", function noticesSwitch() {
  pageWithPlan().findComponent({ name: "ProfessionPlanNotices" }).vm.$emit("switchRoutes", ROUTE_CHOICES);
  expect(calls.log).toEqual([["switchRoutes", SAVED, ROUTE_CHOICES]]);
  expect(calls.log[0][1]).toBe(SAVED);
  expect(calls.log[0][2]).toBe(ROUTE_CHOICES);
});

test("the new-plan hint's button remakes the saved plan from the skill the hint names", function noticesFreshPlan() {
  calls.plan = planFixture();
  calls.plan.newPlan = { text: "A new plan saves 12g", from: 140 };
  page().findComponent({ name: "ProfessionPlanNotices" }).vm.$emit("freshPlan");
  expect(calls.log).toEqual([["whilePlanning", "hint"], ["remakeFromSkill", SAVED, 140]]);
  expect(calls.log[1][1]).toBe(SAVED);
});

test("without a new-plan hint nothing is remade", function noHintNoRemake() {
  pageWithPlan().findComponent({ name: "ProfessionPlanNotices" }).vm.$emit("freshPlan");
  expect(calls.log).toEqual([]);
});

test("every stage of the plan is shown in order, with totals only when the plan says so", function stages() {
  const shown = pageWithPlan().findAllComponents({ name: "ProfessionGuideStage" });
  expect(shown.map(function stageOf(stage) { return stage.props("stage"); })).toEqual([FIRST_STAGE, SECOND_STAGE]);
  expect(shown.map(function totalsOf(stage) { return stage.props("showsTotals"); })).toEqual([true, true]);
  calls.plan = planFixture();
  Object.assign(calls.plan, { stages: [FIRST_STAGE], showsStageTotals: false });
  expect(page().findComponent({ name: "ProfessionGuideStage" }).props("showsTotals")).toBe(false);
});

test("ticking a step ticks those steps of the saved plan", function stepToggled() {
  pageWithPlan().findComponent({ name: "ProfessionGuideStage" }).vm.$emit("toggleStep", [3, 4]);
  expect(calls.log).toEqual([["toggleSteps", SAVED, [3, 4]]]);
  expect(calls.log[0][1]).toBe(SAVED);
});

test("ticking a first craft ticks those parts of the saved plan", function prepsToggled() {
  const ticks = [{ step: 2, itemId: 2996 }, { step: 5, itemId: 2996 }];
  pageWithPlan().findComponent({ name: "ProfessionGuideStage" }).vm.$emit("togglePreps", ticks);
  expect(calls.log).toEqual([["togglePreps", SAVED, ticks]]);
  expect(calls.log[0][2]).toBe(ticks);
});

test("ticking a material marks it bought or not bought in the saved plan", function materialToggled() {
  const stage = pageWithPlan().findComponent({ name: "ProfessionGuideStage" });
  stage.vm.$emit("toggleBought", "0:2589", true);
  stage.vm.$emit("toggleBought", "0:2320", false);
  expect(calls.log).toEqual([["toggleBought", SAVED, "0:2589", true], ["toggleBought", SAVED, "0:2320", false]]);
});

test("ticking a checklist line ticks that task of the saved plan", function taskToggled() {
  pageWithPlan().findComponent({ name: "ProfessionGuideStage" }).vm.$emit("toggleTask", "learn:3840", true);
  expect(calls.log).toEqual([["toggleTask", SAVED, "learn:3840", true]]);
});

test("ticking a whole shopping list ticks the buys of the stage it belongs to", function stageToggled() {
  const shown = pageWithPlan().findAllComponents({ name: "ProfessionGuideStage" });
  shown[1].vm.$emit("toggleAll");
  shown[0].vm.$emit("toggleAll");
  expect(calls.log).toEqual([["toggleStageBought", SAVED, SECOND_STAGE], ["toggleStageBought", SAVED, FIRST_STAGE]]);
  expect(calls.log[0][2]).toBe(SECOND_STAGE);
  expect(calls.log[1][2]).toBe(FIRST_STAGE);
});

test("skipping a recipe remakes the saved plan without it, under that recipe's planning key", function recipeSkipped() {
  pageWithPlan().findComponent({ name: "ProfessionGuideStage" }).vm.$emit("skipRecipe", 3840);
  expect(calls.log).toEqual([["whilePlanning", "skip:3840"], ["skipRecipe", SAVED, 3840]]);
  expect(calls.log[1][1]).toBe(SAVED);
});

test("skipped recipes are listed above the stages, each with a button that brings it back", async function skippedRecipes() {
  Object.assign(calls.controls, { hasSkippedRecipes: true, skippedRecipes: [{ recipeId: 3840, name: "Heavy Woolen Gloves", separator: "", undoLabel: "Undo" }, { recipeId: 3855, name: "Spidersilk Boots", separator: ", ", undoLabel: "Making the plan…" }] });
  const view = pageWithPlan();
  const line = view.findAll(".crafting-list-column > p.muted")[1];
  expect(line.text()).toBe("Skipped: Heavy Woolen Gloves Undo, Spidersilk Boots Making the plan…");
  const buttons = line.findAll("button");
  expect(buttons.map(textOf)).toEqual(["Undo", "Making the plan…"]);
  await buttons[1].trigger("click");
  expect(calls.log).toEqual([["whilePlanning", "undo:3855"], ["unskipRecipe", SAVED, 3855]]);
  await buttons[0].trigger("click");
  expect(calls.log.slice(2)).toEqual([["whilePlanning", "undo:3840"], ["unskipRecipe", SAVED, 3840]]);
});

test("a plan without skipped recipes has no skipped line, and the undo buttons are off while a plan is being made", function skippedLineStates() {
  expect(pageWithPlan().text()).not.toContain("Skipped:");
  Object.assign(calls.controls, { hasSkippedRecipes: true, skippedRecipes: [{ recipeId: 3840, name: "Heavy Woolen Gloves", separator: "", undoLabel: "Undo" }] });
  expect(pageWithPlan().find<HTMLButtonElement>(".crafting-list-column > p.muted button").element.disabled).toBe(false);
  calls.controls.busy = true;
  expect(pageWithPlan().find<HTMLButtonElement>(".crafting-list-column > p.muted button").element.disabled).toBe(true);
});

test("Remove this plan removes the open tab's plan of the chosen profession, but not while a plan is being made", async function removesPlan() {
  calls.openPath = "profit";
  guideForm.profession = "Cooking";
  const button = pageWithPlan().find(".crafting-list-column > div > button");
  expect(button.text()).toBe("Remove this plan");
  await button.trigger("click");
  expect(calls.log).toEqual([["discardGuide", "Cooking", "profit"]]);
  calls.controls.busy = true;
  expect(pageWithPlan().find<HTMLButtonElement>(".crafting-list-column > div > button").element.disabled).toBe(true);
});

test("the sidebar gets the plan's totals, and unticking a character there leaves it out of the saved plan", function sidebar() {
  calls.plan = planFixture();
  const shopping = [{ itemId: 2589, count: 40 }];
  const otherCharacters = [{ name: "Doran Kettleby", ignored: false }];
  const bank = [{ itemId: 2592, count: 12 }];
  Object.assign(calls.plan, { shopping: shopping, otherCharacters: otherCharacters, bank: bank });
  const sidebar = page().findComponent({ name: "ProfessionGuideSidebar" });
  expect(sidebar.props()).toEqual({ title: "Tailoring 112 → 300", total: 450000, moneyBack: 120000, stillToBuy: 330000, crafterMoney: 250000, shopping: shopping, otherCharacters: otherCharacters, bank: bank });
  sidebar.vm.$emit("toggleCharacter", "Doran Kettleby");
  expect(calls.log).toEqual([["toggleIgnoredCharacter", SAVED, "Doran Kettleby"]]);
  expect(calls.log[0][1]).toBe(SAVED);
});
