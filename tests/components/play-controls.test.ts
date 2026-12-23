import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { ChoiceGroupView } from "../../web/src/ui/play-controls.ts";

interface Shown {
  playstyle: ChoiceGroupView;
  goldLimit: string;
  money: number | null;
  spec: { label: string; iconUrl: string };
  gearFor: ChoiceGroupView | null;
  feralForm: ChoiceGroupView | null;
}

const calls = vi.hoisted(function sharedCalls() {
  const playstyles: string[] = [];
  const goldLimits: string[] = [];
  const specs: string[] = [];
  const forms: string[] = [];
  const shared: { playstyles: string[]; goldLimits: string[]; specs: string[]; forms: string[]; view: unknown } = { playstyles: playstyles, goldLimits: goldLimits, specs: specs, forms: forms, view: null };
  return shared;
});

vi.mock("../../web/src/ui/play-controls.ts", function playControlsMock() {
  return {
    playControlsView: function view() { return calls.view; },
    choosePlaystyle: function playstyle(value: string) { calls.playstyles.push(value); },
    changeGoldLimit: function goldLimit(value: string) { calls.goldLimits.push(value); },
    chooseGearFor: function gearFor(value: string) { calls.specs.push(value); },
    chooseFeralForm: function feralForm(value: string) { calls.forms.push(value); }
  };
});

const PlayControls = (await import("../../web/src/components/PlayControls.vue")).default;

function oneSpecView(): Shown {
  return {
    playstyle: { choices: [{ value: "questing", label: "Questing" }, { value: "dungeons", label: "Dungeons" }], selected: "questing" },
    goldLimit: "",
    money: null,
    spec: { label: "Arms", iconUrl: "https://icons.example.test/arms.jpg" },
    gearFor: null,
    feralForm: null
  };
}

function druidView(): Shown {
  const view = oneSpecView();
  view.spec = { label: "Feral (cat)", iconUrl: "https://icons.example.test/cat.jpg" };
  view.gearFor = { choices: [{ value: "feral", label: "Main: Feral", iconUrl: "https://icons.example.test/cat.jpg" }, { value: "restoration", label: "Off: Restoration", iconUrl: "https://icons.example.test/resto.jpg" }], selected: "feral" };
  view.feralForm = { choices: [{ value: "cat", label: "Cat", iconUrl: "https://icons.example.test/cat.jpg" }, { value: "bear", label: "Bear", iconUrl: "https://icons.example.test/bear.jpg" }], selected: "bear" };
  return view;
}

beforeEach(function resetCalls() {
  calls.playstyles.length = 0;
  calls.goldLimits.length = 0;
  calls.specs.length = 0;
  calls.forms.length = 0;
  calls.view = oneSpecView();
});

function controls(shown: Shown | null) {
  calls.view = shown;
  return mount(PlayControls, { global: { stubs: { MoneyAmount: true } } });
}

function checkedValues(view: ReturnType<typeof controls>, name: string): string[] {
  const checked: string[] = [];
  for (const input of view.findAll("input[name=\"" + name + "\"]")) {
    const element = input.element as HTMLInputElement;
    if (element.checked) {
      checked.push(element.value);
    }
  }
  return checked;
}

test("without a character there are no controls", function nothingWithoutCharacter() {
  const view = controls(null);
  expect(view.find("fieldset").exists()).toBe(false);
  expect(view.find("input").exists()).toBe(false);
  expect(view.text()).toBe("");
});

test("Where you play offers Questing and Dungeons with the saved one chosen, and picking the other changes it", async function playstyle() {
  const view = controls(oneSpecView());
  expect(view.findAll("fieldset legend").map(function textOf(legend) { return legend.text(); })).toEqual(["Where you play", "Gear for"]);
  const labels = view.findAll("#playstyle-choices label.choice");
  expect(labels.map(function textOf(label) { return label.text(); })).toEqual(["Questing", "Dungeons"]);
  expect(checkedValues(view, "playstyle")).toEqual(["questing"]);
  await view.find("input[name=\"playstyle\"][value=\"dungeons\"]").setValue(true);
  expect(calls.playstyles).toEqual(["dungeons"]);
  expect(calls.specs).toEqual([]);
  expect(calls.forms).toEqual([]);
});

