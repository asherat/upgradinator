import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import MaterialChoiceButtons from "../../web/src/components/MaterialChoiceButtons.vue";
import type { MaterialChoice } from "../../web/src/ui/material-choice.ts";

const HAVE: MaterialChoice = { mode: "own", label: "Have ", iconPath: "M0 0", pressed: true, classes: "mode-button mode-button-recommended", showsMoney: false, copper: 0, text: "3" };
const AUCTION: MaterialChoice = { mode: "ah", label: "AH ", iconPath: "M1 1", pressed: false, classes: "mode-button", showsMoney: true, copper: 200, text: "" };
const CRAFT: MaterialChoice = { mode: "craft", label: "Craft · Pell ", iconPath: "M2 2", pressed: false, classes: "mode-button", showsMoney: false, copper: 0, text: "?" };

function buttons(choices: MaterialChoice[]) {
  return mount(MaterialChoiceButtons, { props: { choices: choices }, global: { stubs: { MoneyAmount: true } } });
}

test("each way to get a material is a button with its icon, the pressed one marked, the planner's pick outlined", function choiceButtons() {
  const view = buttons([HAVE, AUCTION, CRAFT]);
  const found = view.findAll("button");
  expect(found.map(function pressedOf(button) { return button.attributes("aria-pressed"); })).toEqual(["true", "false", "false"]);
  expect(found[0].classes()).toContain("mode-button-recommended");
  expect(found[1].classes()).not.toContain("mode-button-recommended");
  expect(found[1].find("path").attributes("d")).toBe("M1 1");
  expect(found[0].text()).toBe("Have 3");
  expect(found[1].find("money-amount-stub").attributes("copper")).toBe("200");
  expect(found[2].text()).toBe("Craft · Pell ?");
});

test("clicking a way reports its mode", async function choosesMode() {
  const view = buttons([HAVE, AUCTION]);
  await view.findAll("button")[1].trigger("click");
  expect(view.emitted("choose")).toEqual([["ah"]]);
});

test("a material with no way to get it shows no buttons at all", function noChoices() {
  expect(buttons([]).find(".mode-buttons").exists()).toBe(false);
});
