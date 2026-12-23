import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { MaterialChoice } from "../../web/src/ui/material-choice.ts";
import type { MaterialTreeRow } from "../../web/src/ui/profession-step-rows.ts";
import type { Tooltip } from "../../web/src/ui/tooltip.ts";

const calls = vi.hoisted(function sharedCalls() {
  const chosen: { itemId: number; source: string }[] = [];
  return { chosen: chosen };
});

vi.mock("../../web/src/ui/profession-page.ts", function professionPageMock() {
  return {
    chooseMaterialSource: function choose(itemId: number, source: string) { calls.chosen.push({ itemId: itemId, source: source }); }
  };
});
vi.mock("../../web/src/ui/profession-step-rows.ts", function stepRowsMock() {
  return {
    materialChevronClasses: function chevron(isOpen: boolean) {
      if (isOpen) {
        return "material-chevron material-chevron-open";
      }
      return "material-chevron";
    },
    materialExpandLabel: function label(isOpen: boolean) {
      if (isOpen) {
        return "Hide what it's made from";
      }
      return "Show what it's made from";
    }
  };
});

const ProfessionGuideMaterialRow = (await import("../../web/src/components/ProfessionGuideMaterialRow.vue")).default;

const STUBS = {
  CraftingItemLabel: { props: ["itemId"], template: "<span class=\"item-label\">item {{ itemId }}</span>" },
  ComparisonTooltip: { props: ["tooltip", "extraClass"], template: "<span class=\"owners\" :data-extra-class=\"extraClass\"><span v-for=\"line in tooltip.lines\" :key=\"line.name\" class=\"owner\">{{ line.name }}{{ line.text }}</span></span>" },
  MoneyAmount: true
};

const NO_OWNERS: Tooltip = { title: "", titleClass: "", subtitle: "", lines: [] };

const HAVE: MaterialChoice = { mode: "own", label: "Have ", iconPath: "M0 0", pressed: false, classes: "mode-button", showsMoney: false, copper: 0, text: "3" };
const VENDOR: MaterialChoice = { mode: "vendor", label: "Vendor ", iconPath: "M1 1", pressed: false, classes: "mode-button", showsMoney: true, copper: 900, text: "" };
const AUCTION: MaterialChoice = { mode: "ah", label: "AH ", iconPath: "M2 2", pressed: true, classes: "mode-button", showsMoney: true, copper: 1200, text: "" };
const CRAFT: MaterialChoice = { mode: "craft", label: "Craft · Doran Kettleby ", iconPath: "M3 3", pressed: false, classes: "mode-button mode-button-recommended", showsMoney: true, copper: 800, text: "" };

function leaf(key: string, itemId: number, count: string): MaterialTreeRow {
  return { key: key, itemId: itemId, count: count, status: "", fixedSource: "", options: [], owners: NO_OWNERS, children: [], hasChildren: false };
}

function boltOfSilk(): MaterialTreeRow {
  return {
    key: "0",
    itemId: 4305,
    count: "3 / 12 ×",
    status: "material-partial",
    fixedSource: "",
    options: [HAVE, VENDOR, AUCTION, CRAFT],
    owners: { title: "", titleClass: "", subtitle: "", lines: [
      { className: "owner-line", name: "Mira Stonebrook", nameClass: "class-name-druid", text: ": 2 in the bank" },
      { className: "owner-line", name: "Doran Kettleby", nameClass: "class-name-warrior", text: ": 1 in bags" }
    ] },
    children: [leaf("0.0", 4306, "0 / 36 ×"), leaf("0.1", 2320, "5 / 5 ×")],
    hasChildren: true
  };
}

function materialRow(row: MaterialTreeRow) {
  return mount(ProfessionGuideMaterialRow, { props: { row: row }, global: { stubs: STUBS } });
}

beforeEach(function resetCalls() {
  calls.chosen.length = 0;
});