test("the character's gold shows only when the addon saved it", function money() {
  expect(controls(oneSpecView()).find(".pane-money").exists()).toBe(false);
  const rich = oneSpecView();
  rich.money = 336831;
  const view = controls(rich);
  expect(view.find(".pane-money").text()).toBe("You have");
  expect(view.find(".pane-money money-amount-stub").attributes("copper")).toBe("336831");
  const broke = oneSpecView();
  broke.money = 0;
  expect(controls(broke).find(".pane-money money-amount-stub").attributes("copper")).toBe("0");
});

test("the gold limit is empty with no limit, shows a saved one, and typing changes it", async function goldLimit() {
  const input = controls(oneSpecView()).find("#gold-limit");
  expect((input.element as HTMLInputElement).value).toBe("");
  expect(input.attributes("placeholder")).toBe("no limit");
  expect(input.attributes("aria-label")).toBe("Max gold per upgrade");
  expect(input.attributes("min")).toBe("0");
  const limited = oneSpecView();
  limited.goldLimit = "25";
  const view = controls(limited);
  expect(view.find(".gold-limit").text()).toBe("Max per upgradeg");
  expect((view.find("#gold-limit").element as HTMLInputElement).value).toBe("25");
  await view.find("#gold-limit").setValue("40");
  await view.find("#gold-limit").setValue("");
  expect(calls.goldLimits).toEqual(["40", ""]);
});

test("a character with one spec shows it with its icon, and no choice", function oneSpec() {
  const view = controls(oneSpecView());
  expect(view.find("#gear-for-choices").exists()).toBe(false);
  expect(view.find("#feral-form-choices").exists()).toBe(false);
  expect(view.find(".pane-spec").text()).toBe("Arms");
  expect(view.find(".pane-spec img.choice-icon").attributes("src")).toBe("https://icons.example.test/arms.jpg");
});

test("a spec without an icon shows only its name", function specWithoutIcon() {
  const plain = oneSpecView();
  plain.spec = { label: "Arms", iconUrl: "" };
  const view = controls(plain);
  expect(view.find(".pane-spec").text()).toBe("Arms");
  expect(view.find(".pane-spec img").exists()).toBe(false);
});

test("a character with two specs picks which one to gear for", async function gearFor() {
  const view = controls(druidView());
  expect(view.find(".pane-spec").exists()).toBe(false);
  const labels = view.findAll("#gear-for-choices label.choice");
  expect(labels.map(function textOf(label) { return label.text(); })).toEqual(["Main: Feral", "Off: Restoration"]);
  expect(labels[1].find("img.choice-icon").attributes("src")).toBe("https://icons.example.test/resto.jpg");
  expect(checkedValues(view, "gear-for")).toEqual(["feral"]);
  await view.find("input[name=\"gear-for\"][value=\"restoration\"]").setValue(true);
  expect(calls.specs).toEqual(["restoration"]);
  expect(calls.playstyles).toEqual([]);
  expect(calls.forms).toEqual([]);
});

test("a feral druid also picks cat or bear", async function feralForm() {
  const view = controls(druidView());
  const labels = view.findAll("#feral-form-choices label.choice");
  expect(labels.map(function textOf(label) { return label.text(); })).toEqual(["Cat", "Bear"]);
  expect(checkedValues(view, "feral-form")).toEqual(["bear"]);
  await view.find("input[name=\"feral-form\"][value=\"cat\"]").setValue(true);
  expect(calls.forms).toEqual(["cat"]);
  expect(calls.specs).toEqual([]);
});

test("a feral druid with one spec keeps the spec line above cat and bear", function feralOneSpec() {
  const feral = druidView();
  feral.gearFor = null;
  const view = controls(feral);
  expect(view.find("#gear-for-choices").exists()).toBe(false);
  expect(view.find(".pane-spec").text()).toBe("Feral (cat)");
  expect(view.findAll("#feral-form-choices input").length).toBe(2);
});