test("a material shows how many you have of how many you need, its item and its status", function countsAndStatus() {
  const view = materialRow(boltOfSilk());
  expect(view.find("li").classes()).toEqual(["material-partial"]);
  expect(view.find(".material-count").text()).toBe("3 / 12 ×");
  expect(view.find(".material-hover .item-label").text()).toBe("item 4305");
  expect(view.find(".material-hover").attributes("tabindex")).toBe("0");
});

test("hovering a material lists who has it and where", function owners() {
  const view = materialRow(boltOfSilk());
  expect(view.find(".owners").attributes("data-extra-class")).toBe("tooltip-recipe");
  expect(view.findAll(".owner").map(function textOf(owner) { return owner.text(); })).toEqual(["Mira Stonebrook: 2 in the bank", "Doran Kettleby: 1 in bags"]);
});

test("each way to get the rest is a button, with the one in use pressed and the planner's pick outlined", function waysToGetIt() {
  const buttons = materialRow(boltOfSilk()).findAll(".mode-buttons button");
  expect(buttons.map(function textOf(button) { return button.text(); })).toEqual(["Have 3", "Vendor", "AH", "Craft · Doran Kettleby"]);
  expect(buttons.map(function pressedOf(button) { return button.attributes("aria-pressed"); })).toEqual(["false", "false", "true", "false"]);
  expect(buttons.map(function recommendedOf(button) { return button.classes().includes("mode-button-recommended"); })).toEqual([false, false, false, true]);
  expect(buttons[3].find("money-amount-stub").attributes("copper")).toBe("800");
});

test("clicking a way to get a material stores it for that item, and clicking Have changes nothing", async function choosesSource() {
  const buttons = materialRow(boltOfSilk()).findAll(".mode-buttons button");
  await buttons[3].trigger("click");
  await buttons[1].trigger("click");
  await buttons[2].trigger("click");
  expect(calls.chosen).toEqual([{ itemId: 4305, source: "craft" }, { itemId: 4305, source: "vendor" }, { itemId: 4305, source: "ah" }]);
  await buttons[0].trigger("click");
  expect(calls.chosen.length).toBe(3);
});

test("a material with only one way says it in words and offers no buttons", function fixedSource() {
  const row = leaf("0", 4305, "4 / 4 ×");
  row.fixedSource = "Made in the step above";
  row.status = "material-done";
  const view = materialRow(row);
  expect(view.find(".material-fixed").text()).toBe("Made in the step above");
  expect(view.find(".material-fixed").classes()).toContain("muted");
  expect(view.find(".mode-buttons").exists()).toBe(false);
  expect(view.find("li").classes()).toEqual(["material-done"]);
});

test("a material that isn't crafted has no arrow, no note and nothing under it", function plainMaterial() {
  const view = materialRow(leaf("0", 2589, "0 / 4 ×"));
  expect(view.find(".material-expand").exists()).toBe(false);
  expect(view.find(".material-fixed").exists()).toBe(false);
  expect(view.find(".material-tree").exists()).toBe(false);
});

test("the arrow opens what a crafted material is made from, and closes it again", async function expands() {
  const view = materialRow(boltOfSilk());
  const expand = view.find(".material-expand");
  expect(expand.attributes("aria-expanded")).toBe("false");
  expect(expand.attributes("aria-label")).toBe("Show what it's made from");
  expect(expand.find("span").classes()).toEqual(["material-chevron"]);
  expect(view.find(".material-tree").exists()).toBe(false);
  await expand.trigger("click");
  expect(expand.attributes("aria-expanded")).toBe("true");
  expect(expand.attributes("aria-label")).toBe("Hide what it's made from");
  expect(expand.find("span").classes()).toContain("material-chevron-open");
  const children = view.findAll(".material-tree > li");
  expect(children.map(function countOf(child) { return child.find(".material-count").text(); })).toEqual(["0 / 36 ×", "5 / 5 ×"]);
  expect(children.map(function itemOf(child) { return child.find(".item-label").text(); })).toEqual(["item 4306", "item 2320"]);
  await expand.trigger("click");
  expect(view.find(".material-tree").exists()).toBe(false);
  expect(calls.chosen).toEqual([]);
});
